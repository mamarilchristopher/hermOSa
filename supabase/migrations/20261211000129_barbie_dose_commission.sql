-- ============================================================================
-- Hermosa OS update-0129: Barbie Arms 2nd and 3rd session commission = ₱50 each (CHRIS, Dec 11 2026)
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
-- Paste this whole file into a New query, then Run. The result table lists every change.
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regprocedure('private.barbie_dose_commission_0129(boolean)') IS NULL THEN 'NOT RUN YET: run update-0129' WHEN EXISTS (SELECT 1 FROM public.services WHERE name ~* 'barbie\s*arms?' AND name ~* '(2nd|3rd|second|third)' AND active AND commission_cents IS DISTINCT FROM 5000) THEN 'NOT RUN YET (or changed again since): run update-0129' ELSE 'ALREADY RUN: tick the box on your To-Do' END AS result;
--
-- Want to look first without saving anything? Change barbie_dose_commission_0129(true) at the very bottom to (false)
-- and Run: every line then says WOULD BE ... Change it back to (true) and Run to save. Running it twice is harmless.
--
-- What it does:
--   1. PRICE LIST: every Barbie Arms 2nd / 3rd session item (e.g. "Barbie Arms Trio 2nd dose", "... 3rd dose") gets a
--      set commission of ₱50. Shown with what it was before.
--   2. OLD ENTRIES (retroactive, CHRIS: "Apply retroact"): every past Service log entry of those items gets its
--      commission re-worked to ₱50: Done by alone ₱50; with an assistant ₱30 Done by / ₱20 assistant (60/40); only
--      staff on commission get a share. Entries already on a FINAL payslip are never touched (listed). Rejected
--      entries are skipped. Each fix is written to the audit log.
--   3. CHECK ONLY: entries logged as "Barbie Arms Trio" itself with session no. 2 or 3 are listed and NOT changed
--      (they were logged under the package item, not the 2nd / 3rd session item).
--   Not changed: Barbie Arms Trio (1st session ₱300) and Barbie Arms Trio (All Doses) (₱400 = ₱300 + ₱50 + ₱50).
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION private.barbie_dose_commission_0129(p_apply boolean)
RETURNS TABLE (ord integer, part text, service text, sl_no text, service_date date, branch text, staff text,
               before_txt text, after_txt text, change_cents bigint, result text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_new constant bigint := 5000;  -- ₱50
  v_ids uuid[]; s record; l record; e record;
  v_lead_ok boolean; v_asst_ok boolean; v_type text; v_lead_c bigint; v_now jsonb; v_exp jsonb; v_locked boolean; v_result text;
  peso constant text := 'FM999,999,990.00';
BEGIN
  -- The 2nd / 3rd session items: a Barbie Arms item whose name says 2nd / 3rd (never the package or "All Doses").
  SELECT coalesce(array_agg(sv.id), '{}') INTO v_ids FROM public.services sv
  WHERE sv.name ~* 'barbie\s*arms?' AND sv.name ~* '(2nd|3rd|second|third)' AND sv.name !~* 'all\s*doses';

  -- 1. Price list ----------------------------------------------------------------------------------------------------
  FOR s IN SELECT sv.id, sv.name, sv.commission_cents, sv.active FROM public.services sv WHERE sv.id = ANY (v_ids) ORDER BY sv.name LOOP
    IF s.commission_cents IS NOT DISTINCT FROM v_new THEN
      RETURN QUERY SELECT 1, 'PRICE LIST'::text, s.name, NULL::text, NULL::date, NULL::text, NULL::text,
        '₱' || to_char(v_new / 100.0, peso), '₱' || to_char(v_new / 100.0, peso), NULL::bigint, 'ALREADY ₱50'::text;
      CONTINUE;
    END IF;
    IF p_apply THEN
      UPDATE public.services SET commission_cents = v_new, updated_at = now() WHERE id = s.id;
      -- Written directly: private.audit() needs a branch or a signed-in user, and the SQL Editor has neither.
      INSERT INTO public.audit_events (organization_id, branch_id, actor_id, action, resource_type, resource_id, prior_value, next_value)
      SELECT sv.organization_id, NULL, NULL, 'BARBIE_DOSE_COMMISSION_0129', 'service', s.id::text,
        jsonb_build_object('commission_cents', s.commission_cents), jsonb_build_object('commission_cents', v_new)
      FROM public.services sv WHERE sv.id = s.id;
    END IF;
    RETURN QUERY SELECT 1, 'PRICE LIST'::text, s.name || CASE WHEN s.active THEN '' ELSE ' (switched off)' END, NULL::text, NULL::date,
      NULL::text, NULL::text, coalesce('₱' || to_char(s.commission_cents / 100.0, peso), '5%'), '₱' || to_char(v_new / 100.0, peso),
      NULL::bigint, CASE WHEN p_apply THEN 'UPDATED' ELSE 'WOULD BE UPDATED' END;
  END LOOP;

  -- 2. Old entries of those items --------------------------------------------------------------------------------------
  FOR l IN
    SELECT sl.id, sl.log_no, sl.service_date, sl.branch_id, b.name AS branch_name, sv.name AS service_name,
           sl.performer_id, sl.assistant_id, coalesce(sl.lead_share_bp, 6000) AS share
    FROM public.service_logs sl
    JOIN public.services sv ON sv.id = sl.service_id
    JOIN public.branches b ON b.id = sl.branch_id
    WHERE sl.service_id = ANY (v_ids) AND sl.state <> 'REJECTED' AND coalesce(sl.visit_kind, 'PAID') = 'PAID'
      AND sl.commission_type <> 'NONCOMMI'
    ORDER BY sl.service_date, sl.log_no
  LOOP
    SELECT coalesce(jsonb_object_agg(c.employee_id::text, c.amount_cents), '{}'::jsonb) INTO v_now
    FROM public.commission_lines c WHERE c.service_log_id = l.id;
    SELECT commission_eligible INTO v_lead_ok FROM public.employees WHERE id = l.performer_id;
    v_exp := '{}'::jsonb;
    IF l.assistant_id IS NOT NULL AND l.assistant_id <> l.performer_id THEN
      v_type := 'LEAD';
      SELECT commission_eligible INTO v_asst_ok FROM public.employees WHERE id = l.assistant_id;
      v_lead_c := (v_new * l.share + 5000) / 10000;
      IF coalesce(v_lead_ok, false) THEN v_exp := v_exp || jsonb_build_object(l.performer_id::text, v_lead_c); END IF;
      IF coalesce(v_asst_ok, false) THEN v_exp := v_exp || jsonb_build_object(l.assistant_id::text, v_new - v_lead_c); END IF;
    ELSE
      v_type := 'SOLO';
      IF coalesce(v_lead_ok, false) THEN v_exp := jsonb_build_object(l.performer_id::text, v_new); END IF;
    END IF;
    -- Drop ₱0 shares so "no line" and "₱0 line" compare the same.
    SELECT coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb) INTO v_now FROM jsonb_each(v_now) x WHERE (x.value)::bigint <> 0;
    IF v_exp = v_now THEN CONTINUE; END IF;  -- already right

    v_locked := EXISTS (SELECT 1 FROM public.commission_paid cp JOIN public.commission_lines c ON c.id = cp.commission_line_id
                        WHERE c.service_log_id = l.id);
    v_result := CASE WHEN v_locked THEN 'NOT CHANGED: already on a final payslip'
                     WHEN p_apply THEN 'FIXED' ELSE 'WOULD BE FIXED' END;

    IF p_apply AND NOT v_locked THEN
      PERFORM set_config('hermosa.log_delete', 'on', true);
      DELETE FROM public.commission_lines WHERE service_log_id = l.id;
      PERFORM set_config('hermosa.log_delete', 'off', true);
      FOR e IN SELECT x.key AS emp, (x.value)::bigint AS amt FROM jsonb_each(v_exp) x LOOP
        INSERT INTO public.commission_lines (service_log_id, employee_id, role, amount_cents)
        VALUES (l.id, e.emp::uuid, CASE WHEN v_type = 'SOLO' THEN 'SOLO' WHEN e.emp::uuid = l.performer_id THEN 'LEAD' ELSE 'ASSIST' END, e.amt);
      END LOOP;
      PERFORM private.audit(l.branch_id, 'BARBIE_DOSE_COMMISSION_0129', 'service_log', l.id::text,
        jsonb_build_object('commission', v_now), jsonb_build_object('commission', v_exp));
    END IF;

    FOR e IN SELECT k AS emp FROM (SELECT jsonb_object_keys(v_now) AS k UNION SELECT jsonb_object_keys(v_exp)) z LOOP
      IF coalesce((v_now ->> e.emp)::bigint, 0) <> coalesce((v_exp ->> e.emp)::bigint, 0) THEN
        RETURN QUERY SELECT 2, 'OLD ENTRY'::text, l.service_name, l.log_no::text, l.service_date, l.branch_name,
          (SELECT full_name FROM public.employees WHERE id = e.emp::uuid),
          '₱' || to_char(coalesce((v_now ->> e.emp)::bigint, 0) / 100.0, peso),
          '₱' || to_char(coalesce((v_exp ->> e.emp)::bigint, 0) / 100.0, peso),
          CASE WHEN v_locked THEN 0 ELSE coalesce((v_exp ->> e.emp)::bigint, 0) - coalesce((v_now ->> e.emp)::bigint, 0) END,
          v_result;
      END IF;
    END LOOP;
  END LOOP;

  -- 3. Check only: 2nd / 3rd sessions logged under the package item itself ------------------------------------------
  RETURN QUERY
  SELECT 3, 'CHECK'::text, sv.name || ' session ' || sl.session_no, sl.log_no::text, sl.service_date, b.name,
         (SELECT full_name FROM public.employees WHERE id = sl.performer_id),
         '₱' || to_char(coalesce((SELECT sum(c.amount_cents) FROM public.commission_lines c WHERE c.service_log_id = sl.id), 0) / 100.0, peso),
         NULL::text, NULL::bigint, 'NOT CHANGED: logged as the package, not the 2nd / 3rd session item'::text
  FROM public.service_logs sl
  JOIN public.services sv ON sv.id = sl.service_id
  JOIN public.branches b ON b.id = sl.branch_id
  WHERE sv.name ~* '^\s*barbie\s*arms?\s*trio\s*$' AND sl.session_no IN (2, 3) AND sl.state <> 'REJECTED'
  ORDER BY sl.service_date, sl.log_no;
END $$;
REVOKE ALL ON FUNCTION private.barbie_dose_commission_0129(boolean) FROM PUBLIC, anon, authenticated;

COMMIT;

-- Run it. One line per change; old entries show each person's commission before and after, then a TOTAL per person.
-- To only look first, change true to false on the next line: nothing is saved then.
WITH r AS (SELECT * FROM private.barbie_dose_commission_0129(true))
SELECT part, service, sl_no, service_date AS date, branch, staff, before_txt AS before, after_txt AS after,
       (change_cents / 100.0)::numeric(12,2) AS commission_change, result
FROM (
  SELECT r.*, 0 AS sub FROM r
  UNION ALL
  SELECT 2, 'OLD ENTRY', NULL, 'TOTAL for ' || coalesce(staff, '(no one)'), NULL, NULL, staff, NULL, NULL, sum(change_cents), 'TOTAL', 1
  FROM r WHERE ord = 2 GROUP BY staff
) z
ORDER BY ord, staff NULLS FIRST, sub, date, sl_no, service;
