-- ============================================================================
-- Hermosa OS update-0111: the 7 old services that are not on the final price list (CHRIS, Dec 3 2026)
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
-- Needs update-0110 first (it uses private.commission_total_0110 and private.svc_key_0110).
-- Paste this whole file into a New query, then Run. The result table lists every change.
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regprocedure('private.old_services_0111(boolean)') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.services s WHERE s.active AND private.svc_key_0110(s.name) IN ('hydrafacial 5+1','upper lip diode 5+1','novoform phase 1','novoform phase 3','test service','bb glow/hydra package')) THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
--
-- Want to look first without saving anything? Change old_services_0111(true) at the very bottom to (false) and Run:
-- every line then says WOULD BE ... Change it back to (true) and Run to save. Running it twice is harmless.
--
-- What it does (CHRIS chose "Apply all 6 points", Dec 3):
--   1. Moves the past entries of 4 old services to the final-table package they belong to, then switches the old one off:
--        Hydrafacial 5+1      -> Glass Skin Hydrafacial 5+1   (same ₱62.50 commission)
--        Upper Lip Diode 5+1  -> Diode Upper Lip (Male) 5+1   (₱20.81 -> ₱20.79)
--        Novoform Phase 1     -> NovoForm Phase 1 (4+1)       (₱275 -> ₱220 a session)
--        Novoform Phase 3     -> NovoForm Phase 3 (4+1)       (₱425 -> ₱340 a session)
--      Each moved entry's commission is re-worked with the package's set commission (60/40 with an assistant,
--      staff on commission only). Entries already on a FINAL payslip are not touched at all (listed).
--      Entries whose commission was set some other way (a hand fix) move, but keep their commission (listed).
--   2. Switches off TEST Service and BB Glow/Hydra Package for new entries. Their past entries stay as they are.
--   3. Hiko DP (down payment) stays as it is.
-- ============================================================================

