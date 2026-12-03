-- TEST APP ONLY: makes the login you just added in the TEST project's Authentication page an Owner of the test app.
-- Run in the TEST project's SQL Editor (never the real one). Safe to run again.
-- Already run? This line says so:  select count(*) > 0 as already_run from public.role_grants where role_code = 'OWNER' and revoked_at is null and user_id in (select id from public.app_users where active);
DO $$
DECLARE u record; n int := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM public.organizations o WHERE o.id <> '00000000-0000-4000-8000-000000000001') OR to_regclass('private.test_env_migrations') IS NULL THEN
    RAISE EXCEPTION 'STOP: this does not look like the TEST database. Nothing was changed.';
  END IF;
  FOR u IN SELECT a.id FROM public.app_users a WHERE a.email NOT LIKE '%@example.invalid' LOOP
    UPDATE public.app_users SET join_status = 'APPROVED', active = true WHERE id = u.id;
    IF NOT EXISTS (SELECT 1 FROM public.role_grants WHERE user_id = u.id AND role_code = 'OWNER' AND branch_id IS NULL AND revoked_at IS NULL) THEN
      INSERT INTO public.role_grants (user_id, role_code) VALUES (u.id, 'OWNER');
    END IF;
    n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'No login found yet. Add yourself under Authentication > Users > Add user first.'; END IF;
END $$;
select display_name, email, 'OWNER of the test app' as result from public.app_users where email not like '%@example.invalid';
