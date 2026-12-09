// Leitura do catálogo inteiro, sem o cache do Next (que fica em viniun/consultas.ts).
// As fichas vêm do retrato salvo no Blob (instantaneo.ts), que só a atualização (atualizacao.ts) grava: abrir uma
// página nunca chama a Viniun. A busca da Viniun não tem todos os filtros e a ordenação do site, e a listagem não traz a
// situação da obra: por isso o site usa a ficha completa de cada imóvel e filtra em memória (filtragem.ts).
// Do nosso lado, só o arquivo de referências (endereços antigos, referencias.json). O banco não entra aqui.
import 'server-only'
import { agruparCidades } from '../filtragem'
import type { Imovel } from '../tipos'
import { atualizarCatalogo, primeiroRetratoNoBuild } from './atualizacao'
import { lerInstantaneo } from './instantaneo'
import { paraImovel } from './mapeamento'
import { lerReferencias } from './referencias'

async function montarCatalogo(): Promise<Imovel[]> {
  const hoje = new Date().toISOString().slice(0, 10)
  const refs = await lerReferencias()
  let instantaneo = await lerInstantaneo()
  if (!instantaneo) {
    // Só antes da primeira atualização (store novo). Em produção, um visitante nunca baixa o catálogo da Viniun (era o
    // que derrubava o site): o retrato é montado no build ou por /api/viniun/atualizar.
    if (process.env.NEXT_PHASE === 'phase-production-build') await primeiroRetratoNoBuild()
    else if (process.env.NODE_ENV !== 'production') await atualizarCatalogo({ revalidar: false })
    else throw new Error('[viniun] sem retrato do catálogo no Blob: chame /api/viniun/atualizar')
    instantaneo = await lerInstantaneo({ fresco: true })
    if (!instantaneo) throw new Error('[viniun] o retrato do catálogo não foi gravado')
  }
  const imoveis: Imovel[] = []
  const slugs = new Set<string>()
  for (const { ficha, mcmv } of instantaneo.fichas) {
    const imovel = paraImovel(ficha, mcmv, refs, hoje)
    if (!imovel) continue
    // O mesmo código duas vezes na Viniun daria dois anúncios no mesmo endereço: vale o primeiro.
    if (slugs.has(imovel.slug)) continue
    slugs.add(imovel.slug)
    imoveis.push(imovel)
  }
  return imoveis
}

// Várias páginas pedem o catálogo ao mesmo tempo quando o cache está vazio: uma leitura só por processo, que todas
// aguardam (em globalThis: o Next pode carregar este módulo mais de uma vez no mesmo processo).
const leitura = ((globalThis as { __leituraCatalogo?: { emAndamento: Promise<Imovel[]> | null } }).__leituraCatalogo ??= {
  emAndamento: null,
})

export function baixarCatalogo(): Promise<Imovel[]> {
  leitura.emAndamento ??= montarCatalogo().finally(() => {
    leitura.emAndamento = null
  })
  return leitura.emAndamento
}

/** Só as cidades e bairros (para o proxy validar as URLs de busca), do mesmo retrato. */
export async function baixarCidades() {
  return agruparCidades(await baixarCatalogo())
}
