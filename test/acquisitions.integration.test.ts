import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { it } from 'vitest'

it('isolates acquisition amounts and preserves the existing collection contract', async () => {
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
  for (const migration of [
    '20261201183000_public_catalog_and_personal_lists.sql',
    '20261201184000_add_personal_favorites.sql',
    '20261202190000_record_collection_added_at.sql',
  ]) await db.exec(await readFile('supabase/migrations/' + migration, 'utf8'))
  await db.exec(`
    insert into figtracker_importer.figures(id) values ('20000000-0000-4000-8000-000000000002');
    set role authenticated;
    select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
    select public.figtracker_set_my_figure('20000000-0000-4000-8000-000000000001', 'collection', true);
    reset role;
  `)
  for (const migration of [
    '20261202200000_add_collection_acquisitions.sql',
    '20261204016000_web_acquisition_facets.sql',
  ]) await db.exec(await readFile('supabase/migrations/' + migration, 'utf8'))
  await db.exec(`
    set role authenticated;
    do $$
    declare older uuid := '20000000-0000-4000-8000-000000000001';
    declare newer uuid := '20000000-0000-4000-8000-000000000002';
    begin
      assert public.figtracker_my_acquisition(older)->>'purchasePrice' is null;
      assert public.figtracker_my_acquisition_facets()->older::text->>'hasPurchaseInfo' = 'false';
      perform public.figtracker_save_my_acquisition(older, '{"notes":"privado"}', false);
      assert public.figtracker_my_acquisition_facets()->older::text->>'hasPurchaseInfo' = 'true';
      assert not (public.figtracker_my_acquisition_facets()->older::text ? 'notes');
      perform public.figtracker_save_my_acquisition(older, '{"purchasePrice":"0","currency":"MXN"}', false);
      assert public.figtracker_my_acquisition(older)->>'purchasePrice' = '0';
      assert public.figtracker_my_acquisition(older)->>'shippingCost' is null;
      begin
        perform public.figtracker_save_my_acquisition(newer, '{"purchasePrice":"-1","currency":"MXN"}', true);
        raise exception 'Negative purchase was accepted';
      exception when check_violation then null;
      end;
      assert public.figtracker_my_acquisition(newer) is null;
      begin
        perform public.figtracker_save_my_acquisition(newer, '{"purchasePrice":"1","currency":"AAA"}', true);
        raise exception 'Invalid currency was accepted';
      exception when check_violation then null;
      end;
      perform public.figtracker_save_my_acquisition(newer, '{"purchasePrice":"191.25","currency":"USD"}', true);
      perform public.figtracker_save_my_acquisition(newer, '{"purchasePrice":"5","currency":"USD"}', true);
      assert public.figtracker_my_acquisition(newer)->>'purchasePrice' = '191.25';
      assert jsonb_array_length(public.figtracker_my_lists()) = 2;

      perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
      assert public.figtracker_my_acquisition(newer) is null;
      assert public.figtracker_my_acquisition_facets() = '{}'::jsonb;
      begin
        perform public.figtracker_save_my_acquisition(newer, '{"notes":"other owner"}', false);
        raise exception 'Cross-owner edit was accepted';
      exception when no_data_found then null;
      end;
      perform public.figtracker_save_my_acquisition(newer, null, true);
      assert public.figtracker_my_acquisition(newer)->>'purchasePrice' is null;
      assert public.figtracker_my_acquisition_facets()->newer::text->>'hasPurchaseInfo' = 'false';
      assert not (public.figtracker_my_acquisition_facets() ? older::text);

      perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
      assert public.figtracker_my_acquisition(newer)->>'purchasePrice' = '191.25';
      assert public.figtracker_my_acquisition_facets()->newer::text->>'currency' = 'USD';
      assert not (public.figtracker_my_acquisition_facets()->newer::text ? 'purchasePrice');
      perform public.figtracker_set_my_figure(newer, 'collection', false);
      assert public.figtracker_my_acquisition(newer) is null;
    end;
    $$;
    reset role;
    do $$ begin assert not has_function_privilege('anon', 'public.figtracker_my_acquisition_facets()', 'EXECUTE'); end $$;
    set role anon;
    do $$
    begin
      perform public.figtracker_my_acquisition('20000000-0000-4000-8000-000000000001');
      raise exception 'Anonymous acquisition read was accepted';
    exception when insufficient_privilege then null;
    end;
    $$;
  `)
} finally { await db.close() }
});
