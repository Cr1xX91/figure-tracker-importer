import { readFile } from 'node:fs/promises';
import { config } from 'dotenv';
import { Client } from 'pg';
import { ZodError, z } from 'zod';
import { upsertFigures } from './catalog';
import { parseFigures } from './figures';

const usage = 'Uso: npm run import -- [--dry-run] <archivo.json>';
const pgErrorCode = z.string().regex(/^[A-Z0-9]{5}$/u);

async function main(args: string[]) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0]!)) {
    console.log(usage);
    return;
  }
  const dryRun = args[0] === '--dry-run';
  const [file, ...rest] = dryRun ? args.slice(1) : args;
  if (!file || file.startsWith('-') || rest.length) throw new Error(usage);

  let source: string;
  try {
    source = await readFile(file, 'utf8');
  } catch {
    throw new Error('No se pudo leer el archivo de entrada.');
  }
  let input: unknown;
  try {
    input = JSON.parse(source);
  } catch {
    throw new Error('El archivo no contiene JSON válido.');
  }
  const figures = parseFigures(input);
  if (dryRun) {
    console.log(JSON.stringify({ validated: figures.length, dryRun }));
    return;
  }

  config({ quiet: true });
  const { DATABASE_URL, IMPORT_BATCH_SIZE = '100' } = process.env;
  if (!DATABASE_URL) throw new Error('Falta DATABASE_URL.');
  const batchSize = Number(IMPORT_BATCH_SIZE);
  if (!/^\d+$/u.test(IMPORT_BATCH_SIZE) || !Number.isSafeInteger(batchSize) || batchSize < 1) {
    throw new Error('IMPORT_BATCH_SIZE debe ser un entero positivo.');
  }

  const client = new Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    await client.query('BEGIN');
    const changed = await upsertFigures(client, figures, batchSize);
    await client.query('COMMIT');
    console.log(JSON.stringify({ validated: figures.length, changed, unchanged: figures.length - changed }));
  } catch (error) {
    // Closing the connection also discards any open transaction.
    const code = pgErrorCode.safeParse((error as { code?: unknown })?.code);
    throw new Error(`Falló la importación en PostgreSQL${code.success ? ` (${code.data})` : ''}.`);
  } finally {
    await client.end().catch(() => {});
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  if (error instanceof ZodError) {
    for (const issue of error.issues) console.error(`Entrada inválida en ${issue.path.join('.') || 'raíz'} (${issue.code}).`);
  } else {
    console.error(error instanceof Error ? error.message : 'Falló la importación.');
  }
  process.exitCode = 1;
});
