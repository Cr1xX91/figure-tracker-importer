-- Run only on an isolated fixture database seeded with the users and figure below.
begin;
set local role authenticated;
do $$
declare
    owner_id uuid := '10000000-0000-4000-8000-000000000001';
    other_id uuid := '10000000-0000-4000-8000-000000000002';
    item_id uuid := '20000000-0000-4000-8000-000000000001';
    first_list uuid;
    second_list uuid;
begin
    perform set_config('request.jwt.claim.sub', owner_id::text, true);
    perform public.figtracker_set_my_figure(item_id, 'collection', true);
    first_list := public.figtracker_change_my_custom_list('create', list_name => 'First');
    second_list := public.figtracker_change_my_custom_list('create', list_name => 'Second');
    perform public.figtracker_change_my_custom_list('membership', first_list, null, item_id, true);
    perform public.figtracker_change_my_custom_list('membership', first_list, null, item_id, true);
    perform public.figtracker_change_my_custom_list('membership', second_list, null, item_id, true);
    assert jsonb_path_query_array(public.figtracker_my_custom_lists(), '$[*].figureIds.size()') = '[1,1]'::jsonb;

    perform set_config('request.jwt.claim.sub', other_id::text, true);
    assert public.figtracker_my_custom_lists() = '[]'::jsonb;
    assert public.figtracker_my_lists() = '[]'::jsonb;
    begin
        perform public.figtracker_change_my_custom_list('rename', first_list, 'Hijacked');
        raise exception 'An account renamed a list it does not own';
    exception when no_data_found then null;
    end;
    begin
        perform public.figtracker_change_my_custom_list('delete', first_list);
        raise exception 'An account deleted a list it does not own';
    exception when no_data_found then null;
    end;
    begin
        perform public.figtracker_change_my_custom_list('membership', first_list, null, item_id, false);
        raise exception 'An account modified a list it does not own';
    exception when no_data_found then null;
    end;
    begin
        perform * from figtracker_importer.user_list_items;
        raise exception 'An authenticated account received raw table access';
    exception when insufficient_privilege then null;
    end;

    perform set_config('request.jwt.claim.sub', owner_id::text, true);
    perform public.figtracker_change_my_custom_list('rename', first_list, 'Renamed');
    perform public.figtracker_change_my_custom_list('delete', first_list);
    assert public.figtracker_my_custom_lists() = jsonb_build_array(jsonb_build_object(
        'id', second_list, 'name', 'Second', 'figureIds', jsonb_build_array(item_id)
    ));
    assert public.figtracker_my_lists() = jsonb_build_array(jsonb_build_object(
        'figureId', item_id, 'list', 'collection'
    ));
end;
$$;
reset role;
-- Exercise RLS even if a future grant is added. These fixture grants roll back.
grant usage on schema figtracker_importer, auth to authenticated;
grant select, update, delete on figtracker_importer.user_lists, figtracker_importer.user_list_items to authenticated;
set local role authenticated;
do $$
declare affected integer;
begin
    assert (select count(*) from figtracker_importer.user_lists) = 1;
    assert (select count(*) from figtracker_importer.user_list_items) = 1;
    perform set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
    assert (select count(*) from figtracker_importer.user_lists) = 0;
    assert (select count(*) from figtracker_importer.user_list_items) = 0;
    update figtracker_importer.user_lists set name = 'Hijacked';
    get diagnostics affected = row_count;
    assert affected = 0;
    delete from figtracker_importer.user_list_items;
    get diagnostics affected = row_count;
    assert affected = 0;
end;
$$;
rollback;
