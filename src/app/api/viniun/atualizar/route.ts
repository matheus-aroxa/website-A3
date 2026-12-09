import { createHash, timingSafeEqual } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { atualizarCatalogo } from '@/lib/imoveis/viniun/atualizacao'

// A primeira atualização (sem retrato) baixa todas as fichas: ~40 s.
export const maxDuration = 300

// Compara os hashes, que têm sempre o mesmo tamanho: o tempo da resposta não revela quantos caracteres do segredo batem.
const hash = (texto: string) => createHash('sha256').update(texto).digest()

/**
 * Atualiza o retrato do catálogo da Viniun (viniun/atualizacao.ts). Chamado pelo cron diário da Vercel (vercel.json),
 * que manda `Authorization: Bearer <CRON_SECRET>`; também serve para forçar uma atualização à mão:
 *   GET /api/viniun/atualizar   Authorization: Bearer <CRON_SECRET>
 */
export async function GET(request: NextRequest) {
  const segredo = process.env.CRON_SECRET
  const enviado = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!segredo || !enviado || !timingSafeEqual(hash(enviado), hash(segredo))) {
    return Response.json({ ok: false, erro: 'Não autorizado' }, { status: 401 })
  }
  try {
    return Response.json({ ok: true, ...(await atualizarCatalogo()) })
  } catch (erro) {
    console.error('[viniun] atualização falhou:', erro)
    return Response.json({ ok: false, erro: (erro as Error).message }, { status: 502 })
  }
}
