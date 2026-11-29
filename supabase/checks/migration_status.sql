select m.migration, m.applied
from (values
  ('20261026000100_sponsored_family', to_regclass('public.sponsorships') is not null),
  ('20261029000100_co_parent_invites', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'household_invitations' and column_name = 'invitee_role')),
  ('20261029000200_enable_sponsored_family', coalesce((select enabled from public.feature_flags where key = 'sponsored_family'), false)),
  ('20261030000100_bedtime_thursdays', to_regclass('public.book_features') is not null),
  ('20261030000200_readli_gives_back', to_regclass('public.donation_requests') is not null),
  ('20261031000100_feedback_responses', to_regclass('public.feedback_responses') is not null),
  ('20261103000100_cancel_complimentary', exists (select 1 from pg_proc where proname = 'cancel_complimentary_gift')),
  ('20261103000400_account_deletion_checks', exists (select 1 from pg_proc where proname = 'consent_receipts_require_owner')),
  ('20261104000100_security_hardening', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'household_kids_pins' and column_name = 'failed_attempts')),
  ('20261105000100_growth_metrics', to_regclass('public.household_acquisition') is not null),
  ('20261112000100_voice_home_progress', to_regclass('public.voice_home_progress') is not null),
  ('20261114000300_gift_single_family_credits', exists (select 1 from public.email_switches where email_id = 'S7')),
  ('20261115000100_gift_listeners_match_plan', exists (select 1 from pg_proc where proname = 'accept_sponsored_invitation')),
  ('20261115000200_help_chat_usage', to_regclass('public.help_chat_usage') is not null),
  ('20261115000300_site_banner', to_regclass('public.site_banner') is not null),
  ('20261129000100_holiday_third_storyteller', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sponsorships' and column_name = 'bonus_narrator_slots'))
) as m (migration, applied)
order by m.migration;
