import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { it } from 'vitest';

it('finalizes only ended periods and protects immutable snapshots by owner', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create role anon;
      create role authenticated;
      grant usage on schema auth to authenticated;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
      insert into auth.users values
        ('10000000-0000-4000-8000-000000000001'),
        ('10000000-0000-4000-8000-000000000002');
    `);
    await db.exec(await readFile('supabase/migrations/20261203230000_web_user_wrapped.sql', 'utf8'));
    await db.exec(`
      set role authenticated;
      select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
      do $$
      declare owner uuid := auth.uid();
      declare data jsonb := '{"year":2020,"version":1,"stories":[{},{}],"generatedAt":"2021-01-01"}';
      begin
        insert into public.user_wrapped(user_id,year,period_start,period_end,schema_version,snapshot)
        values(owner,2020,'2020-01-01','2020-12-31',1,data);
        assert (select count(*) from public.user_wrapped) = 1;
        insert into public.user_wrapped(user_id,year,period_start,period_end,schema_version,snapshot)
        values(owner,2020,'2020-01-01','2020-12-31',1,data)
        on conflict(user_id,year) do nothing;
        assert not found;
        begin
          update public.user_wrapped set snapshot='{}';
          raise exception 'Snapshot was editable';
        exception when insufficient_privilege then null;
        end;
        begin
          insert into public.user_wrapped(user_id,year,period_start,period_end,schema_version,snapshot)
          values(owner,9999,'9999-01-01','9999-12-31',1,jsonb_set(data,'{year}','9999'));
          raise exception 'An open year was finalized';
        exception when insufficient_privilege then null;
        end;
        perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
        assert (select count(*) from public.user_wrapped) = 0;
      end
      $$;
    `);
  } finally { await db.close(); }
});
