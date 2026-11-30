alter table public.guidance_calls
  drop constraint guidance_calls_mode_check,
  add constraint guidance_calls_mode_check check (mode in ('phone', 'browser', 'dashboard_test'));
