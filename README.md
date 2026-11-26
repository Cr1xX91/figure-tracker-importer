# FigTracker Importer

Run these commands from this directory:

```sh
npm ci
npm run analyze -- /path/to/input
npm run validate -- /path/to/input
npm run db:check
npm run db:migrate:dry
npm run db:migrate
npm run import:dry -- /path/to/input
npm run import -- /path/to/input
npm run typecheck
npm run build
npm test
```

Provide `DATABASE_URL` through the environment or local `.env`. Hosted writes also require `FIGTRACKER_DEV_PROJECT_REF` to match the linked Supabase development project. Set `RUN_PG_INTEGRATION=1` to run the PostgreSQL integration test on the migrated development database.

The importer reads the source files without writing to them. It resolves the eight catalogs, upserts each figure by UUID, and synchronizes the four link tables. The response always includes an array of character IDs. Releases keep the original text, images retain the input order for URLs hosted at `cdn.botwey.com`, and stats contain only `ownedBy` when supplied.

Open [figures.sql](queries/figures.sql), [figure-by-id.sql](queries/figure-by-id.sql) or [catalogs.sql](queries/catalogs.sql) in the Supabase SQL Editor. Replace the UUID in the single-figure query to fetch another figure.
