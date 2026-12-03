import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { createClient } from '@libsql/client';
import { quoteIdent, restoreDump } from '../../lib/db/dump.js';

/**
 * Restaura la base de datos Turso a partir de un dump generado por dump.ts.
 *
 * Uso:  bun run scripts/db/restore.ts <ruta/fichero.sql> --yes
 *
 * ⚠️  Borra TODAS las tablas actuales y las sustituye por el contenido del dump.
 *     El borrado y la importación van en una única transacción: si algo falla, no se aplica
 *     nada y la base de datos queda como estaba.
 */

async function main() {
  const file = process.argv[2];
  const confirmed = process.argv.includes('--yes');
  if (!file) throw new Error('Uso: restore.ts <fichero.sql> --yes');
  if (!confirmed) {
    throw new Error('Esta operación destruye los datos actuales. Añade --yes para confirmar.');
  }

  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (!url) throw new Error('Falta TURSO_DATABASE_URL');

  const sql = readFileSync(file, 'utf8');

  console.log(`🔄 Restaurando ${file} en ${url.split('?')[0]}`);
  const client = createClient({ url, authToken });

  // Borrado de lo actual + importación del dump, todo en la misma transacción
  console.log('📥 Importando dump...');
  const { droppedTables, droppedViews } = await restoreDump(client, sql);
  console.log(`🗑️  Sustituidas ${droppedTables} tablas y ${droppedViews} vistas`);

  // Verificación
  const after = await client.execute(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
  );
  let total = 0;
  for (const row of after.rows) {
    const count = await client.execute(`SELECT count(*) AS n FROM ${quoteIdent(row.name)}`);
    const n = Number(count.rows[0].n);
    total += n;
    console.log(`   ${String(row.name).padEnd(24)} ${n} filas`);
  }
  client.close();
  console.log(`✅ Restauración completada: ${after.rows.length} tablas, ${total} filas`);
}

main().catch((err) => {
  console.error('❌ Error restaurando la base de datos:', err);
  process.exit(1);
});
