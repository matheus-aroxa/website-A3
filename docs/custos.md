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

| Onde | Antes | Agora |
| --- | --- | --- |
| Catálogo da Viniun | JSON puro no cache remoto (recusado com 413), 1 h | Compactado (gzip) no cache remoto, mais uma cópia na memória de cada instância. Validade de 1 dia |
| Páginas e consultas (`repositorio.ts`, área internacional) | Regeneravam a cada 1 h (busca: minutos) | Regeneram a cada 1 dia |
| Cotação das moedas | Relida a cada 1 h | Relida uma vez por dia |
| Medição de visitas (`/api/coleta`) | Ligada: 2 chamadas e várias consultas ao banco por página aberta | Desligada por padrão (`COLETA_ATIVA=1` liga) |
| Lista de cidades/bairros do proxy | Relida do banco a cada 5 min, por instância | A cada 1 h |
| "Carregar mais" (`/api/imoveis`) | Sem cache na CDN | CDN guarda por 1 h |
| Cópia das fichas indisponível (banco bloqueado) | O catálogo quebrava | Baixa tudo da Viniun (mais lento, mas funciona) |

**Atualizações continuam imediatas.** A validade longa só vale quando nada muda. Mudanças na Viniun chegam pelo webhook
(`/api/viniun`), e as do painel invalidam o cache ao salvar. As duas coisas fazem o site se atualizar na hora. Para
forçar: `POST /api/revalidar` (ver README).

## Como conferir

- **Vercel, logs:** a mensagem `Failed to set … in remote cache … 413` deve sumir. Se aparecer
  `[viniun] catálogo compactado com … bytes`, o catálogo cresceu perto do limite do cache remoto.
- **Supabase, Usage › Egress per day:** depois do deploy, o esperado é poucos MB por dia (uma remontagem do catálogo por
  dia ou por alteração na Viniun).
- **Vercel, Usage:** menos "ISR Writes", "Fluid Active CPU" e "Runtime Cache Reads".

## Ainda depende de fora do código

- O webhook da Viniun precisa estar cadastrado (Viniun › Integrações › Webhooks, eventos `imovel.publicado`,
  `imovel.atualizado` e `imovel.despublicado`) para as mudanças aparecerem na hora. Sem ele, aparecem em até 1 dia.
- O banco ainda é necessário para **remontar** o catálogo: os endereços (slugs) e ids dos imóveis e os nomes de cidades e
  bairros vêm dele (`viniun/referencias.ts`). Com o banco bloqueado (cota do Supabase estourada), a remontagem falha e o
  site continua servindo a última versão guardada no cache. A cópia das fichas e a vitrine da home não derrubam mais
  o site: sem banco, as fichas vêm todas da Viniun e a home usa os destaques marcados lá.
- Logo depois deste deploy o cache remoto está vazio (ele nunca conseguiu guardar o catálogo), então a primeira
  remontagem precisa do banco acessível pelo `DATABASE_URL` de produção.
