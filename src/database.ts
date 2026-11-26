import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { config } from 'dotenv';
import { Client } from 'pg';

export function databaseUrl() {
  config({ quiet: true });
  if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL.');
  return new URL(process.env.DATABASE_URL);
}

export function connect(url: URL) {
  return new Client({ connectionString: url.toString(), connectionTimeoutMillis: 10_000 });
}

export async function ensureDevelopment(url: URL) {
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return;
  const ref = process.env.FIGTRACKER_DEV_PROJECT_REF;
  const linked = (await readFile('supabase/.temp/project-ref', 'utf8').catch(() => '')).trim();
  const pooler = /\.pooler\.supabase\.(?:com|co)$/u.test(url.hostname)
    && decodeURIComponent(url.username).endsWith('.' + ref) && (!url.port || url.port === '5432');
  const direct = url.hostname === `db.${ref}.supabase.co`;
  if (!ref || !/^[a-z0-9]+$/u.test(ref) || linked !== ref || !(pooler || direct)) {
    throw new Error('Destino remoto rechazado: FIGTRACKER_DEV_PROJECT_REF, enlace local y DATABASE_URL deben identificar el mismo proyecto de desarrollo.');
  }
}

export async function migrate(dryRun: boolean) {
  const url = databaseUrl();
  await ensureDevelopment(url);
  const remote = !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const args = ['db', 'push', '--skip-vault', dryRun ? '--dry-run' : '--yes'];
  if (remote) args.push('--remote=' + process.env.FIGTRACKER_DEV_PROJECT_REF);
  const result = await new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    const child = spawn('supabase', args, {
      env: { ...process.env, SUPABASE_DB_PASSWORD: decodeURIComponent(url.password) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout.on('data', value => { output += value; });
    child.stderr.on('data', value => { output += value; });
    child.on('error', () => reject(new Error('No se pudo ejecutar Supabase CLI.')));
    child.on('close', code => resolve({ code, output }));
  });
  const migrations = [...new Set(result.output.match(/\b\d{14}_[a-z0-9_]+\.sql\b/giu) ?? [])];
  if (result.code !== 0) {
    const state = /SQLSTATE\s+([A-Z0-9]{5})/iu.exec(result.output)?.[1];
    throw new Error(`Supabase CLI falló (código ${result.code ?? 'señal'}${state ? ', SQLSTATE ' + state : ''}).`);
  }
  return { dryRun, migrations };
}
