import { ZodError } from 'zod';
import { writeCatalog } from './catalog';
import { connect, databaseUrl, ensureDevelopment, migrate } from './database';
import { parseFigures, type Figure } from './figures';
import { readInputs, type InputFile } from './input';
import { profile } from './profile';

const usage = 'Uso: npm run <analyze|validate|import:dry|import> -- <JSON o directorio> [...]';

function validate(files: InputFile[]) {
  const issues: { file: string; record?: number; path?: string; code: string }[] = [];
  const seen = new Set<string>();
  const valid: { figure: Figure; source: string }[] = [];
  for (const file of files) {
    if (!file.records.length) issues.push({ file: file.name, code: 'empty_input' });
    for (const [index, input] of file.records.entries()) {
      try {
        const [figure] = parseFigures([input]);
        if (seen.has(figure!.id)) {
          issues.push({ file: file.name, record: index + 1, path: 'uuid', code: 'duplicate_uuid' });
          continue;
        }
        seen.add(figure!.id);
        valid.push({ figure: figure!, source: file.name });
      } catch (error) {
        if (error instanceof ZodError) {
          for (const issue of error.issues) {
            issues.push({ file: file.name, record: index + 1, path: issue.path.slice(1).join('.'), code: issue.code });
          }
        } else {
          issues.push({ file: file.name, record: index + 1, path: 'release_date', code: 'invalid_date' });
        }
      }
    }
  }
  return { valid, issues };
}

async function main([command, ...args]: string[]) {
  if (command === 'db:migrate' || command === 'db:migrate:dry') {
    console.log(JSON.stringify(await migrate(command.endsWith(':dry'))));
    return;
  }
  if (command === 'db:check') {
    const client = connect(databaseUrl());
    try {
      await client.connect();
      console.log(JSON.stringify((await client.query("select 1 as ok, current_setting('server_version') as version")).rows[0]));
    } catch (error) {
      throw databaseError(error);
    } finally {
      await client.end().catch(() => {});
    }
    return;
  }
  const dryRun = command === 'import:dry' || args[0] === '--dry-run';
  const paths = args[0] === '--dry-run' ? args.slice(1) : args;
  if (paths.length === 1 && ['-h', '--help'].includes(paths[0]!)) {
    console.log(usage);
    return;
  }
  if (!paths.length || paths.some(path => path.startsWith('-'))) throw new Error(usage);
  const files = await readInputs(paths);
  if (command === 'analyze') {
    console.log(JSON.stringify(profile(files), null, 2));
    return;
  }
  const { valid, issues } = validate(files);
  if (issues.length) {
    console.error(JSON.stringify({ validated: valid.length, issues }, null, 2));
    process.exitCode = 1;
    return;
  }
  if (dryRun || command === 'validate') {
    console.log(JSON.stringify({ files: files.length, validated: valid.length, dryRun, issues }));
    return;
  }
  const url = databaseUrl();
  await ensureDevelopment(url);
  const rawSize = process.env.IMPORT_BATCH_SIZE ?? '100';
  const batchSize = Number(rawSize);
  if (!/^\d+$/u.test(rawSize) || !Number.isSafeInteger(batchSize) || batchSize < 1) {
    throw new Error('IMPORT_BATCH_SIZE debe ser un entero positivo.');
  }
  const client = connect(url);
  try {
    await client.connect();
    await client.query('BEGIN');
    const result = await writeCatalog(client, valid, batchSize);
    await client.query('COMMIT');
    console.log(JSON.stringify({ files: files.length, validated: valid.length, ...result,
      unchanged: valid.length - result.changed }));
  } catch (error) {
    throw databaseError(error);
  } finally {
    await client.end().catch(() => {});
  }
}

function databaseError(error: unknown) {
  const pg = error as { code?: string; message?: string };
  const code = pg.code && /^[A-Z0-9_]{2,40}$/u.test(pg.code) ? pg.code : undefined;
  return new Error(`Falló PostgreSQL (${code ?? (/timeout/i.test(pg.message ?? '') ? 'timeout' : 'error sin código')}).`);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error && !(error instanceof TypeError) ? error.message : 'Configuración o entrada inválida.');
  process.exitCode = 1;
});
