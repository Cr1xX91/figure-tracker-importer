import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { it } from 'vitest';

it('restricts preference reads and upserts to the owner and rejects invalid options', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create role anon;
      create role authenticated;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable
      as $$ select current_setting('request.jwt.claim.sub', true)::uuid $$;
      insert into auth.users values
        ('10000000-0000-4000-8000-000000000001'),
        ('10000000-0000-4000-8000-000000000002');
    `);
    await db.exec(await readFile('supabase/migrations/20261203220000_web_user_appearance.sql','utf8'));
    await db.exec(`
      insert into public.user_preferences(user_id, theme)
      values ('10000000-0000-4000-8000-000000000001', 'dark');
    `);
    await db.exec(await readFile('supabase/migrations/20261205010000_web_reference_currency.sql', 'utf8'));
    await db.exec(`
      set role authenticated;
      select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
      do $$ begin
        assert (select theme from public.user_preferences) = 'dark';
        assert (select reference_currency from public.user_preferences) is null;
      end $$;
      insert into public.user_preferences(user_id,theme,accent_color,dark_surface,reference_currency)
        values ('10000000-0000-4000-8000-000000000001','amoled','teal','slate','MXN')
        on conflict (user_id) do update set
          user_id=excluded.user_id,theme=excluded.theme,
          accent_color=excluded.accent_color,dark_surface=excluded.dark_surface,
          reference_currency=excluded.reference_currency;
      do $$
      begin
        assert (select accent_color from public.user_preferences) = 'teal';
        assert (select reference_currency from public.user_preferences) = 'MXN';
        update public.user_preferences set reference_currency='';
        assert (select reference_currency from public.user_preferences) = '';
        update public.user_preferences set reference_currency='JPY';
        begin
          update public.user_preferences set reference_currency='peso';
          raise exception 'Invalid currency';
        exception when check_violation then null;
        end;
        begin
          update public.user_preferences set accent_color='#fff';
          raise exception 'Invalid accent';
        exception when check_violation then null;
        end;
        perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
        assert (select count(*) from public.user_preferences) = 0;
        update public.user_preferences set reference_currency='USD';
        assert not found;
        begin
          insert into public.user_preferences(user_id) values ('10000000-0000-4000-8000-000000000001');
          raise exception 'Cross-account insert';
        exception when insufficient_privilege then null;
        end;
        insert into public.user_preferences(user_id, reference_currency)
        values ('10000000-0000-4000-8000-000000000002', 'EUR');
        assert (select reference_currency from public.user_preferences) = 'EUR';
        perform set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
        assert (select reference_currency from public.user_preferences) = 'JPY';
      end;
      $$;
      reset role;
      set role anon;
      do $$
      begin
        begin
          perform 1 from public.user_preferences;
          raise exception 'Anonymous access';
        exception when insufficient_privilege then null;
        end;
      end;
      $$;
    `);
  } finally { await db.close(); }
});
