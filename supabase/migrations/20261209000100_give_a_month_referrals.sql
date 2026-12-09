create table if not exists public.referral_payments (
  invoice_ref text primary key check (char_length(invoice_ref) between 1 and 200),
  referral_id uuid not null references public.referrals (id) on delete cascade,
  paid_at timestamptz not null default now()
);
alter table public.referral_payments enable row level security;

alter table public.reward_grants add column if not exists applied_ref text;

alter table public.reward_settings alter column referral_paid_cycles set default 1;
update public.reward_settings set referral_paid_cycles = 1, program_public = true, updated_at = now();
update public.feature_flags set enabled = true where key = 'readli_rewards';

create or replace function public.record_referral_payment(p_household uuid, p_invoice text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ref public.referrals;
  v_needed smallint;
  v_grant uuid;
begin
  select * into v_ref from public.referrals
  where referred_household_id = p_household and rejected_reason is null;
  if not found then
    return null;
  end if;
  insert into public.referral_payments (invoice_ref, referral_id) values (p_invoice, v_ref.id)
  on conflict (invoice_ref) do nothing;
  if not found then
    return null;
  end if;
  update public.referrals set paid_cycles = paid_cycles + 1 where id = v_ref.id returning * into v_ref;
  select referral_paid_cycles into v_needed from public.reward_settings;
  if v_ref.paid_cycles < v_needed then
    return null;
  end if;
  if exists (select 1 from public.reward_grants where referral_id = v_ref.id) then
    return null;
  end if;
  update public.referrals set qualified_at = coalesce(qualified_at, now()) where id = v_ref.id;
  begin
    insert into public.reward_grants (household_id, referral_id) values (v_ref.referrer_household_id, v_ref.id)
    returning id into v_grant;
  exception when check_violation or unique_violation then
    return null;
  end;
  return v_grant;
end;
$$;

revoke all on function public.record_referral_payment(uuid, text) from public, anon, authenticated;
