// Fichas dos imóveis, lidas da Viniun (sem cópia no banco). Só a atualização do catálogo (atualizacao.ts) chama isto.
// Baixar todas leva ~40 s pelo limite de chamadas da Viniun; por isso, com o retrato anterior (instantaneo.ts), só são
// baixadas as fichas novas ou com `atualizado_em` diferente. As outras vêm do retrato.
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

/**
 * As fichas de todos os imóveis no site da Viniun. Com `anteriores` (o último retrato), reaproveita as fichas que não
 * mudaram desde então e só baixa as outras.
 */
export async function lerFichas(anteriores: Ficha[] = []): Promise<{ fichas: Ficha[]; baixadas: number }> {
  const [slugs, mcmv] = await Promise.all([
    listarSlugs(),
    // A ficha não diz se é Minha Casa Minha Vida; só o filtro da busca sabe.
    lerTodasAsPaginas<CardViniun>('/imoveis', { mcmv: 1, ordem: 'menor-valor' }).then((c) => new Set(c.map((x) => x.slug))),
  ])
  const guardadas = new Map(anteriores.map((f) => [f.ficha.slug, f.ficha]))
  const igual = (s: SlugViniun) => {
    const g = guardadas.get(s.slug)
    return g && s.atualizado_em && g.atualizado_em === s.atualizado_em ? g : undefined
  }
  const faltando = slugs.filter((s) => !igual(s))
  // Imóvel que saiu do ar entre a lista e a ficha volta null e fica de fora.
  const novas = await emLotes(faltando, 4, (s) => lerViniun<ImovelViniun>(`/imoveis/${encodeURIComponent(s.slug)}`))
  const baixadas = new Map(faltando.map((s, i) => [s.slug, novas[i]]))
  const fichas = slugs.flatMap((s) => {
    const ficha = igual(s) ?? baixadas.get(s.slug)
    return ficha ? [{ ficha, mcmv: mcmv.has(s.slug) }] : []
  })
  return { fichas, baixadas: faltando.length }
}
