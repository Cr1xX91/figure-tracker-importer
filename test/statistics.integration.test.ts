import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { it } from 'vitest';

it('limits each statistics page to the authenticated owner and returns decimal strings without private notes', async () => {
  const db = new PGlite();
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
      create table figtracker_importer.figures (
        id uuid primary key, is_hidden boolean not null default false,
        category_id bigint not null default 1, classification_id bigint not null default 1,
        origin_id bigint not null default 1, scale_id bigint, cover_image text
      );
      create table figtracker_importer.categories (id bigint primary key, name text);
      create table figtracker_importer.classifications (id bigint primary key, name text);
      create table figtracker_importer.origins (id bigint primary key, name text);
      create table figtracker_importer.scales (id bigint primary key, name text);
      create table figtracker_importer.companies (id bigint primary key, name text);
      create table figtracker_importer.characters (id bigint primary key, name text);
      create table figtracker_importer.figure_companies (figure_id uuid, company_id bigint);
      create table figtracker_importer.figure_characters (figure_id uuid, character_id bigint);
      create function figtracker_importer.figtracker_catalog() returns jsonb
      language sql as $$ select '[]'::jsonb $$;
      insert into auth.users values
        ('10000000-0000-4000-8000-000000000001', now()),
        ('10000000-0000-4000-8000-000000000002', now());
      insert into figtracker_importer.figures(id, is_hidden)
      select (lpad(n::text,8,'0') || '-0000-4000-8000-000000000000')::uuid, n = 253
      from generate_series(1,253) n;
      insert into figtracker_importer.categories values (1, 'Prepainted');
      insert into figtracker_importer.classifications values (1, 'ARTFX J');
      insert into figtracker_importer.origins values (1, 'Pocket Monsters');
      insert into figtracker_importer.companies values (1, 'A'), (2, 'B');
      insert into figtracker_importer.characters values (1, 'Alice'), (2, 'Companion');
      insert into figtracker_importer.figure_companies values
        ('00000001-0000-4000-8000-000000000000', 1), ('00000001-0000-4000-8000-000000000000', 2);
      insert into figtracker_importer.figure_characters values
        ('00000001-0000-4000-8000-000000000000', 1), ('00000001-0000-4000-8000-000000000000', 2);
    `);
    for (const migration of [
      '20261201183000_public_catalog_and_personal_lists.sql',
      '20261201184000_add_personal_favorites.sql',
      '20261202190000_record_collection_added_at.sql',
      '20261202200000_add_collection_acquisitions.sql',
      '20261203200000_web_collection_statistics.sql',
      '20261203210000_fix_statistics_read_only.sql',
    ]) await db.exec(await readFile('supabase/migrations/' + migration, 'utf8'));
    await db.exec(`
      select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
      select figtracker_importer.require_app_user();
      select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', false);
      select figtracker_importer.require_app_user();
      select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
      insert into figtracker_importer.personal_figures(
        user_id, figure_id, list_name, purchase_price, purchase_date, added_at, currency, notes
      ) select auth.uid(), id, 'collection', 0.0001, date '2025-10-15', null, 'MXN', 'private'
          from figtracker_importer.figures
          where id <> '00000252-0000-4000-8000-000000000000';
      insert into figtracker_importer.personal_figures(user_id, figure_id, list_name)
      values (auth.uid(), '00000252-0000-4000-8000-000000000000', 'wishlist');
      begin read only;
      set local role authenticated;
      do $$
      declare first_page jsonb := public.figtracker_my_statistics();
      declare last_figure uuid := (first_page->249->>'id')::uuid;
      declare second_page jsonb := public.figtracker_my_statistics(last_figure);
      begin
        assert jsonb_array_length(first_page) = 250;
        assert jsonb_array_length(second_page) = 1;
        assert (second_page->0->>'id')::uuid > last_figure;
        assert first_page->0->'brands' = '["A","B"]'::jsonb;
        assert first_page->0->'characters' = '["Alice","Companion"]'::jsonb;
        assert first_page->0->>'purchasePrice' = '0.0001';
        assert first_page->0->>'purchaseDate' = '2025-10-15';
        assert first_page->0->>'addedDate' is null;
        assert not (first_page->0 ? 'notes');
        perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
        assert public.figtracker_my_statistics() = '[]'::jsonb;
      end;
      $$;
      commit;
      update figtracker_importer.app_users set banned_at = now()
      where user_id = '10000000-0000-4000-8000-000000000001';
      set role authenticated;
      select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
      do $$
      begin
        perform public.figtracker_my_statistics();
        raise exception 'Banned user read private statistics';
      exception when insufficient_privilege then null;
      end;
      $$;
      reset role;
      set role anon;
      do $$
      begin
        perform public.figtracker_my_statistics();
        raise exception 'Anonymous access';
      exception when insufficient_privilege then null;
      end;
      $$;
    `);
  } finally {
    await db.close();
  }
});