CREATE OR REPLACE FUNCTION private.old_services_0111(p_apply boolean)
RETURNS TABLE (ord integer, part text, service text, sl_no text, service_date date, branch text, staff text,
               before_txt text, after_txt text, change_cents bigint, result text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_org uuid; m record; f record; t record; l record; e record;
  v_lead_ok boolean; v_asst_ok boolean; v_type text; v_now jsonb; v_was jsonb; v_exp jsonb;
  v_tot_old bigint; v_tot_new bigint; v_locked boolean; v_result text; v_move boolean; v_recalc boolean;
  v_moves jsonb := '[]'::jsonb;
BEGIN
  IF to_regprocedure('private.commission_total_0110(bigint,bigint,bigint,boolean)') IS NULL THEN
    RAISE EXCEPTION 'Run update-0110 first';
  END IF;
  SELECT og.id INTO v_org FROM public.organizations og
  WHERE EXISTS (SELECT 1 FROM public.services sv WHERE sv.organization_id = og.id) ORDER BY og.created_at LIMIT 1;

  FOR m IN SELECT * FROM (VALUES
      (1, 'hydrafacial 5+1', 'glass skin hydrafacial 5+1'),
      (2, 'upper lip diode 5+1', 'diode upper lip (male) 5+1'),
      (3, 'novoform phase 1', 'novoform phase 1 (4+1)'),
      (4, 'novoform phase 3', 'novoform phase 3 (4+1)'),
      (5, 'test service', NULL),
      (6, 'bb glow/hydra package', NULL)) x(n, old_k, new_k) ORDER BY n
  LOOP
    FOR f IN SELECT sv.* FROM public.services sv
             WHERE sv.organization_id = v_org AND private.svc_key_0110(sv.name) = m.old_k ORDER BY sv.created_at LOOP
      t := NULL;
      IF m.new_k IS NOT NULL THEN
        SELECT sv.* INTO t FROM public.services sv
        WHERE sv.organization_id = v_org AND sv.active AND private.svc_key_0110(sv.name) = m.new_k ORDER BY sv.created_at LIMIT 1;
        IF t.id IS NULL THEN
          RETURN QUERY SELECT 1, 'MOVE'::text, f.name, NULL::text, NULL::date, NULL::text, NULL::text, ''::text,
            m.new_k, NULL::bigint, 'NOT DONE: the final-table package is missing (run update-0110 first)'::text;
          CONTINUE;
        END IF;

        FOR l IN
          SELECT sl.id, sl.log_no, sl.service_date, sl.branch_id, b.name AS branch_name, sl.state, coalesce(sl.visit_kind, 'PAID') AS kind,
                 sl.amount_paid_cents AS amount, sl.commission_type, sl.performer_id, sl.assistant_id, coalesce(sl.lead_share_bp, 6000) AS share
          FROM public.service_logs sl JOIN public.branches b ON b.id = sl.branch_id
          WHERE sl.service_id = f.id ORDER BY sl.service_date, sl.log_no
        LOOP
          v_locked := EXISTS (SELECT 1 FROM public.commission_paid cp JOIN public.commission_lines c ON c.id = cp.commission_line_id
                              WHERE c.service_log_id = l.id);
          SELECT coalesce(jsonb_object_agg(c.employee_id::text, c.amount_cents) FILTER (WHERE c.amount_cents <> 0), '{}'::jsonb)
            INTO v_now FROM public.commission_lines c WHERE c.service_log_id = l.id;
          v_was := '{}'::jsonb; v_exp := '{}'::jsonb; v_recalc := false;
          IF l.state <> 'REJECTED' AND l.kind = 'PAID' AND l.commission_type <> 'NONCOMMI' THEN
            SELECT commission_eligible INTO v_lead_ok FROM public.employees WHERE id = l.performer_id;
            v_asst_ok := false;
            IF l.assistant_id IS NOT NULL AND l.assistant_id <> l.performer_id THEN
              SELECT commission_eligible INTO v_asst_ok FROM public.employees WHERE id = l.assistant_id;
            END IF;
            v_tot_old := private.commission_total_0110(l.amount, f.commission_cents, f.price_cents, coalesce(cardinality(f.session_prices), 0) > 0);
            v_tot_new := private.commission_total_0110(l.amount, t.commission_cents, t.price_cents, coalesce(cardinality(t.session_prices), 0) > 0);
            IF l.assistant_id IS NOT NULL AND l.assistant_id <> l.performer_id THEN
              v_type := 'LEAD';
              IF coalesce(v_lead_ok, false) THEN
                v_was := v_was || jsonb_build_object(l.performer_id::text, (v_tot_old * l.share + 5000) / 10000);
                v_exp := v_exp || jsonb_build_object(l.performer_id::text, (v_tot_new * l.share + 5000) / 10000);
              END IF;
              IF coalesce(v_asst_ok, false) THEN
                v_was := v_was || jsonb_build_object(l.assistant_id::text, v_tot_old - (v_tot_old * l.share + 5000) / 10000);
                v_exp := v_exp || jsonb_build_object(l.assistant_id::text, v_tot_new - (v_tot_new * l.share + 5000) / 10000);
              END IF;
            ELSE
              v_type := 'SOLO';
              IF coalesce(v_lead_ok, false) THEN
                v_was := jsonb_build_object(l.performer_id::text, v_tot_old);
                v_exp := jsonb_build_object(l.performer_id::text, v_tot_new);
              END IF;
            END IF;
            SELECT coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb) INTO v_was FROM jsonb_each(v_was) x WHERE (x.value)::bigint <> 0;
            SELECT coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb) INTO v_exp FROM jsonb_each(v_exp) x WHERE (x.value)::bigint <> 0;
            v_recalc := v_now = v_was AND v_exp <> v_now;
          END IF;
          v_move := NOT v_locked;
          v_result := CASE WHEN v_locked THEN 'NOT MOVED: already on a final payslip'
                           WHEN l.state = 'REJECTED' OR l.kind <> 'PAID' OR l.commission_type = 'NONCOMMI' OR v_exp = v_now
                             THEN CASE WHEN p_apply THEN 'MOVED' ELSE 'WOULD BE MOVED' END
                           WHEN NOT v_recalc THEN CASE WHEN p_apply THEN 'MOVED, commission kept: it was set another way, check by hand' ELSE 'WOULD BE MOVED, commission kept: set another way' END
                           WHEN p_apply THEN 'MOVED, commission re-worked' ELSE 'WOULD BE MOVED, commission re-worked' END;

          IF p_apply AND v_move THEN
            v_moves := v_moves || jsonb_build_object('id', l.id, 'to', t.id);
            IF v_recalc THEN
              PERFORM set_config('hermosa.log_delete', 'on', true);
              DELETE FROM public.commission_lines WHERE service_log_id = l.id;
              PERFORM set_config('hermosa.log_delete', 'off', true);
              FOR e IN SELECT x.key AS emp, (x.value)::bigint AS amt FROM jsonb_each(v_exp) x LOOP
                INSERT INTO public.commission_lines (service_log_id, employee_id, role, amount_cents)
                VALUES (l.id, e.emp::uuid, CASE WHEN v_type = 'SOLO' THEN 'SOLO' WHEN e.emp::uuid = l.performer_id THEN 'LEAD' ELSE 'ASSIST' END, e.amt);
              END LOOP;
            END IF;
            PERFORM private.audit(l.branch_id, 'SERVICE_MOVED_0111', 'service_log', l.id::text,
              jsonb_build_object('service', f.name, 'commission', v_now),
              jsonb_build_object('service', t.name, 'commission', CASE WHEN v_recalc THEN v_exp ELSE v_now END));
          END IF;

          IF v_recalc AND NOT v_locked THEN
            FOR e IN SELECT k AS emp FROM (SELECT jsonb_object_keys(v_now) AS k UNION SELECT jsonb_object_keys(v_exp)) z LOOP
              IF coalesce((v_now ->> e.emp)::bigint, 0) <> coalesce((v_exp ->> e.emp)::bigint, 0) THEN
                RETURN QUERY SELECT 1, 'MOVE'::text, f.name || ' -> ' || t.name, l.log_no::text, l.service_date, l.branch_name,
                  (SELECT full_name FROM public.employees WHERE id = e.emp::uuid),
                  '₱' || to_char(coalesce((v_now ->> e.emp)::bigint, 0) / 100.0, 'FM999,999,990.00'),
                  '₱' || to_char(coalesce((v_exp ->> e.emp)::bigint, 0) / 100.0, 'FM999,999,990.00'),
                  coalesce((v_exp ->> e.emp)::bigint, 0) - coalesce((v_now ->> e.emp)::bigint, 0), v_result;
              END IF;
            END LOOP;
          ELSE
            RETURN QUERY SELECT 1, 'MOVE'::text, f.name || ' -> ' || t.name, l.log_no::text, l.service_date, l.branch_name,
              (SELECT full_name FROM public.employees WHERE id = l.performer_id), NULL::text, NULL::text, 0::bigint, v_result;
          END IF;
        END LOOP;
      END IF;

      IF f.active THEN
        IF p_apply THEN
          UPDATE public.services SET active = false, updated_at = now() WHERE id = f.id;
          PERFORM private.audit(NULL, 'SERVICE_OFF_0111', 'service', f.id::text, jsonb_build_object('active', true), jsonb_build_object('active', false));
        END IF;
        RETURN QUERY SELECT 2, 'SWITCHED OFF'::text, f.name, NULL::text, NULL::date, NULL::text, NULL::text,
          'on'::text, CASE WHEN m.new_k IS NULL THEN 'off (past entries stay)' ELSE 'off' END, NULL::bigint, CASE WHEN p_apply THEN 'SWITCHED OFF' ELSE 'WOULD BE SWITCHED OFF' END;
      END IF;
    END LOOP;
  END LOOP;

  -- Move the entries. The entry guard never lets an entry's service change, so this one step runs unguarded
  -- (as in update-0098), after the loops above have closed.
  IF p_apply AND jsonb_array_length(v_moves) > 0 THEN
    ALTER TABLE public.service_logs DISABLE TRIGGER service_logs_guard;
    UPDATE public.service_logs sl SET service_id = (x ->> 'to')::uuid
    FROM jsonb_array_elements(v_moves) x WHERE sl.id = (x ->> 'id')::uuid;
    ALTER TABLE public.service_logs ENABLE TRIGGER service_logs_guard;
  END IF;
END $$;
REVOKE ALL ON FUNCTION private.old_services_0111(boolean) FROM PUBLIC, anon, authenticated;

-- Run it. One line per moved entry (each person's commission before and after), then a TOTAL per person.
-- To only look first, change true to false on the next line: nothing is saved then.
WITH r AS (SELECT * FROM private.old_services_0111(true))
SELECT part, service, sl_no, service_date AS date, branch, staff, before_txt AS before, after_txt AS after,
       to_char(change_cents / 100.0, 'FM999,990.00') AS commission_change, result
FROM (
  SELECT r.*, 0 AS sub FROM r
  UNION ALL
  SELECT 3, 'TOTAL', 'TOTAL for ' || coalesce(staff, '(no one)'), NULL, NULL, NULL, staff, NULL, NULL, sum(change_cents), 'TOTAL', 1
  FROM r WHERE ord = 1 AND change_cents <> 0 GROUP BY staff
) z
ORDER BY ord, sub, service, date, sl_no, staff;

