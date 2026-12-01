// Fichas dos imóveis, lidas só da Viniun (sem cópia no banco).
// Baixar todas leva ~40 s pelo limite de chamadas da Viniun, mas isso só acontece quando o catálogo é remontado
// (uma vez por dia ou quando o webhook avisa de uma mudança), em segundo plano: o resultado fica no cache
// (viniun/consultas.ts) e os visitantes não esperam.
import 'server-only'
import { emLotes, lerTodasAsPaginas, lerViniun, type CardViniun, type ImovelViniun, type PaginaViniun, type SlugViniun } from './api'

export interface Ficha {
  ficha: ImovelViniun
  mcmv: boolean
}

/** Todos os imóveis "no site" da Viniun (ordem estável, ao contrário da busca paginada). */
async function listarSlugs(): Promise<SlugViniun[]> {
  const itens: SlugViniun[] = []
  for (let pagina = 1; ; pagina++) {
    const resposta = await lerViniun<PaginaViniun<SlugViniun>>('/imoveis/slugs', { page: pagina })
    if (!resposta) break
    itens.push(...resposta.data)
    if (pagina >= resposta.meta.ultima_pagina || resposta.data.length === 0) break
  }
  return [...new Map(itens.map((s) => [s.slug, s])).values()]
}

/** As fichas de todos os imóveis no site da Viniun. */
export async function lerFichas(): Promise<Ficha[]> {
  const [slugs, mcmv] = await Promise.all([
    listarSlugs(),
    // A ficha não diz se é Minha Casa Minha Vida; só o filtro da busca sabe.
    lerTodasAsPaginas<CardViniun>('/imoveis', { mcmv: 1, ordem: 'menor-valor' }).then((c) => new Set(c.map((x) => x.slug))),
  ])
  // Imóvel que saiu do ar entre a lista e a ficha volta null e fica de fora.
  const fichas = await emLotes(slugs, 6, (s) => lerViniun<ImovelViniun>(`/imoveis/${encodeURIComponent(s.slug)}`))
  return slugs.flatMap((s, i) => {
    const ficha = fichas[i]
    return ficha ? [{ ficha, mcmv: mcmv.has(s.slug) }] : []
  })
}

/** Cidade, bairro e tipo de cada imóvel (para o proxy validar as URLs de busca), da listagem da Viniun. */
export function lerLocais(): Promise<{ cidade: string | null; uf: string | null; bairro: string | null; tipo_slug: string | null }[]> {
  return lerTodasAsPaginas<CardViniun>('/imoveis', { ordem: 'menor-valor' })
}
