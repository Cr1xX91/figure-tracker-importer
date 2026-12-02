import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { it } from 'vitest'

it('isolates custom lists between owners and preserves the iOS collection contract', async () => {
const db = new PGlite()
try {
  await db.exec(`
  create schema auth;
  create schema figtracker_importer;
  create role anon;
  create role authenticated;
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create table auth.users (id uuid primary key, email_confirmed_at timestamptz);
  create table figtracker_importer.app_users (user_id uuid primary key, banned_at timestamptz);
  create table figtracker_importer.figures (id uuid primary key, is_hidden boolean default false);
  create function figtracker_importer.figtracker_catalog() returns jsonb language sql as $$ select '[]'::jsonb $$;
  insert into auth.users values
    ('10000000-0000-4000-8000-000000000001', now()),
    ('10000000-0000-4000-8000-000000000002', now());
  insert into figtracker_importer.figures(id) values ('20000000-0000-4000-8000-000000000001');
  `)
  for (const path of [
    'supabase/migrations/20261201183000_public_catalog_and_personal_lists.sql',
    'supabase/migrations/20261201184000_add_personal_favorites.sql',
    'supabase/migrations/20261202180000_add_custom_lists.sql',
    'test/custom-lists-isolation.sql',
  ]) await db.exec(await readFile(path, 'utf8'))
} finally { await db.close() }
});
