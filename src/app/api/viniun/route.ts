import { createHmac, timingSafeEqual } from 'node:crypto'
import { after, type NextRequest } from 'next/server'
import { atualizarCatalogo } from '@/lib/imoveis/viniun/atualizacao'

const EVENTOS_DO_CATALOGO = ['imovel.publicado', 'imovel.atualizado', 'imovel.despublicado']

// A primeira atualização (sem retrato) baixa todas as fichas: ~40 s.
export const maxDuration = 300

/**
 * Webhook da Viniun (Painel › Integrações › API & Webhooks › Webhooks), com os eventos imovel.publicado,
 * imovel.atualizado e imovel.despublicado: o site atualiza o retrato do catálogo (só as fichas que mudaram) logo depois
 * de responder, em vez de esperar o cron diário. Webhooks em rajada viram uma atualização só (viniun/atualizacao.ts).
 *   POST /api/viniun   X-Viniun-Assinatura: HMAC-SHA256 (hex) do corpo, com o segredo do webhook (VINIUN_WEBHOOK_SECRET).
 */
export async function POST(request: NextRequest) {
  const segredo = process.env.VINIUN_WEBHOOK_SECRET
  const corpo = await request.text()
  const recebida = (request.headers.get('x-viniun-assinatura') ?? '').replace(/^sha256=/i, '').trim().toLowerCase()
  const esperada = segredo ? createHmac('sha256', segredo).update(corpo).digest('hex') : ''
  if (!segredo || recebida.length !== esperada.length || !timingSafeEqual(Buffer.from(recebida), Buffer.from(esperada))) {
    return Response.json({ ok: false, erro: 'Assinatura inválida' }, { status: 401 })
  }

  let evento: string | undefined
  try {
    evento = (JSON.parse(corpo) as { evento?: string }).evento
  } catch {
    return Response.json({ ok: false, erro: 'JSON inválido' }, { status: 400 })
  }
  if (!evento || !EVENTOS_DO_CATALOGO.includes(evento)) return Response.json({ ok: true, ignorado: evento ?? null })

  after(() => atualizarCatalogo().catch((erro) => console.error('[viniun] atualização pelo webhook falhou:', erro)))
  return Response.json({ ok: true, atualizando: true })
}
