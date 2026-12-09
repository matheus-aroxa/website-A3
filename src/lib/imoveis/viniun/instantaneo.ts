// Retrato do catálogo da Viniun, guardado no Vercel Blob (store privado, variável BLOB_READ_WRITE_TOKEN).
//
// Por quê: antes, quando o cache do Next estava vazio, o próprio visitante montava o catálogo, com ~370 chamadas à
// Viniun. Várias instâncias fazendo isso juntas passavam do limite da chave (600/min), a Viniun respondia 429, nada
// ficava no cache e o visitante seguinte recomeçava do zero (site fora do ar em 08–09/12/2026).
// Agora só a atualização (atualizacao.ts: cron diário e webhook) fala com a Viniun e grava este arquivo; as páginas e o
// proxy só leem. Se a Viniun falhar, o retrato anterior continua valendo.
//
// Guarda as fichas cruas (não os imóveis já convertidos): assim a atualização só baixa de novo as fichas que mudaram
// (pela data `atualizado_em`), e uma mudança no mapeamento ou nas referências vale sem baixar nada.
import 'server-only'
import { gunzipSync, gzipSync } from 'node:zlib'
import { get, put } from '@vercel/blob'
import type { Ficha } from './fichas'

const CAMINHO = 'viniun/catalogo.json.gz'
/** Dentro do processo, uma leitura vale por este tempo (o build renderiza centenas de páginas seguidas). */
const VALIDADE_MEMORIA_MS = 60_000
const TENTATIVAS = 5

export interface Instantaneo {
  /** ISO. Quando a atualização terminou. */
  geradoEm: string
  fichas: Ficha[]
}

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function baixar(): Promise<Instantaneo | null> {
  for (let tentativa = 1; ; tentativa++) {
    try {
      // useCache: false — lê sempre a versão mais nova (o arquivo é sobrescrito no mesmo endereço). Leituras são raras:
      // só quando falta o catálogo no cache do Next, e no máximo uma por processo por minuto (abaixo).
      const arquivo = await get(CAMINHO, { access: 'private', useCache: false })
      if (!arquivo || !arquivo.stream) return null
      const bytes = Buffer.from(await new Response(arquivo.stream).arrayBuffer())
      return JSON.parse(gunzipSync(bytes).toString('utf8')) as Instantaneo
    } catch (erro) {
      // O Blob também limita chamadas (429 no build de 09/12/2026, com muitos workers lendo juntos).
      if (tentativa >= TENTATIVAS || !/429|too many/i.test(String(erro))) throw erro
      await esperar(2000 * tentativa)
    }
  }
}

// Uma leitura por processo (em globalThis: o Next pode carregar este módulo mais de uma vez no mesmo processo).
const memoria = ((globalThis as { __retratoViniun?: { valor: Promise<Instantaneo | null> | null; ate: number } })
  .__retratoViniun ??= { valor: null, ate: 0 })

/** O último retrato salvo; `null` se ainda não existe (antes da primeira atualização). `fresco` ignora a memória. */
export function lerInstantaneo({ fresco = false } = {}): Promise<Instantaneo | null> {
  if (!fresco && memoria.valor && memoria.ate > Date.now()) return memoria.valor
  const valor = baixar()
  memoria.valor = valor
  memoria.ate = Date.now() + VALIDADE_MEMORIA_MS
  // Falhou ou ainda não existe: não guarda, para a próxima leitura tentar de novo.
  valor.then(
    (v) => {
      if (!v && memoria.valor === valor) memoria.ate = 0
    },
    () => {
      if (memoria.valor === valor) memoria.ate = 0
    },
  )
  return valor
}

export async function salvarInstantaneo(instantaneo: Instantaneo): Promise<number> {
  const corpo = gzipSync(JSON.stringify(instantaneo), { level: 9 })
  await put(CAMINHO, corpo, {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/gzip',
  })
  memoria.valor = Promise.resolve(instantaneo)
  memoria.ate = Date.now() + VALIDADE_MEMORIA_MS
  return corpo.length
}
