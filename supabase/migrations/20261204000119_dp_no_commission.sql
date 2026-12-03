-- update-0119 (CHRIS Dec 4): a down payment (DP) entry earns NO commission. The client is only reserved and no work is
-- done that day. Whoever does the service on the day the client comes back earns 5% of the FULL price, which the app
-- already does when "This is the balance after a DP" is ticked (update-0085). Example: P500 DP today, P8,499 next week
-- on the P8,999 promo: no commission on the P500, 5% of P8,999 on the service day.
-- A down payment service is one named like "Hiko DP" or "... down payment".
-- New DP entries: saved with no commission from now on. Old DP entries: NOT touched by this file. It only COUNTS them
-- (last result). To also remove old DP commissions that are not yet on a final payslip, run afterwards, alone:
--   SELECT private.dp_commissions_0119(true);
-- Safe to run again.
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regprocedure('private.is_dp_service(text)') IS NOT NULL THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
-- Undo: update-0119-undo.sql puts log_service back exactly as it was (removed old commissions are not restored by it).

BEGIN;

-- Safety check: this update rewrites the "save a service" function, so it first makes sure the one on this database
-- is exactly the one it was built from (update-0080), or the new one (already run). If not, it stops and changes nothing.
DO $g$
DECLARE h text;
BEGIN
  SELECT md5(replace(prosrc, E'\r', '')) INTO h FROM pg_catalog.pg_proc
  WHERE oid = to_regprocedure('public.log_service(uuid,date,uuid,bigint,text,uuid,uuid,text,text)');
  IF h IS NULL OR h NOT IN ('52b0cad48f792782210ee51f7489c061', 'b26cc2423822dbb494022c51a791394c') THEN
    RAISE EXCEPTION 'STOP: the save-a-service function here is not the one update-0119 was built from (%). Nothing was changed. Send this message to Claude.', coalesce(h, 'missing');
  END IF;
END $g$;

-- Is this service a down payment? Same rule as isDpService() in the app (src/lib/commission.ts).
CREATE OR REPLACE FUNCTION private.is_dp_service(p_name text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(p_name ~* '(^|[^a-z])dp([^a-z]|$)' OR p_name ~* 'down ?payment', false)
$$;
REVOKE ALL ON FUNCTION private.is_dp_service(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_dp_service(text) TO authenticated;

-- The same log_service as before (update-0080) plus one rule: a down payment service is saved as "No commission".
CREATE OR REPLACE FUNCTION public.log_service(p_branch uuid, p_date date, p_service uuid, p_amount_cents bigint, p_type text,
  p_employee uuid, p_partner uuid, p_receipt text, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid := private.current_user_id();
  v_org uuid := private.current_org_id();
  v_type text; v_lead uuid; v_assist uuid;
  v_rate integer := 500; v_share integer := 6000;
  v_total bigint; v_lead_cents bigint; v_id uuid;
  lead_ok boolean; assist_ok boolean; v_fixed bigint; v_price bigint; v_name text;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.branches WHERE id = p_branch AND organization_id = v_org AND kind = 'CLINIC') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'UNKNOWN_BRANCH');
  END IF;
  IF NOT private.has_role(ARRAY['OWNER','FINANCE','MANAGER','CASHIER','CLINICIAN'], p_branch) THEN
    RETURN private.deny(p_branch, 'service_log');
  END IF;
  IF p_date IS NULL OR p_date > (now() AT TIME ZONE 'Asia/Manila')::date THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_DATE');
  END IF;
  IF p_amount_cents IS NULL OR p_amount_cents < 0 OR p_amount_cents > 100000000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT');
  END IF;
  SELECT commission_cents, price_cents, name INTO v_fixed, v_price, v_name FROM public.services WHERE id = p_service AND organization_id = v_org AND active;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'UNKNOWN_SERVICE'); END IF;
  -- update-0119 (CHRIS Dec 4): a down payment only reserves the client, no work is done: no commission, no assistant.
  IF private.is_dp_service(v_name) THEN p_type := 'NONCOMMI'; p_partner := NULL; END IF;
  -- update-0080: an add-on line always pays 5% of what was paid for it.
  IF current_setting('hermosa.addon', true) = '1' THEN v_fixed := NULL; END IF;
  -- update-0053: a discounted price (less than the list price) earns 5% of what was actually paid, not the set commission.
  IF v_fixed IS NOT NULL AND v_price IS NOT NULL AND p_amount_cents > 0 AND p_amount_cents < v_price THEN v_fixed := NULL; END IF;
  -- update-0042: a service with a set commission pays that amount (split 60/40 for lead/assist) on any paid visit;
  -- otherwise 5% of the amount paid. The stored rate is the effective one, for the record.
  IF v_fixed IS NOT NULL AND coalesce(p_amount_cents, 0) > 0 THEN
    v_rate := least(10000, ((v_fixed * 10000 + p_amount_cents / 2) / p_amount_cents)::integer);
  END IF;
  v_type := upper(coalesce(p_type, 'LEAD'));
  IF v_type = 'ASSIST' THEN v_type := 'LEAD'; v_lead := p_partner; v_assist := p_employee;
  ELSIF v_type = 'LEAD' THEN v_lead := p_employee; v_assist := p_partner;
  ELSIF v_type IN ('SOLO','NONCOMMI') THEN v_lead := p_employee; v_assist := NULL;
  ELSE RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST');
  END IF;
  IF v_lead IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'EMPLOYEE_REQUIRED'); END IF;
  IF v_type = 'LEAD' AND v_assist IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'ASSISTANT_REQUIRED'); END IF;
  IF v_assist = v_lead THEN RETURN jsonb_build_object('ok', false, 'error', 'SAME_PERSON'); END IF;
  SELECT commission_eligible INTO lead_ok FROM public.employees WHERE id = v_lead AND organization_id = v_org AND active;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'UNKNOWN_EMPLOYEE'); END IF;
  IF v_assist IS NOT NULL THEN
    SELECT commission_eligible INTO assist_ok FROM public.employees WHERE id = v_assist AND organization_id = v_org AND active;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'UNKNOWN_EMPLOYEE'); END IF;
  END IF;

  INSERT INTO public.service_logs (organization_id, branch_id, service_date, service_id, amount_paid_cents, commission_type,
    performer_id, assistant_id, rate_bp, lead_share_bp, receipt_no, note, created_by)
  VALUES (v_org, p_branch, p_date, p_service, p_amount_cents, v_type, v_lead, v_assist,
    CASE WHEN v_type = 'NONCOMMI' THEN 0 ELSE v_rate END, v_share,
    nullif(btrim(coalesce(p_receipt, '')), ''), nullif(btrim(coalesce(p_note, '')), ''), v_user)
  RETURNING id INTO v_id;

  -- Commission in centavos, rounded half up; the lead's share is rounded and the assistant gets the rest.
  -- update-0048: a follow-up dose already paid for (price 0 with a set commission) still pays its set commission.
  v_total := CASE WHEN v_fixed IS NOT NULL AND (p_amount_cents > 0 OR coalesce(v_price, 0) = 0) THEN v_fixed ELSE (p_amount_cents * v_rate + 5000) / 10000 END;
  IF v_type = 'SOLO' AND lead_ok THEN
    INSERT INTO public.commission_lines (service_log_id, employee_id, role, amount_cents) VALUES (v_id, v_lead, 'SOLO', v_total);
  ELSIF v_type = 'LEAD' THEN
    v_lead_cents := (v_total * v_share + 5000) / 10000;
    IF lead_ok THEN
      INSERT INTO public.commission_lines (service_log_id, employee_id, role, amount_cents) VALUES (v_id, v_lead, 'LEAD', v_lead_cents);
    END IF;
    IF assist_ok THEN
      INSERT INTO public.commission_lines (service_log_id, employee_id, role, amount_cents) VALUES (v_id, v_assist, 'ASSIST', v_total - v_lead_cents);
    END IF;
  END IF;

  PERFORM private.audit(p_branch, 'SERVICE_LOGGED', 'service_log', v_id::text, NULL,
    jsonb_build_object('date', p_date, 'type', v_type, 'amount_paid_cents', p_amount_cents));
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'state', 'PENDING');
END $$;

