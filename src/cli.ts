import { ZodError } from 'zod';
import { writeCatalog } from './catalog';
import { connect, databaseUrl, ensureDevelopment, migrate } from './database';
import { completenessWarnings, parseFigures, type Figure } from './figures';
import { readInputs, type InputFile } from './input';
import { profile } from './profile';

const usage = 'Usage: npm run <analyze|validate|import:dry|import> -- <JSON file or directory> [...]';

function validate(files: InputFile[]) {
  const issues: { file: string; record?: number; path?: string; code: string }[] = [];
  const warnings: { file: string; record: number; id: string; fields: string[] }[] = [];
  const seen = new Set<string>();
  const valid: Figure[] = [];
  for (const file of files) {
    if (!file.records.length) issues.push({ file: file.name, code: 'empty_input' });
    for (const [index, input] of file.records.entries()) {
      try {
        const [figure] = parseFigures([input]);
        if (seen.has(figure!.id)) {
          issues.push({ file: file.name, record: index + 1, path: 'id', code: 'duplicate_uuid' });
          continue;
        }
        seen.add(figure!.id);
        valid.push(figure!);
        const fields = completenessWarnings(figure!);
        if (fields.length) warnings.push({ file: file.name, record: index + 1, id: figure!.id, fields });
      } catch (error) {
        if (error instanceof ZodError) {
          for (const issue of error.issues) {
            issues.push({ file: file.name, record: index + 1, path: issue.path.slice(1).join('.'), code: issue.code });
          }
        } else {
          issues.push({ file: file.name, record: index + 1, path: 'classification', code: 'invalid_classification' });
        }
      }
    }
  }
  return { valid, issues, warnings };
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
  const dryRun = command === 'import:dry' || args.includes('--dry-run');
  const accepted = command === 'import' && args.includes('--accept-incomplete');
  const paths = args.filter(argument => argument !== '--dry-run' && !(accepted && argument === '--accept-incomplete'));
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
  const { valid, issues, warnings } = validate(files);
  if (issues.length) {
    console.error(JSON.stringify({ validated: valid.length, issues, warnings }, null, 2));
    process.exitCode = 1;
    return;
  }
  if (dryRun || command === 'validate') {
    console.log(JSON.stringify({ files: files.length, validated: valid.length, dryRun, issues, warnings }));
    return;
  }
  if (warnings.length && !accepted) {
    console.error(JSON.stringify({ validated: valid.length, warnings,
      action: 'Review the records, then rerun with --accept-incomplete if the fields are unavailable.' }, null, 2));
    process.exitCode = 1;
    return;
  }
  const url = databaseUrl();
  await ensureDevelopment(url);
  const rawSize = process.env.IMPORT_BATCH_SIZE ?? '100';
  const batchSize = Number(rawSize);
  if (!/^\d+$/u.test(rawSize) || !Number.isSafeInteger(batchSize) || batchSize < 1) {
    throw new Error('IMPORT_BATCH_SIZE must be a positive integer.');
  }
  const client = connect(url);
  try {
    await client.connect();
    await client.query('BEGIN');
    const result = await writeCatalog(client, valid, batchSize);
    await client.query('COMMIT');
    console.log(JSON.stringify({ files: files.length, validated: valid.length, warnings, ...result,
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
  return new Error(`PostgreSQL operation failed (${code ?? (/timeout/i.test(pg.message ?? '') ? 'timeout' : 'no error code')}).`);
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error && !(error instanceof TypeError) ? error.message : 'Invalid configuration or input.');
  process.exitCode = 1;
});
