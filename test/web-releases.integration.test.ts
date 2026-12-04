import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'

it('projects public release metadata and filters hidden figures and undated rows', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create function public.figtracker_app_catalog() returns jsonb language sql as $$
        select '[
          {"id":"one","characters":["Angel Bell"],"releases":"2027-07 · 4580843590754 · AmiAmi: 22,770 JPY","images":["https://example.com/bell.jpg"],"isHidden":false},
          {"id":"two","releases":"2028-01","isHidden":true},
          {"id":"three","releases":"4580843590754","isHidden":false}
        ]'::jsonb
      $$;
    `)
    await db.exec(await readFile('supabase/migrations/20261204010000_web_public_releases.sql', 'utf8'))
    await db.exec('set role anon')
    const { rows } = await db.query<{ releases: unknown }>('select public.figtracker_web_releases() as releases')
    expect(rows[0].releases).toEqual([
      expect.objectContaining({ id: 'one', cover: 'https://example.com/bell.jpg', releases: '2027-07 · 4580843590754 · AmiAmi: 22,770 JPY' }),
    ])
  } finally {
    await db.close()
  }
})
