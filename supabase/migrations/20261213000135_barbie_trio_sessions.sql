-- ============================================================================
-- Hermosa OS update-0135 (v1.20.1): Barbie Arms Trio 2nd and 3rd sessions pay ₱50 (CHRIS, Dec 13 2026)
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
-- Why: update-0129 set ₱50 only on the separate "Barbie Arms Trio 2nd dose / 3rd dose" items. Staff usually log
-- "Barbie Arms Trio" itself with Session No. 2 or 3 and the amount paid (e.g. ₱2,000). That paid less than the Trio's
-- price, so the app fell back to 5% (₱100). From v1.20.1 the app saves those as the 2nd / 3rd dose items (₱50).
-- This file re-works the entries already logged that way to ₱50 (Done by alone ₱50; with an assistant ₱30 / ₱20;
-- only staff on commission get a share). Retroactive like update-0129. Final payslips and rejected entries are never
-- touched. Each fix goes to the audit log; undo = update-0135-undo.sql (Library).
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regprocedure('private.barbie_trio_session_0135(boolean)') IS NULL THEN 'NOT RUN YET: run update-0135' ELSE 'ALREADY RUN' END AS result;
--
-- Want to look first without saving anything? Change barbie_trio_session_0135(true) at the very bottom to (false).
-- ============================================================================

BEGIN;
CREATE OR REPLACE FUNCTION private.barbie_trio_session_0135(p_apply boolean)
RETURNS TABLE (ord integer, part text, service text, sl_no text, service_date date, branch text, staff text,
               before_txt text, after_txt text, change_cents bigint, result text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_new constant bigint := 5000;  -- ₱50
  l record; e record;
  v_lead_ok boolean; v_asst_ok boolean; v_type text; v_lead_c bigint; v_now jsonb; v_exp jsonb; v_locked boolean; v_result text;
  peso constant text := 'FM999,999,990.00';
BEGIN
  -- The 2nd / 3rd dose items the app now saves those sessions as: must be switched on and pay ₱50.
  FOR e IN SELECT sv.id, sv.name, sv.active, sv.commission_cents FROM public.services sv
           WHERE sv.name ~* 'barbie\s*arms?' AND sv.name ~* '(2nd|3rd|second|third)' AND sv.name !~* 'all\s*doses' ORDER BY sv.name LOOP
    IF p_apply AND NOT e.active THEN UPDATE public.services SET active = true, updated_at = now() WHERE id = e.id; END IF;
    RETURN QUERY SELECT 1, 'PRICE LIST'::text, e.name, NULL::text, NULL::date, NULL::text, NULL::text,
      CASE WHEN e.active THEN 'on' ELSE 'off' END || ', ' || coalesce('₱' || to_char(e.commission_cents / 100.0, peso), '5%'),
      'on, ' || coalesce('₱' || to_char(e.commission_cents / 100.0, peso), '5%'), NULL::bigint,
      CASE WHEN e.active THEN 'OK' WHEN p_apply THEN 'SWITCHED ON' ELSE 'WOULD BE SWITCHED ON' END;
  END LOOP;
  -- Entries logged as "Barbie Arms Trio" itself with Session No. 2 or 3 --------------------------------------------------------------------------------------
  FOR l IN
    SELECT sl.id, sl.log_no, sl.service_date, sl.branch_id, b.name AS branch_name, sv.name AS service_name, sl.session_no,
           sl.performer_id, sl.assistant_id, coalesce(sl.lead_share_bp, 6000) AS share
    FROM public.service_logs sl
    JOIN public.services sv ON sv.id = sl.service_id
    JOIN public.branches b ON b.id = sl.branch_id
    WHERE sv.name ~* '^\s*barbie\s*arms?\s*trio\s*$' AND sl.session_no IN (2, 3) AND sl.state <> 'REJECTED' AND coalesce(sl.visit_kind, 'PAID') = 'PAID'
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
      PERFORM private.audit(l.branch_id, 'BARBIE_TRIO_SESSION_0135', 'service_log', l.id::text,
        jsonb_build_object('commission', v_now), jsonb_build_object('commission', v_exp));
    END IF;

    FOR e IN SELECT k AS emp FROM (SELECT jsonb_object_keys(v_now) AS k UNION SELECT jsonb_object_keys(v_exp)) z LOOP
      IF coalesce((v_now ->> e.emp)::bigint, 0) <> coalesce((v_exp ->> e.emp)::bigint, 0) THEN
        RETURN QUERY SELECT 2, 'OLD ENTRY'::text, l.service_name || ' session ' || l.session_no, l.log_no::text, l.service_date, l.branch_name,
          (SELECT full_name FROM public.employees WHERE id = e.emp::uuid),
          '₱' || to_char(coalesce((v_now ->> e.emp)::bigint, 0) / 100.0, peso),
          '₱' || to_char(coalesce((v_exp ->> e.emp)::bigint, 0) / 100.0, peso),
          CASE WHEN v_locked THEN 0 ELSE coalesce((v_exp ->> e.emp)::bigint, 0) - coalesce((v_now ->> e.emp)::bigint, 0) END,
          v_result;
      END IF;
    END LOOP;
  END LOOP;

END $$;
REVOKE ALL ON FUNCTION private.barbie_trio_session_0135(boolean) FROM PUBLIC, anon, authenticated;
COMMIT;

-- Run it. One line per change: each person's commission before and after, then a TOTAL per person.
WITH r AS (SELECT * FROM private.barbie_trio_session_0135(true))
SELECT part, service, sl_no, service_date AS date, branch, staff, before_txt AS before, after_txt AS after,
       (change_cents / 100.0)::numeric(12,2) AS commission_change, result
FROM (
  SELECT r.*, 0 AS sub FROM r
  UNION ALL
  SELECT 2, 'OLD ENTRY', NULL, 'TOTAL for ' || coalesce(staff, '(no one)'), NULL, NULL, staff, NULL, NULL, sum(change_cents), 'TOTAL', 1
  FROM r WHERE ord = 2 GROUP BY staff
) z
ORDER BY ord, staff NULLS FIRST, sub, date, sl_no, service;
