import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { it } from 'vitest';

it('provides paginated public cards, saved cards, detail and artwork without changing the existing RPC', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema figtracker_importer;
      create function figtracker_importer.figtracker_catalog() returns jsonb
      language sql as $$
        select jsonb_agg(jsonb_build_object(
          'id', lpad(n::text,8,'0') || '-0000-4000-8000-000000000000',
          'characters', array['Álice'], 'brands', array['Kotobukiya'],
          'category','Prepainted','line','ARTFX J','origin','Pocket Monsters',
          'scale','1/8','releases','05/23/2019','coverImage','https://example.test/' || n,
          'images',array['https://example.test/other'], 'isHidden', n=26))
        from generate_series(1,26) n
      $$;
      create function public.figtracker_app_catalog() returns jsonb
      language sql stable security definer set search_path = '' as $$
        select jsonb_path_query_array(figtracker_importer.figtracker_catalog(), '$[*] ? (@.isHidden == false)')
      $$;
    `);
    await db.exec(await readFile('supabase/migrations/20261202210000_add_web_catalog_query.sql', 'utf8'));
    await db.exec(`
      set role anon;
      do $$
      declare first jsonb := public.figtracker_web_catalog(q=>'ALICE', brand=>'Kotobukiya');
      declare second jsonb := public.figtracker_web_catalog(page=>2);
      declare target uuid := (first->'figures'->0->>'id')::uuid;
      begin
        assert (first->>'total')::int = 25;
        assert jsonb_array_length(first->'figures') = 24;
        assert (first->>'hasNext')::boolean;
        assert not (first->'figures'->0 ? 'images');
        assert first->'facets'->'brand' = '["Kotobukiya"]'::jsonb;
        assert jsonb_array_length(second->'figures') = 1;
        assert not (second->>'hasNext')::boolean;
        assert public.figtracker_web_figure(target)->>'id' = target::text;
        assert public.figtracker_web_figure('00000026-0000-4000-8000-000000000000') is null;
        assert jsonb_array_length(public.figtracker_web_catalog(ids=>target::text)->'figures') = 1;
        assert jsonb_array_length(public.figtracker_web_artwork()) = 12;
        assert jsonb_array_length(public.figtracker_app_catalog()) = 25;
      end $$;
    `);
  } finally {
    await db.close();
  }
});
