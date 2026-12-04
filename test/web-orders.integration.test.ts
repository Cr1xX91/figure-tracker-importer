import { PGlite } from '@electric-sql/pglite'
import { readFile } from 'node:fs/promises'
import { it } from 'vitest'

it('aísla pedidos, valida transiciones y mantiene pagos parciales e idempotentes', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create schema auth;
      create schema figtracker_importer;
      create table auth.users(id uuid primary key);
      create table figtracker_importer.figures(id uuid primary key, is_hidden boolean not null);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create function figtracker_importer.require_app_user() returns uuid language sql stable as $$
        select auth.uid()
      $$;
      create table public.acquisitions(user_id uuid, figure_id uuid, payload jsonb, primary key (user_id, figure_id));
      create function public.figtracker_save_my_acquisition(figure uuid, acquisition jsonb, adding boolean) returns void
      language sql security definer as $$
        insert into public.acquisitions values (auth.uid(), figure, acquisition) on conflict do nothing
      $$;
      insert into auth.users values ('10000000-0000-4000-8000-000000000001'), ('10000000-0000-4000-8000-000000000002');
      insert into figtracker_importer.figures values ('20000000-0000-4000-8000-000000000001', false);
    `)
    await db.exec(await readFile('supabase/migrations/20261204011000_web_orders.sql', 'utf8'))
    await db.exec(`
      set role authenticated;
      do $$
      declare
        order_id uuid := '30000000-0000-4000-8000-000000000001';
        second_id uuid := '30000000-0000-4000-8000-000000000002';
        item_id uuid;
        payment_id uuid := '40000000-0000-4000-8000-000000000001';
        order_draft jsonb := '{"store":"AmiAmi","currency":"JPY","reservedOn":"2026-12-03",
          "items":[{"figureId":"20000000-0000-4000-8000-000000000001","quantity":2,"unitPrice":"5700"}]}'::jsonb;
      begin
        perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
        perform public.figtracker_register_my_order(order_id, order_draft);
        perform public.figtracker_register_my_order(order_id, order_draft);
        perform public.figtracker_pay_my_order(order_id, payment_id, 1000, '2026-12-03');
        perform public.figtracker_pay_my_order(order_id, payment_id, 1000, '2026-12-03');
        assert jsonb_array_length(public.figtracker_my_orders()) = 1;
        assert jsonb_array_length(public.figtracker_my_orders()->0->'payments') = 1;
        assert public.figtracker_my_orders()->0->>'status' = 'PREORDERED';
        assert public.figtracker_my_orders()->0->>'currency' = 'JPY';
        begin
          perform public.figtracker_advance_my_order(order_id, 'RECEIVED');
          raise exception 'Accepted invalid transition';
        exception when check_violation then null;
        end;
        perform public.figtracker_advance_my_order(order_id, 'PENDING_PAYMENT');
        perform public.figtracker_advance_my_order(order_id, 'CANCELLED');
        assert public.figtracker_my_orders()->0->>'status' = 'CANCELLED';
        perform public.figtracker_register_my_order(second_id, order_draft);
        perform public.figtracker_advance_my_order(second_id, 'PREPARING_SHIPMENT');
        perform public.figtracker_advance_my_order(second_id, 'RECEIVED');
        select (p->'items'->0->>'id')::uuid into item_id from jsonb_array_elements(public.figtracker_my_orders()) p where p->>'id'=second_id::text;
        assert public.figtracker_collect_order_item(item_id);
        assert not public.figtracker_collect_order_item(item_id);
        perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', false);
        assert public.figtracker_my_orders() = '[]'::jsonb;
        begin
          perform public.figtracker_advance_my_order(order_id, 'RECEIVED');
          raise exception 'Allowed access to another account';
        exception when insufficient_privilege then null;
        end;
      end $$;
      reset role;
      do $$ begin
        assert (select count(*) from public.acquisitions) = 1;
        assert (select payload->>'purchasePrice' from public.acquisitions) = '11400.00';
      end $$;
    `)
  } finally {
    await db.close()
  }
})
