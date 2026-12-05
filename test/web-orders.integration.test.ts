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
      create table figtracker_importer.app_users(user_id uuid primary key, banned_at timestamptz);
      create table figtracker_importer.figures(id uuid primary key, is_hidden boolean not null, releases text);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create function figtracker_importer.require_app_user() returns uuid language plpgsql security definer as $$
      begin
        insert into figtracker_importer.app_users(user_id) values (auth.uid()) on conflict do nothing;
        return auth.uid();
      end;
      $$;
      create table public.acquisitions(user_id uuid, figure_id uuid, payload jsonb, primary key (user_id, figure_id));
      create function public.figtracker_save_my_acquisition(figure uuid, acquisition jsonb, adding boolean) returns void
      language sql security definer as $$
        insert into public.acquisitions values (auth.uid(), figure, acquisition) on conflict do nothing
      $$;
      insert into auth.users values ('10000000-0000-4000-8000-000000000001'), ('10000000-0000-4000-8000-000000000002');
      insert into figtracker_importer.app_users(user_id) select id from auth.users;
      insert into figtracker_importer.figures values ('20000000-0000-4000-8000-000000000001', false, '07/2027 (Japan) • 1000 JPY');
    `)
    await db.exec(await readFile('supabase/migrations/20261204011000_web_orders.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261204012000_web_order_edit.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261204013000_web_order_wrapped_events.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261204014000_web_order_read_only.sql', 'utf8'))
    await db.exec(await readFile('supabase/migrations/20261205030000_web_order_status_history.sql', 'utf8'))

    await db.exec(`
      grant usage on schema auth, figtracker_importer to authenticated;
      grant select on figtracker_importer.orders, figtracker_importer.order_items,
          figtracker_importer.order_payments, figtracker_importer.order_stores,
          figtracker_importer.order_status_history, figtracker_importer.order_collection_receipts to authenticated;
      set role anon;
      do $$ begin
        begin
          perform public.figtracker_my_orders();
          raise exception 'Anonymous access allowed';
        exception when insufficient_privilege then null;
        end;
      end $$;
      reset role;
    `)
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
        perform public.figtracker_edit_my_order(order_id, '{"store":"AmiAmi","expectedPaymentOn":"2027-07-09","trackingNumber":"AA001"}');
        assert public.figtracker_my_orders()->0->>'expectedPaymentOn' = '2027-07-09';
        assert public.figtracker_my_orders()->0->>'trackingNumber' = 'AA001';
        assert jsonb_array_length(public.figtracker_my_order_events('2027-07-01')) = 1;
        assert public.figtracker_my_order_events('2027-07-01') = public.figtracker_my_order_events('2027-07-01');
        assert public.figtracker_my_wrapped_orders()->0->'items'->0->>'quantity' = '2';
        assert (public.figtracker_my_wrapped_orders()->0) ? 'currency' = false;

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
        assert (public.figtracker_my_orders()->0->>'createdAt')::timestamptz is not null;
        assert public.figtracker_my_orders()->0->'statusHistory'->0->>'status' = 'PREORDERED';
        assert public.figtracker_my_orders()->0->'statusHistory'->1->>'status' = 'PENDING_PAYMENT';
        assert public.figtracker_my_orders()->0->'statusHistory'->2->>'status' = 'CANCELLED';
        assert (public.figtracker_my_orders()->0->'statusHistory'->2->>'changedAt')::timestamptz is not null;
        perform public.figtracker_register_my_order(second_id, order_draft || '{"deposit":"500"}');
        perform public.figtracker_register_my_order(second_id, order_draft || '{"deposit":"500"}');
        assert jsonb_array_length((select p->'payments' from jsonb_array_elements(public.figtracker_my_orders()) p where p->>'id' = second_id::text)) = 1;
        perform public.figtracker_advance_my_order(second_id, 'PREPARING_SHIPMENT');
        perform public.figtracker_advance_my_order(second_id, 'RECEIVED');
        select (p->'items'->0->>'id')::uuid into item_id from jsonb_array_elements(public.figtracker_my_orders()) p where p->>'id'=second_id::text;
        assert public.figtracker_collect_order_item(item_id);
        assert not public.figtracker_collect_order_item(item_id);
        perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', false);
        assert public.figtracker_my_orders() = '[]'::jsonb;
        assert (select count(*) from figtracker_importer.orders) = 0;
        assert (select count(*) from figtracker_importer.order_items) = 0;
        assert (select count(*) from figtracker_importer.order_payments) = 0;
        assert (select count(*) from figtracker_importer.order_status_history) = 0;
        assert (select count(*) from figtracker_importer.order_stores) = 0;
        assert (select count(*) from figtracker_importer.order_collection_receipts) = 0;

        assert public.figtracker_my_wrapped_orders() = '[]'::jsonb;
        assert public.figtracker_my_order_events('2027-07-01') = '[]'::jsonb;
        begin
          perform public.figtracker_advance_my_order(order_id, 'RECEIVED');
          raise exception 'Allowed access to another account';
        exception when insufficient_privilege then null;
        end;
      end $$;
      reset role;
      do $$ begin
        update figtracker_importer.figures set releases = '2027-07 · 2000 JPY';
        assert (select count(*) from figtracker_importer.catalog_release_changes) = 0;
        update figtracker_importer.figures set releases = '2027-09 · 2000 JPY';
        assert (select count(*) from figtracker_importer.catalog_release_changes) = 1;
        assert (select count(*) from public.acquisitions) = 1;
        assert (select payload->>'purchasePrice' from public.acquisitions) = '11400.00';
      end $$;
    `)
    await db.exec(`
      begin read only;
      set local role authenticated;
      do $$ begin
        perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
        assert jsonb_array_length(public.figtracker_my_orders()) = 2;
        assert jsonb_array_length(public.figtracker_my_wrapped_orders()) = 2;
        assert jsonb_typeof(public.figtracker_my_order_events('2027-07-01')) = 'array';
        perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
        assert public.figtracker_my_orders() = '[]'::jsonb;
        perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
        begin
          perform public.figtracker_my_orders();
          raise exception 'Allowed account outside FigTracker';
        exception when insufficient_privilege then null;
        end;
      end $$;
      rollback;
    `)
    await db.exec(await readFile('supabase/migrations/20261205020000_web_preorder_eligibility.sql', 'utf8'))
    await db.exec(`
      insert into figtracker_importer.figures(id, is_hidden, releases) values (
        '20000000-0000-4000-8000-000000000002', false,
        '2008-05 · 35,640 JPY' || chr(10) ||
        to_char((now() at time zone 'UTC')::date, 'YYYY-MM') || ' (Japan)' || chr(10) ||
        to_char((now() at time zone 'UTC')::date + 1, 'MM/DD/YYYY') || ' as Re-release (Japan)'
      );
      set role authenticated;
      do $$
      declare
        figure uuid := '20000000-0000-4000-8000-000000000002';
        current_day date := (now() at time zone 'UTC')::date;
        future text := to_char(current_day + 1, 'YYYY-MM-DD');
        candidate text;
        order_key uuid := gen_random_uuid();
        preorder_key uuid := gen_random_uuid();
        draft jsonb := jsonb_build_object('reservedOn', current_day::text);
      begin
        perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', false);
        perform public.figtracker_register_my_order(order_key, draft || jsonb_build_object(
          'mode', 'order', 'items', jsonb_build_array(jsonb_build_object('figureId', figure, 'quantity', 1))));
        assert (select status from figtracker_importer.orders where id = order_key) = 'PENDING_PAYMENT';
        perform public.figtracker_register_my_order(preorder_key, draft || jsonb_build_object(
          'mode', 'preorder', 'items', jsonb_build_array(jsonb_build_object('figureId', figure,
            'quantity', 1, 'releaseDate', future, 'releaseRegion', 'Japan'))));
        assert (select status from figtracker_importer.orders where id = preorder_key) = 'PREORDERED';
        foreach candidate in array array[null, '2008-05', to_char(current_day, 'YYYY-MM'),
          current_day::text, to_char(current_day + 60, 'YYYY-MM-DD'), '2099-02-30'] loop
          begin
            perform public.figtracker_register_my_order(gen_random_uuid(), draft || jsonb_build_object(
              'mode', 'preorder', 'items', jsonb_build_array(jsonb_build_object('figureId', figure,
                'quantity', 1, 'releaseDate', candidate, 'releaseRegion', 'Japan'))));
            raise exception 'Invalid preorder accepted';
          exception when check_violation then null;
          end;
        end loop;
      end $$;
      reset role;
    `)
  } finally {
    await db.close()
  }
})
