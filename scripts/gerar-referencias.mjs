// Gera src/lib/imoveis/viniun/referencias.json a partir do banco antigo (tabelas imoveis, cidades e bairros).
// Roda UMA vez: depois disso o site não precisa mais do banco para o catálogo (docs/custos.md).
//
//   DATABASE_URL="postgresql://…" npm run referencias
//
// Só lê; não altera nada no banco. Serve qualquer cópia do banco antigo (o projeto original ou um restaurado do backup).
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('Defina DATABASE_URL (a conexão do banco antigo).')
  process.exit(1)
}

const destino = fileURLToPath(new URL('../src/lib/imoveis/viniun/referencias.json', import.meta.url))
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url)
const cliente = new pg.Client({ connectionString: url, ssl: local ? undefined : { rejectUnauthorized: false } })

await cliente.connect()
try {
  const imoveis = await cliente.query('SELECT id::text AS id, codigo, slug FROM imoveis ORDER BY codigo')
  const locais = await cliente.query(
    `SELECT c.nome AS cidade, c.uf, c.slug AS cidade_slug, b.nome AS bairro, b.slug AS bairro_slug
       FROM cidades c LEFT JOIN bairros b ON b.cidade_id = c.id
      ORDER BY c.slug, b.slug`,
  )
  if (!imoveis.rows.length) throw new Error('A tabela imoveis está vazia: este não é o banco antigo do site.')
  const arquivo = { geradoEm: new Date().toISOString(), imoveis: imoveis.rows, locais: locais.rows }
  writeFileSync(destino, `${JSON.stringify(arquivo, null, 2)}\n`)
  console.log(`${imoveis.rows.length} imóveis e ${locais.rows.length} cidades/bairros gravados em ${destino}`)
} finally {
  await cliente.end()
}
