-- update-0123 (CHRIS Dec 7): ONE standard "Downpayment" item on Add a service. Picking it opens a second list,
-- "Down payment for", with every current service (e.g. Downpayment > Hiko Deluxe). "Downpayment: Hiko" and any other
-- "Downpayment: ..." item are switched off for new entries (past entries keep their name).
-- When the same client is logged in a later sale, their unused down payment shows on the form and is taken off the bill,
-- whatever service they end up having (clients sometimes switch on the day):
--   * the DP is declared as sales on the day it was paid (as before);
--   * the service day declares the final bill minus the DP (what was paid that day);
--   * the commission is on the FULL bill of the service done, not on the amount after the DP (no commission on the DP itself).
-- Old down payments: a DP whose client already has a later entry marked "Balance after DP" is matched to it and counts
-- as used. Every other DP still open is listed at the end, so you can check it.
-- Needs update-0119 first. Safe to run again.
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regclass('public.down_payments') IS NOT NULL AND to_regprocedure('public.apply_down_payments(uuid,uuid[])') IS NOT NULL THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
-- Undo: update-0123-undo.sql (switches "Downpayment: ..." items back on and "Downpayment" off; links stay on record).

BEGIN;

DO $g$
BEGIN
  IF to_regprocedure('private.is_dp_service(text)') IS NULL THEN
    RAISE EXCEPTION 'STOP: run update-0119 first. Nothing was changed.';
  END IF;
END $g$;

