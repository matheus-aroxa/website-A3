// O que o site já publicou quando o catálogo morava no banco e precisa continuar igual com o catálogo na Viniun:
// o endereço (slug) e o id de cada imóvel, e os slugs de cidades e bairros. Mudar um endereço já indexado custaria
// o posicionamento no Google; o id é o que a vitrine da home guarda.
//
// Esses dados não mudam mais (imóveis novos, cadastrados direto na Viniun, usam o endereço de lá). Por isso ficam num
// arquivo do próprio código (referencias.json), gerado UMA vez a partir do banco antigo com `npm run referencias`.
// O site não consulta o banco para isso: o banco guarda só a vitrine e os usuários do painel (docs/custos.md).
import 'server-only'
import { normalizarBusca } from '../formato'
import dados from './referencias.json'

export interface Referencias {
  /** Código de referência → id e slug do imóvel no banco antigo. */
  porCodigo: Map<string, { id: string; slug: string }>
  /** "nome normalizado|UF" → slug da cidade. */
  cidades: Map<string, string>
  /** "slug da cidade|nome normalizado" → slug do bairro. */
  bairros: Map<string, string>
}

export interface ArquivoReferencias {
  geradoEm: string
  imoveis: { id: string; codigo: string; slug: string }[]
  locais: { cidade: string; uf: string; cidade_slug: string; bairro: string | null; bairro_slug: string | null }[]
}

export const chaveCidade = (nome: string, uf: string) => `${normalizarBusca(nome)}|${uf.toUpperCase()}`
export const chaveBairro = (cidadeSlug: string, nome: string) => `${cidadeSlug}|${normalizarBusca(nome)}`

function montar({ imoveis, locais }: ArquivoReferencias): Referencias {
  // Sem o arquivo preenchido, os imóveis antigos ganhariam o endereço da Viniun e as URLs indexadas quebrariam.
  // Melhor falhar (o build não publica e a versão anterior continua no ar) do que publicar endereços trocados.
  if (!imoveis.length) {
    throw new Error('referencias.json vazio: gere com `npm run referencias` (docs/custos.md) antes de publicar.')
  }
  const cidades = new Map<string, string>()
  const bairros = new Map<string, string>()
  for (const l of locais) {
    cidades.set(chaveCidade(l.cidade, l.uf), l.cidade_slug)
    if (l.bairro && l.bairro_slug) bairros.set(chaveBairro(l.cidade_slug, l.bairro), l.bairro_slug)
  }
  return {
    porCodigo: new Map(imoveis.map((r) => [r.codigo.toUpperCase(), { id: r.id, slug: r.slug }])),
    cidades,
    bairros,
  }
}

let pronto: Referencias | undefined

export async function lerReferencias(): Promise<Referencias> {
  return (pronto ??= montar(dados as ArquivoReferencias))
}