-- Old DP entries that still carry a commission. p_apply = false only counts. p_apply = true removes the ones NOT yet on a
-- final payslip (each removal is written to the audit log); commissions already paid on a final payslip are never touched.
CREATE OR REPLACE FUNCTION private.dp_commissions_0119(p_apply boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE x record; v_open int := 0; v_open_c bigint := 0; v_paid int := 0; v_paid_c bigint := 0; v_entries int := 0;
BEGIN
  SELECT count(*) INTO v_entries FROM public.service_logs l JOIN public.services s ON s.id = l.service_id
  WHERE private.is_dp_service(s.name) AND l.state <> 'REJECTED';
  FOR x IN
    SELECT c.id, c.amount_cents, c.employee_id, c.role, l.id AS log_id, l.branch_id,
           EXISTS (SELECT 1 FROM public.commission_paid cp WHERE cp.commission_line_id = c.id) AS paid
    FROM public.commission_lines c JOIN public.service_logs l ON l.id = c.service_log_id JOIN public.services s ON s.id = l.service_id
    WHERE private.is_dp_service(s.name) AND l.state <> 'REJECTED'
    ORDER BY l.service_date, l.created_at
  LOOP
    IF x.paid THEN v_paid := v_paid + 1; v_paid_c := v_paid_c + x.amount_cents; CONTINUE; END IF;
    v_open := v_open + 1; v_open_c := v_open_c + x.amount_cents;
    IF p_apply THEN
      PERFORM set_config('hermosa.log_delete', 'on', true);
      DELETE FROM public.commission_lines WHERE id = x.id;
      PERFORM set_config('hermosa.log_delete', 'off', true);
      PERFORM private.audit(x.branch_id, 'DP_COMMISSION_REMOVED', 'service_log', x.log_id::text,
        jsonb_build_object('employee_id', x.employee_id, 'role', x.role, 'amount_cents', x.amount_cents), NULL);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('dp_entries', v_entries,
    CASE WHEN p_apply THEN 'removed' ELSE 'not_yet_paid' END, v_open, 'pesos', round(v_open_c / 100.0, 2),
    'already_on_final_payslip_kept', v_paid, 'kept_pesos', round(v_paid_c / 100.0, 2), 'applied', coalesce(p_apply, false));
END $$;
REVOKE ALL ON FUNCTION private.dp_commissions_0119(boolean) FROM PUBLIC, anon, authenticated;

COMMIT;

SELECT CASE WHEN to_regprocedure('private.is_dp_service(text)') IS NOT NULL THEN 'update-0119 is installed' ELSE 'NOT installed: nothing was changed. Send the red message to Claude.' END AS result,
       (SELECT string_agg(name, '; ') FROM public.services WHERE private.is_dp_service(name)) AS down_payment_services,
       private.dp_commissions_0119(false) AS old_dp_entries;
