# Custos: Vercel e Supabase

O que consome recursos no site e o que foi feito para gastar o mínimo (dezembro de 2026).

## O que acontecia

Entre 24 e 26/11/2026, o Supabase registrou cerca de 56 GB de egress (o plano gratuito inclui 5 GB por mês). Depois que os
robôs foram bloqueados (26/11), o egress caiu para 1,5–4,5 GB por dia, que ainda estoura o plano em um ou dois dias.

A causa principal estava nos logs da Vercel:

```
VercelRemoteCacheHandler: Failed to set … in remote cache … 413
```

O catálogo da Viniun (`catalogo()` em `src/lib/imoveis/viniun/consultas.ts`) ficava no cache remoto da Vercel
(`"use cache: remote"`), mas o JSON era maior que o tamanho máximo de uma entrada, então ele **nunca** ficava guardado.
Cada instância nova da função, em cada região, remontava o catálogo: lia a cópia completa das fichas no banco (tabela
`viniun_fichas`, a maior parte do egress) e chamava a Viniun.

## O que foi mudado

**O banco guarda só a vitrine da home e os usuários do painel** (login e sessões). O catálogo vem inteiro da Viniun.

| Onde | Antes | Agora |
| --- | --- | --- |
| Fichas dos imóveis | Cópia completa no banco (`viniun_fichas`), lida inteira a cada remontagem | Só da Viniun. A tabela não é mais usada |
| Endereços antigos dos imóveis, cidades e bairros | Lidos do banco a cada remontagem | Arquivo fixo no código (`viniun/referencias.json`), gerado uma vez (`npm run referencias`) |
| Lista de cidades do proxy | Banco + Viniun a cada 5 min, por instância | Só Viniun, a cada 1 h |
| Catálogo | JSON puro no cache remoto (recusado com 413), 1 h | Compactado (gzip) no cache remoto, mais uma cópia na memória de cada instância. Validade de 1 dia |
| Páginas e consultas (`repositorio.ts`, área internacional) | Regeneravam a cada 1 h (busca: minutos) | Regeneram a cada 1 dia |
| Cotação das moedas | Relida a cada 1 h | Relida uma vez por dia |
| Medição de visitas (`/api/coleta`) | Ligada: 2 chamadas e várias gravações no banco por página aberta | Desligada por padrão (`COLETA_ATIVA=1` liga) |
| "Carregar mais" (`/api/imoveis`) | Sem cache na CDN | CDN guarda por 1 h |
| Vitrine com o banco fora do ar | O catálogo quebrava | A home usa os destaques marcados na Viniun |

O que ainda lê o banco no site público: a vitrine, uma vez por dia ou quando ela é salva no painel. O resto é o painel
(login, sessões, administradores, edição da vitrine).

**Atualizações continuam imediatas.** A validade longa só vale quando nada muda. Mudanças na Viniun chegam pelo webhook
(`/api/viniun`), e salvar a vitrine no painel invalida o cache. As duas coisas fazem o site se atualizar na hora.
Para forçar: `POST /api/revalidar` (ver README).

## Antes de publicar: o arquivo de endereços

`src/lib/imoveis/viniun/referencias.json` precisa ser gerado uma vez a partir do banco antigo (o original ou um
restaurado do backup):

```bash
DATABASE_URL="postgresql://…" npm run referencias
```

No Windows (PowerShell): `$env:DATABASE_URL = "postgresql://…"; npm run referencias`.

Sem ele, o build falha de propósito: publicar sem o arquivo trocaria os endereços dos imóveis antigos (perderiam o Google)
e a vitrine perderia os imóveis escolhidos.

## Como conferir

- **Vercel, logs:** a mensagem `Failed to set … in remote cache … 413` deve sumir. Se aparecer
  `[viniun] catálogo compactado com … bytes`, o catálogo cresceu perto do limite do cache remoto.
- **Supabase, Usage › Egress per day:** o esperado é quase zero (alguns KB por dia).
- **Vercel, Usage:** menos "ISR Writes", "Fluid Active CPU" e "Runtime Cache Reads".
