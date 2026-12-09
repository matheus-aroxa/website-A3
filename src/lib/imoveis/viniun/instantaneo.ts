// Retrato do catálogo da Viniun, guardado no S3 (bucket das fotos, `catalogo/viniun.json.gz`, fora das pastas públicas),
// com as mesmas credenciais das fotos (AWS_ACCESS_KEY_ID/SECRET/REGION). O Vercel Blob foi tentado antes e respondia 429
// no build (09/12/2026).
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
import { GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import type { Ficha } from './fichas'

const BUCKET = process.env.S3_FOTOS_BUCKET || 'a3-imoveis-fotos'
const CHAVE = 'catalogo/viniun.json.gz'

let cliente: S3Client | undefined
const s3 = () => (cliente ??= new S3Client({ region: process.env.AWS_REGION || 'sa-east-1' }))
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
      // Leituras são raras: só quando falta o catálogo no cache do Next, e no máximo uma por processo por minuto (abaixo).
      const resposta = await s3().send(new GetObjectCommand({ Bucket: BUCKET, Key: CHAVE }))
      const bytes = Buffer.from(await resposta.Body!.transformToByteArray())
      return JSON.parse(gunzipSync(bytes).toString('utf8')) as Instantaneo
    } catch (erro) {
      if (erro instanceof NoSuchKey || (erro as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) return null
      if (tentativa >= TENTATIVAS) throw erro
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
  await s3().send(
    new PutObjectCommand({ Bucket: BUCKET, Key: CHAVE, Body: corpo, ContentType: 'application/gzip', CacheControl: 'no-store' }),
  )
  memoria.valor = Promise.resolve(instantaneo)
  memoria.ate = Date.now() + VALIDADE_MEMORIA_MS
  return corpo.length
}
