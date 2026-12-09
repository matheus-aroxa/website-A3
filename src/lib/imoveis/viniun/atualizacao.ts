// Atualização do catálogo: a ÚNICA parte do site que chama a Viniun. Roda no cron diário (/api/viniun/atualizar) e
// depois de cada webhook da Viniun (/api/viniun), nunca na requisição de um visitante.
// Baixa só as fichas que mudaram, grava o retrato no Blob (instantaneo.ts) e invalida o cache do catálogo.
// Se a Viniun falhar no meio (429, fora do ar), nada é gravado: o site segue com o retrato anterior.
import 'server-only'
import { revalidateTag } from 'next/cache'
import { TAG_IMOVEIS } from '../fonte'
import { lerFichas } from './fichas'
import { lerInstantaneo, salvarInstantaneo } from './instantaneo'

export interface ResultadoAtualizacao {
  imoveis: number
  baixadas: number
  bytes: number
  segundos: number
}

async function atualizar(revalidar: boolean): Promise<ResultadoAtualizacao> {
  const inicio = Date.now()
  const anterior = await lerInstantaneo()
  const { fichas, baixadas } = await lerFichas(anterior?.fichas)
  // A listagem vazia por um erro do lado de lá apagaria o site inteiro: com um retrato bom guardado, melhor recusar.
  if (fichas.length === 0 && (anterior?.fichas.length ?? 0) > 0) {
    throw new Error('[viniun] a Viniun devolveu 0 imóveis; o retrato anterior foi mantido')
  }
  const bytes = await salvarInstantaneo({ geradoEm: new Date().toISOString(), fichas })
  // Na renderização (primeiro retrato, montado por carga.ts) não se pode invalidar o cache, e nem é preciso.
  if (revalidar) revalidateTag(TAG_IMOVEIS, 'max')
  const resultado = { imoveis: fichas.length, baixadas, bytes, segundos: Math.round((Date.now() - inicio) / 1000) }
  console.log('[viniun] catálogo atualizado', resultado)
  return resultado
}

// Uma atualização por vez no processo. Webhooks chegam em rajada (vários imóveis salvos seguidos): o que chega durante
// uma atualização marca "de novo" e roda uma vez só no fim, pegando todas as mudanças juntas.
const estado = ((globalThis as { __atualizacaoViniun?: { atual: Promise<ResultadoAtualizacao> | null; deNovo: boolean } })
  .__atualizacaoViniun ??= { atual: null, deNovo: false })

export function atualizarCatalogo({ revalidar = true } = {}): Promise<ResultadoAtualizacao> {
  if (estado.atual) {
    estado.deNovo = true
    return estado.atual
  }
  const rodar = async (): Promise<ResultadoAtualizacao> => {
    try {
      let resultado = await atualizar(revalidar)
      while (estado.deNovo) {
        estado.deNovo = false
        resultado = await atualizar(true)
      }
      return resultado
    } finally {
      estado.atual = null
      estado.deNovo = false
    }
  }
  estado.atual = rodar()
  return estado.atual
}

/**
 * Primeiro retrato, quando o build roda sem nenhum no Blob (store novo). O build renderiza as páginas em vários
 * processos ao mesmo tempo: só um deles (o que cria a trava em /tmp, compartilhado pelos processos do mesmo build)
 * baixa o catálogo da Viniun; os outros esperam o retrato aparecer no Blob.
 */
export async function primeiroRetratoNoBuild(): Promise<void> {
  const { mkdir, open, readFile, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const path = await import('node:path')
  const pasta = path.join(tmpdir(), `viniun-retrato-${process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_GIT_COMMIT_SHA ?? 'local'}`)
  await mkdir(pasta, { recursive: true })
  const trava = path.join(pasta, 'trava')
  const fim = path.join(pasta, 'fim')
  try {
    await (await open(trava, 'wx')).close()
  } catch {
    // Outro processo está baixando: espera ele terminar (até ~9 min, abaixo do staticPageGenerationTimeout).
    for (let i = 0; i < 270; i++) {
      const estado = await readFile(fim, 'utf8').catch(() => null)
      if (estado === 'ok') return
      if (estado !== null) throw new Error(`[viniun] o primeiro retrato falhou em outro processo do build: ${estado}`)
      await new Promise((r) => setTimeout(r, 2000))
    }
    throw new Error('[viniun] tempo esgotado esperando o primeiro retrato')
  }
  try {
    await atualizarCatalogo({ revalidar: false })
    await writeFile(fim, 'ok')
  } catch (erro) {
    await writeFile(fim, String(erro))
    throw erro
  }
}