-- 1. Which service each down payment is for, and the later sale it was taken off.
CREATE TABLE IF NOT EXISTS public.down_payments (
  log_id uuid PRIMARY KEY REFERENCES public.service_logs(id) ON DELETE CASCADE,   -- the down payment entry
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  for_service_id uuid REFERENCES public.services(id),                              -- "Down payment for" (empty on old DPs)
  used_log_id uuid REFERENCES public.service_logs(id) ON DELETE SET NULL,          -- the sale it came off (rejected sale = open again)
  used_at timestamptz, used_by uuid,
  settled_note text,                                                               -- marked used by hand, or matched by this update
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS down_payments_used ON public.down_payments (used_log_id);
ALTER TABLE public.down_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.down_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.down_payments TO authenticated;
DROP POLICY IF EXISTS down_payments_read ON public.down_payments;
CREATE POLICY down_payments_read ON public.down_payments FOR SELECT TO authenticated
  USING (organization_id = (SELECT private.current_org_id())
    AND EXISTS (SELECT 1 FROM public.service_logs l WHERE l.id = log_id OR l.id = used_log_id));

-- Same client? Lower case, accents and everything but letters and digits removed. Same as dpKey() in the app
-- (src/lib/downPayments.ts), so "Ma. Cruz" = "ma cruz" = "MaCruz".
CREATE OR REPLACE FUNCTION private.dp_name_key(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT regexp_replace(translate(lower(coalesce(p, '')), 'áàâäãåéèêëíìîïóòôöõúùûüñçý', 'aaaaaaeeeeiiiiooooouuuuncy'), '[^a-z0-9]', '', 'g')
$$;
REVOKE ALL ON FUNCTION private.dp_name_key(text) FROM PUBLIC, anon;

-- Is this entry a down payment that is still unused? (Not rejected, paid, not taken off a live sale, not marked used.)
CREATE OR REPLACE FUNCTION private.dp_is_open(p_log uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.service_logs l JOIN public.services s ON s.id = l.service_id
    LEFT JOIN public.down_payments d ON d.log_id = l.id
    WHERE l.id = p_log AND private.is_dp_service(s.name) AND NOT coalesce(s.is_meds, false)
      AND l.state <> 'REJECTED' AND coalesce(l.visit_kind, 'PAID') = 'PAID' AND l.amount_paid_cents > 0
      AND coalesce(btrim(l.client_name), '') <> ''
      AND (d.log_id IS NULL OR (d.settled_note IS NULL AND (d.used_log_id IS NULL
           OR EXISTS (SELECT 1 FROM public.service_logs u WHERE u.id = d.used_log_id AND u.state = 'REJECTED')))))
$$;
REVOKE ALL ON FUNCTION private.dp_is_open(uuid) FROM PUBLIC, anon, authenticated;

-- 2. Save which service a down payment is for (right after the DP entry is saved, or later by the owners / GM).
CREATE OR REPLACE FUNCTION public.record_down_payment(p_log uuid, p_for_service uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := private.current_user_id(); l public.service_logs; v_dp text; v_for text;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  SELECT * INTO l FROM public.service_logs WHERE id = p_log AND organization_id = private.current_org_id();
  IF NOT FOUND OR l.state = 'REJECTED' THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF NOT (private.is_management(v_user) OR (l.created_by = v_user AND l.state = 'PENDING')) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_ALLOWED');
  END IF;
  SELECT name INTO v_dp FROM public.services WHERE id = l.service_id;
  IF NOT private.is_dp_service(v_dp) THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_A_DOWN_PAYMENT'); END IF;
  SELECT name INTO v_for FROM public.services WHERE id = p_for_service AND organization_id = l.organization_id AND active AND NOT coalesce(is_meds, false);
  IF v_for IS NULL OR private.is_dp_service(v_for) THEN RETURN jsonb_build_object('ok', false, 'error', 'UNKNOWN_SERVICE'); END IF;
  INSERT INTO public.down_payments (log_id, organization_id, for_service_id) VALUES (l.id, l.organization_id, p_for_service)
  ON CONFLICT (log_id) DO UPDATE SET for_service_id = EXCLUDED.for_service_id;
  PERFORM private.audit(l.branch_id, 'DP_FOR_SERVICE', 'service_log', l.id::text, NULL, jsonb_build_object('for', v_for));
  RETURN jsonb_build_object('ok', true, 'id', l.id, 'for', v_for);
END $$;
REVOKE ALL ON FUNCTION public.record_down_payment(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_down_payment(uuid, uuid) TO authenticated;

-- 3. Every unused down payment (last 12 months), for the Add a service form: it shows the client's DP as soon as their
-- name is typed. Anyone who logs services may see them (a DP paid at one branch can be used at another).
CREATE OR REPLACE FUNCTION public.open_down_payments() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := private.current_user_id();
BEGIN
  IF v_user IS NULL THEN RETURN '[]'::jsonb; END IF;
  IF NOT (private.can_log_somewhere() OR private.is_management(v_user)) THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', l.id, 'client', btrim(l.client_name), 'cents', l.amount_paid_cents, 'date', l.service_date,
             'branch_id', l.branch_id, 'log_no', l.log_no, 'state', l.state, 'for_id', d.for_service_id, 'for_name', fs.name)
             ORDER BY l.service_date, l.created_at)
    FROM public.service_logs l
    LEFT JOIN public.down_payments d ON d.log_id = l.id
    LEFT JOIN public.services fs ON fs.id = d.for_service_id
    WHERE l.organization_id = private.current_org_id()
      AND l.service_date >= ((now() AT TIME ZONE 'Asia/Manila')::date - 365)
      AND private.dp_is_open(l.id)), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.open_down_payments() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_down_payments() TO authenticated;

-- 4. Take the client's down payment(s) off a sale just logged. The sale's amount is already what was paid that day
-- (bill minus DP); this links the DP(s) and puts the commission on the full bill (paid today + DP), with the usual rules:
-- a set commission when the bill is at least the list price, otherwise 5% of the bill; no commission for "No commission"
-- staff. Who: whoever logged it while it waits for sign-off, or the owners / GM.
CREATE OR REPLACE FUNCTION public.apply_down_payments(p_log uuid, p_dps uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid := private.current_user_id(); l public.service_logs; d public.service_logs; v_name text;
  v_sum bigint := 0; v_bill bigint; v_fixed bigint; v_price bigint; v_total bigint; v_rate integer; v_dp uuid; v_n integer := 0;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF p_dps IS NULL OR cardinality(p_dps) = 0 OR cardinality(p_dps) > 5 THEN RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST'); END IF;
  SELECT * INTO l FROM public.service_logs WHERE id = p_log AND organization_id = private.current_org_id() FOR UPDATE;
  IF NOT FOUND OR l.state = 'REJECTED' THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF NOT (private.is_management(v_user) OR (l.created_by = v_user AND l.state = 'PENDING')) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_ALLOWED');
  END IF;
  SELECT name, commission_cents, price_cents INTO v_name, v_fixed, v_price FROM public.services WHERE id = l.service_id;
  IF coalesce(l.visit_kind, 'PAID') <> 'PAID' OR private.is_dp_service(v_name) THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_A_SALE'); END IF;
  IF EXISTS (SELECT 1 FROM public.down_payments x JOIN public.service_logs u ON u.id = x.used_log_id
             WHERE x.used_log_id = l.id AND u.state <> 'REJECTED') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'DP_ALREADY_APPLIED');
  END IF;
  IF EXISTS (SELECT 1 FROM public.commission_paid cp JOIN public.commission_lines c ON c.id = cp.commission_line_id WHERE c.service_log_id = l.id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_PAID');
  END IF;
  FOREACH v_dp IN ARRAY (SELECT array_agg(DISTINCT x) FROM unnest(p_dps) x) LOOP
    SELECT * INTO d FROM public.service_logs WHERE id = v_dp AND organization_id = l.organization_id FOR UPDATE;
    IF NOT FOUND OR d.id = l.id OR NOT private.dp_is_open(d.id) OR d.service_date > l.service_date
       OR private.dp_name_key(d.client_name) <> private.dp_name_key(l.client_name) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'DP_NOT_USABLE', 'dp', v_dp);
    END IF;
    v_sum := v_sum + d.amount_paid_cents; v_n := v_n + 1;
    INSERT INTO public.down_payments (log_id, organization_id, used_log_id, used_at, used_by)
    VALUES (d.id, d.organization_id, l.id, now(), v_user)
    ON CONFLICT (log_id) DO UPDATE SET used_log_id = l.id, used_at = now(), used_by = v_user;
  END LOOP;

  v_bill := l.amount_paid_cents + v_sum;
  IF v_fixed IS NOT NULL AND v_price IS NOT NULL AND v_bill < v_price THEN v_fixed := NULL; END IF; -- discounted: 5% of the bill
  v_total := CASE WHEN l.commission_type = 'NONCOMMI' THEN 0 WHEN v_fixed IS NOT NULL THEN v_fixed ELSE (v_bill * 500 + 5000) / 10000 END;
  v_rate := CASE WHEN l.commission_type = 'NONCOMMI' OR l.amount_paid_cents <= 0 THEN 0
                 ELSE least(10000, ((v_total * 10000 + l.amount_paid_cents / 2) / l.amount_paid_cents)::integer) END;
  -- The same narrow permission the DP balance mark uses (update-0085): only the rate and the commission amounts change.
  PERFORM set_config('hermosa.after_dp', 'on', true);
  UPDATE public.service_logs SET rate_bp = v_rate WHERE id = l.id;
  UPDATE public.commission_lines c SET amount_cents = CASE c.role
      WHEN 'SOLO' THEN v_total
      WHEN 'LEAD' THEN (v_total * l.lead_share_bp + 5000) / 10000
      ELSE v_total - (v_total * l.lead_share_bp + 5000) / 10000 END
  WHERE c.service_log_id = l.id;
  PERFORM set_config('hermosa.after_dp', 'off', true);
  PERFORM private.audit(l.branch_id, 'DP_APPLIED', 'service_log', l.id::text, NULL,
    jsonb_build_object('down_payments', p_dps, 'dp_cents', v_sum, 'bill_cents', v_bill, 'commission_cents', v_total));
  RETURN jsonb_build_object('ok', true, 'id', l.id, 'count', v_n, 'dp_cents', v_sum, 'bill_cents', v_bill, 'commission_cents', v_total);
END $$;
REVOKE ALL ON FUNCTION public.apply_down_payments(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_down_payments(uuid, uuid[]) TO authenticated;

-- 5. Owners and the GM: mark an old down payment as already used (e.g. its balance was settled on paper), so it stops
-- showing on the form.
CREATE OR REPLACE FUNCTION public.settle_down_payment(p_log uuid, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := private.current_user_id(); l public.service_logs; v_note text := nullif(left(btrim(coalesce(p_note, '')), 200), '');
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF NOT private.is_management(v_user) THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_ALLOWED'); END IF;
  SELECT * INTO l FROM public.service_logs WHERE id = p_log AND organization_id = private.current_org_id();
  IF NOT FOUND OR NOT private.dp_is_open(l.id) THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF v_note IS NULL OR length(v_note) < 3 THEN RETURN jsonb_build_object('ok', false, 'error', 'REASON_REQUIRED'); END IF;
  INSERT INTO public.down_payments (log_id, organization_id, used_at, used_by, settled_note)
  VALUES (l.id, l.organization_id, now(), v_user, v_note)
  ON CONFLICT (log_id) DO UPDATE SET used_at = now(), used_by = v_user, settled_note = v_note;
  PERFORM private.audit(l.branch_id, 'DP_SETTLED', 'service_log', l.id::text, NULL, jsonb_build_object('note', v_note));
  RETURN jsonb_build_object('ok', true, 'id', l.id);
END $$;
REVOKE ALL ON FUNCTION public.settle_down_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.settle_down_payment(uuid, text) TO authenticated;

-- 6. For the Service log page: the down payment facts of the entries on screen (what a DP was for and where it went;
-- which DPs came off a sale).
CREATE OR REPLACE FUNCTION public.down_payment_links(p_logs uuid[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF private.current_user_id() IS NULL OR p_logs IS NULL THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('dp_id', d.log_id, 'for_name', fs.name,
             'used_id', CASE WHEN u.state <> 'REJECTED' THEN u.id END, 'used_no', CASE WHEN u.state <> 'REJECTED' THEN u.log_no END,
             'used_date', CASE WHEN u.state <> 'REJECTED' THEN u.service_date END, 'settled', d.settled_note,
             'dp_cents', l.amount_paid_cents, 'dp_date', l.service_date, 'dp_no', l.log_no, 'dp_branch', l.branch_id))
    FROM public.down_payments d
    JOIN public.service_logs l ON l.id = d.log_id
    LEFT JOIN public.service_logs u ON u.id = d.used_log_id
    LEFT JOIN public.services fs ON fs.id = d.for_service_id
    WHERE d.organization_id = private.current_org_id() AND (d.log_id = ANY (p_logs) OR d.used_log_id = ANY (p_logs))), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.down_payment_links(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.down_payment_links(uuid[]) TO authenticated;

-- 7. One "Downpayment" item; the "Downpayment: ..." items are switched off for new entries. Old DPs already settled by
-- a "Balance after DP" entry are matched to it. What it switched, for the undo file.
CREATE TABLE IF NOT EXISTS private.down_payments_0123_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_id uuid NOT NULL, change text NOT NULL CHECK (change IN ('ADDED', 'SWITCHED ON', 'SWITCHED OFF')),
  name text, at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.down_payments_0123_log FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.down_payments_0123()
RETURNS TABLE (step integer, item text, result text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_org uuid; v_owner uuid; v_dp uuid; v_on boolean; f record; m record;
BEGIN
  SELECT og.id, (SELECT g.user_id FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id
                 WHERE u.organization_id = og.id AND g.role_code = 'OWNER' AND g.revoked_at IS NULL ORDER BY g.created_at LIMIT 1)
    INTO v_org, v_owner
  FROM public.organizations og
  WHERE EXISTS (SELECT 1 FROM public.services sv WHERE sv.organization_id = og.id)
  ORDER BY og.created_at LIMIT 1;
  IF v_org IS NULL OR v_owner IS NULL THEN RETURN; END IF; -- empty database (test app set-up): nothing to do

  -- a. The standard "Downpayment" item, switched on.
  SELECT id, active INTO v_dp, v_on FROM public.services WHERE organization_id = v_org AND lower(btrim(name)) = 'downpayment';
  IF v_dp IS NULL THEN
    INSERT INTO public.services (organization_id, name, price_cents, commission_cents, created_by, updated_at)
    VALUES (v_org, 'Downpayment', NULL, NULL, v_owner, now()) RETURNING id INTO v_dp;
    INSERT INTO private.down_payments_0123_log (service_id, change, name) VALUES (v_dp, 'ADDED', 'Downpayment');
    RETURN QUERY SELECT 1, 'Downpayment'::text, 'ADDED'::text;
  ELSIF NOT v_on THEN
    UPDATE public.services SET active = true, updated_at = now() WHERE id = v_dp;
    INSERT INTO private.down_payments_0123_log (service_id, change, name) VALUES (v_dp, 'SWITCHED ON', 'Downpayment');
    RETURN QUERY SELECT 1, 'Downpayment'::text, 'SWITCHED ON'::text;
  ELSE
    RETURN QUERY SELECT 1, 'Downpayment'::text, 'ALREADY THERE'::text;
  END IF;

  -- b. Every other down payment item off for new entries (past entries keep it).
  FOR f IN SELECT sv.id, sv.name FROM public.services sv
           WHERE sv.organization_id = v_org AND sv.active AND sv.id <> v_dp AND private.is_dp_service(sv.name) AND NOT coalesce(sv.is_meds, false)
           ORDER BY sv.name LOOP
    UPDATE public.services SET active = false, updated_at = now() WHERE id = f.id;
    INSERT INTO private.down_payments_0123_log (service_id, change, name) VALUES (f.id, 'SWITCHED OFF', f.name);
    RETURN QUERY SELECT 2, f.name, 'SWITCHED OFF (past entries keep this name)'::text;
  END LOOP;

  -- c. Old DPs already settled: the client's later entry marked "Balance after DP" (the earliest one not yet matched).
  FOR f IN SELECT l.id, l.client_name, l.service_date, l.organization_id FROM public.service_logs l JOIN public.services s ON s.id = l.service_id
           WHERE l.organization_id = v_org AND private.is_dp_service(s.name) AND private.dp_is_open(l.id)
           ORDER BY l.service_date, l.created_at LOOP
    SELECT b.id, b.log_no, b.service_date INTO m FROM public.service_logs b
    WHERE b.organization_id = v_org AND b.after_dp AND b.state <> 'REJECTED' AND b.service_date >= f.service_date
      AND private.dp_name_key(b.client_name) = private.dp_name_key(f.client_name)
      AND NOT EXISTS (SELECT 1 FROM public.down_payments x WHERE x.used_log_id = b.id)
    ORDER BY b.service_date, b.created_at LIMIT 1;
    IF m.id IS NOT NULL THEN
      INSERT INTO public.down_payments (log_id, organization_id, used_log_id, used_at, settled_note)
      VALUES (f.id, f.organization_id, m.id, now(), 'Matched by update-0123: balance marked after DP')
      ON CONFLICT (log_id) DO UPDATE SET used_log_id = EXCLUDED.used_log_id, used_at = EXCLUDED.used_at, settled_note = EXCLUDED.settled_note;
      RETURN QUERY SELECT 3, (f.client_name || ' (' || to_char(f.service_date, 'Mon DD') || ')')::text,
        ('USED: matched to ' || coalesce(m.log_no, 'the balance entry') || ' (' || to_char(m.service_date, 'Mon DD') || ')')::text;
    END IF;
  END LOOP;

  -- d. Down payments still open: they will show on the form when the client is logged again.
  RETURN QUERY SELECT 4, (l.client_name || ' (' || to_char(l.service_date, 'Mon DD') || ', ' || coalesce(l.log_no, '') || ')')::text,
    ('STILL OPEN: ₱' || to_char(l.amount_paid_cents / 100.0, 'FM999,990.00') || ' will come off their next bill')::text
  FROM public.service_logs l
  WHERE l.organization_id = v_org AND private.dp_is_open(l.id)
  ORDER BY l.service_date, l.created_at;
END $$;
REVOKE ALL ON FUNCTION private.down_payments_0123() FROM PUBLIC, anon, authenticated;

COMMIT;

-- Run it. One line per change, then every down payment still open.
WITH r AS (SELECT * FROM private.down_payments_0123())
SELECT x.result, x.item FROM (
  SELECT 0 AS step, 0::bigint AS n, 'update-0123 is installed'::text AS result, NULL::text AS item
  UNION ALL
  SELECT r.step, row_number() OVER (), r.result, r.item FROM r
) x ORDER BY x.step, x.n;
