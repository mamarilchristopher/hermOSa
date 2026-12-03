-- TEST APP ONLY: fake demo data so the test app has something to show. Never run this on the real database.
-- Everything here is made up: staff are "Demo ..." names, clients are "Demo Client N", amounts follow the public price list.
-- Volume follows the real pattern (CHRIS Nov 29): 5-15 Service log entries per branch per weekday, 10-20 on Sat/Sun,
-- for the last 21 days up to today (Manila). Safe to run again: it stops if demo data is already there.
DO $demo$
DECLARE
  v_org uuid := (SELECT id FROM public.organizations ORDER BY created_at LIMIT 1);
  v_admin uuid; v_auth uuid := gen_random_uuid(); b record; d date; n int; i int; s record; v_perf uuid; v_asst uuid;
  v_log uuid; v_today date := (now() AT TIME ZONE 'Asia/Manila')::date; v_k int := 0; v_staff uuid[];
BEGIN
  IF EXISTS (SELECT 1 FROM public.employees WHERE full_name LIKE 'Demo %') THEN
    RAISE NOTICE 'Demo data is already there. Nothing was changed.'; RETURN;
  END IF;
  IF current_database() <> 'postgres' AND current_database() NOT LIKE 'stg%' AND current_database() NOT LIKE 'hermosa_test%' THEN
    RAISE EXCEPTION 'Unexpected database %', current_database();
  END IF;
  PERFORM setseed(0.42);

  -- A demo admin account with no sign-in: it is only the "entered by" on the demo entries.
  INSERT INTO auth.users (id, email) VALUES (v_auth, 'demo-admin@example.invalid');
  SELECT id INTO v_admin FROM public.app_users WHERE auth_subject = v_auth;
  IF v_admin IS NULL THEN
    INSERT INTO public.app_users (organization_id, auth_subject, display_name, email)
    VALUES (v_org, v_auth, 'Demo Admin', 'demo-admin@example.invalid') RETURNING id INTO v_admin;
  END IF;
  UPDATE public.app_users SET display_name = 'Demo Admin', join_status = 'APPROVED' WHERE id = v_admin;
  -- Owner while the demo entries are written (the Service log only takes entries from management or timed-in staff),
  -- switched off at the end. It has no password, so nobody can sign in as it.
  INSERT INTO public.role_grants (user_id, role_code) VALUES (v_admin, 'OWNER');

  -- Services: a few from the public price list (price and set commission per session).
  INSERT INTO public.services (organization_id, name, price_cents, commission_cents, created_by, updated_at)
  SELECT v_org, x.name, x.p, x.c, v_admin, now() FROM (VALUES
    ('Hiko Deluxe', 899900, 45000), ('Hiko Pro', 899900, 45000), ('Ultra Max Hiko', 1400000, 70000),
    ('Ultra VLift', 1000000, 50000), ('Jawtox', 900000, 45000), ('Fillers', 899900, 45000),
    ('Carbon Laser Face', 250000, 12500), ('Diamond Peel', 100000, 5000), ('Signature facial', 100000, 5000),
    ('Glass Skin Hydrafacial', 150000, 7500), ('Lux Queen Single Session', 300000, 15000),
    ('Brilliant Single Session', 150000, 7500), ('Hifu Face and Neck', 400000, 20000), ('Diode Underarms', 149900, 7500)
  ) x(name, p, c)
  WHERE NOT EXISTS (SELECT 1 FROM public.services sv WHERE sv.organization_id = v_org AND lower(sv.name) = lower(x.name));

  -- Two demo staff per clinic.
  INSERT INTO public.employees (organization_id, branch_id, full_name, nickname, position, commission_eligible, created_by)
  SELECT v_org, br.id, 'Demo ' || nm.first || ' ' || br.code, nm.first, 'CMA', true, v_admin
  FROM public.branches br CROSS JOIN (VALUES ('Ana'), ('Bea')) nm(first)
  WHERE br.organization_id = v_org AND br.kind = 'CLINIC' AND br.active;

  FOR b IN SELECT id, code FROM public.branches WHERE organization_id = v_org AND kind = 'CLINIC' AND active ORDER BY code LOOP
    SELECT array_agg(id ORDER BY full_name) INTO v_staff FROM public.employees WHERE branch_id = b.id AND full_name LIKE 'Demo %';
    FOR d IN SELECT generate_series(v_today - 20, v_today, interval '1 day')::date LOOP
      n := CASE WHEN extract(isodow FROM d) >= 6 THEN 10 + floor(random() * 11) ELSE 5 + floor(random() * 11) END;
      IF d = v_today THEN n := greatest(2, n / 3); END IF; -- today is still going
      FOR i IN 1..n LOOP
        v_k := v_k + 1;
        SELECT id, price_cents, commission_cents INTO s FROM public.services
        WHERE organization_id = v_org AND price_cents > 0 ORDER BY random() LIMIT 1;
        v_perf := v_staff[1 + floor(random() * 2)::int];
        v_asst := CASE WHEN random() < 0.2 THEN (SELECT x FROM unnest(v_staff) x WHERE x <> v_perf LIMIT 1) END;
        INSERT INTO public.service_logs (organization_id, branch_id, service_date, service_id, amount_paid_cents, commission_type,
          performer_id, assistant_id, rate_bp, lead_share_bp, note, state, created_by, created_at, decided_by, decided_at,
          visit_kind, client_name, list_price_cents, photos_due)
        VALUES (v_org, b.id, d, s.id, s.price_cents, CASE WHEN v_asst IS NULL THEN 'SOLO' ELSE 'LEAD' END,
          v_perf, v_asst, 500, 6000, 'Demo data', CASE WHEN d = v_today AND i > n - 2 THEN 'PENDING' ELSE 'APPROVED' END,
          v_admin, (d + time '10:00' + (i * interval '25 minutes')) AT TIME ZONE 'Asia/Manila',
          CASE WHEN d = v_today AND i > n - 2 THEN NULL ELSE v_admin END,
          CASE WHEN d = v_today AND i > n - 2 THEN NULL ELSE now() END,
          'PAID', 'Demo Client ' || v_k, s.price_cents, false)
        RETURNING id INTO v_log;
        IF v_asst IS NULL THEN
          INSERT INTO public.commission_lines (service_log_id, employee_id, role, amount_cents) VALUES (v_log, v_perf, 'SOLO', s.commission_cents);
        ELSE
          INSERT INTO public.commission_lines (service_log_id, employee_id, role, amount_cents) VALUES
            (v_log, v_perf, 'LEAD', (s.commission_cents * 6000 + 5000) / 10000),
            (v_log, v_asst, 'ASSIST', s.commission_cents - (s.commission_cents * 6000 + 5000) / 10000);
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  UPDATE public.role_grants SET revoked_at = now() WHERE user_id = v_admin AND revoked_at IS NULL;
  UPDATE public.app_users SET active = false WHERE id = v_admin;
  RAISE NOTICE 'Demo data added: % Service log entries.', v_k;
END $demo$;

SELECT b.name AS branch, count(*) AS demo_entries, '₱' || to_char(sum(l.amount_paid_cents) / 100.0, 'FM999,999,990') AS demo_sales
FROM public.service_logs l JOIN public.branches b ON b.id = l.branch_id WHERE l.note = 'Demo data' GROUP BY b.name ORDER BY b.name;
