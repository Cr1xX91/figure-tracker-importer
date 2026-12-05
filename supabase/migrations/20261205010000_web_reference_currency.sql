begin;

alter table public.user_preferences
    add column reference_currency text
    check (reference_currency = '' or reference_currency ~ '^[A-Z]{3}$');

grant insert (reference_currency), update (reference_currency)
    on public.user_preferences to authenticated;

comment on column public.user_preferences.reference_currency is
    'Optional ISO 4217 reference for new entries. NULL has never been configured; empty text explicitly clears the reference.';

notify pgrst, 'reload schema';
commit;
