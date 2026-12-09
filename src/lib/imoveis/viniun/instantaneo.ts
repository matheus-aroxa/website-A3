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

export interface Instantaneo {
  /** ISO. Quando a atualização terminou. */
  geradoEm: string
  fichas: Ficha[]
}

/** O último retrato salvo; `null` se ainda não existe (antes da primeira atualização). */
export async function lerInstantaneo(): Promise<Instantaneo | null> {
  // useCache: false — lê sempre a versão mais nova (o arquivo é sobrescrito no mesmo endereço).
  const arquivo = await get(CAMINHO, { access: 'private', useCache: false })
  if (!arquivo) return null
  const bytes = Buffer.from(await new Response(arquivo.stream).arrayBuffer())
  return JSON.parse(gunzipSync(bytes).toString('utf8')) as Instantaneo
}

export async function salvarInstantaneo(instantaneo: Instantaneo): Promise<number> {
  const corpo = gzipSync(JSON.stringify(instantaneo), { level: 9 })
  await put(CAMINHO, corpo, {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/gzip',
  })
  return corpo.length
}
