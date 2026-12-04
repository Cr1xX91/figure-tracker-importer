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
  await db.exec(`
    insert into figtracker_importer.app_users values ('10000000-0000-4000-8000-000000000001', null);
    insert into figtracker_importer.personal_figures(user_id, figure_id, list_name)
    values ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'wishlist');
  `)
  await db.exec(await readFile('supabase/migrations/20261202190000_record_collection_added_at.sql', 'utf8'))
  await db.exec(`
    set role authenticated;
    do $$
    declare items jsonb;
    begin
      perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
      perform public.figtracker_set_my_figure('20000000-0000-4000-8000-000000000001', 'collection', true);
      items := public.figtracker_my_lists();
      assert jsonb_array_length(items) = 2;
      assert jsonb_path_exists(items, '$[*] ? (@.list == "collection" && exists(@.addedAt))');
      assert not jsonb_path_exists(items, '$[*] ? (@.list == "wishlist" && exists(@.addedAt))');
      perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
      assert public.figtracker_my_lists() = '[]'::jsonb;
    end;
    $$;
  `)
  await db.exec('reset role')
  await db.exec(await readFile('supabase/migrations/20261204015000_web_list_covers.sql', 'utf8'))
  await db.exec(`
    set role authenticated;
    do $$
    declare
      album uuid;
      figure constant uuid := '20000000-0000-4000-8000-000000000001';
    begin
      perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
      album := public.figtracker_change_my_custom_list('create', list_name => 'Álbum');
      begin
        perform public.figtracker_set_my_list_cover(album, figure);
        raise exception 'Accepted figure outside album';
      exception when no_data_found then null;
      end;
      perform public.figtracker_change_my_custom_list('membership', album, target_figure => figure, included => true);
      perform public.figtracker_set_my_list_cover(album, figure);
      assert (select x->>'coverFigureId' from jsonb_array_elements(public.figtracker_my_custom_lists()) x where x->>'id'=album::text) = figure::text;

      perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
      begin
        perform public.figtracker_set_my_list_cover(album, null);
        raise exception 'Accepted edit by another owner';
      exception when no_data_found then null;
      end;
      perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
      perform public.figtracker_set_my_list_cover(album, null);
      assert (select x->'coverFigureId' from jsonb_array_elements(public.figtracker_my_custom_lists()) x where x->>'id'=album::text) = 'null'::jsonb;
      perform public.figtracker_set_my_list_cover(album, figure);
      perform public.figtracker_change_my_custom_list('membership', album, target_figure => figure, included => false);
      assert (select x->'coverFigureId' from jsonb_array_elements(public.figtracker_my_custom_lists()) x where x->>'id'=album::text) = 'null'::jsonb;
      perform public.figtracker_change_my_custom_list('membership', album, target_figure => figure, included => true);
      perform public.figtracker_set_my_list_cover(album, figure);
      perform public.figtracker_change_my_custom_list('delete', album);
      assert jsonb_array_length(public.figtracker_my_lists()) = 2;
      assert not has_function_privilege('anon', 'public.figtracker_set_my_list_cover(uuid,uuid)', 'EXECUTE');
    end;
    $$;
    reset role;
  `)

} finally { await db.close() }
});
