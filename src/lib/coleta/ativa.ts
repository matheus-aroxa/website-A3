// A medição de uso (visitas, tempo na página, cliques) fica DESLIGADA por padrão: cada página aberta gerava duas chamadas
// a /api/coleta e várias consultas ao banco (custo na Vercel e egress no Supabase), e com o catálogo na Viniun os
// relatórios nem aparecem no painel. Para ligar: COLETA_ATIVA=1 (só vale no site de verdade e na máquina local;
// prévias da Vercel nunca entram nos números).
export const coletaAtiva = () => process.env.COLETA_ATIVA === '1' && (process.env.VERCEL_ENV === 'production' || !process.env.VERCEL)
