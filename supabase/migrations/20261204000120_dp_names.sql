-- update-0120 (CHRIS Dec 4): down payment services are named "Downpayment: <Service>", so they are easy to find in
-- the Add a service list. "Hiko DP" becomes "Downpayment: Hiko". Any other down payment service is renamed the same
-- way ("Ultra VLift DP" -> "Downpayment: Ultra VLift"). If there is no Hiko down payment service at all, or it is
-- switched off, "Downpayment: Hiko" is added / switched on. Past entries keep their service, shown with the new name.
-- The no-commission rule of update-0119 still applies: it recognises the word "Downpayment".
-- Needs update-0119 first. Safe to run again (a second run changes nothing).
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regprocedure('private.dp_names_0120(boolean)') IS NOT NULL AND EXISTS (SELECT 1 FROM public.services WHERE lower(btrim(name)) = 'downpayment: hiko' AND active) THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
--
-- Want to look first without saving anything? Change dp_names_0120(true) at the very bottom to (false) and Run:
-- every line then says WOULD BE ... Change it back to (true) and Run to save.
-- Undo: update-0120-undo.sql puts every name back as it was.

BEGIN;

DO $g$
BEGIN
  IF to_regprocedure('private.is_dp_service(text)') IS NULL THEN
    RAISE EXCEPTION 'STOP: run update-0119 first. Nothing was changed.';
  END IF;
END $g$;

-- What this update changed, so the undo file can put it back exactly.
CREATE TABLE IF NOT EXISTS private.dp_names_0120_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  service_id uuid NOT NULL,
  change text NOT NULL CHECK (change IN ('RENAMED', 'ADDED', 'SWITCHED ON', 'SWITCHED OFF')),
  old_name text, new_name text,
  at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.dp_names_0120_log FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.dp_names_0120(p_apply boolean)
RETURNS TABLE (step integer, service text, new_name text, past_entries bigint, result text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_org uuid; v_owner uuid; f record; v_base text; v_new text; v_entries bigint;
  v_taken text[] := '{}';           -- names in use after this run (lower case), also right in a look-only run
  v_hiko uuid; v_hiko_on boolean;   -- the "Downpayment: Hiko" service after the renames
BEGIN
  SELECT og.id, (SELECT g.user_id FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id
                 WHERE u.organization_id = og.id AND g.role_code = 'OWNER' AND g.revoked_at IS NULL ORDER BY g.created_at LIMIT 1)
    INTO v_org, v_owner
  FROM public.organizations og
  WHERE EXISTS (SELECT 1 FROM public.services sv WHERE sv.organization_id = og.id)
  ORDER BY og.created_at LIMIT 1;
  IF v_org IS NULL OR v_owner IS NULL THEN RETURN; END IF; -- empty database (test app set-up): nothing to do

  SELECT coalesce(array_agg(lower(btrim(sv.name))), '{}') INTO v_taken FROM public.services sv WHERE sv.organization_id = v_org;

  -- 1. Every down payment service not yet named "Downpayment: ..." (those in use first).
  FOR f IN SELECT sv.* FROM public.services sv
           WHERE sv.organization_id = v_org AND private.is_dp_service(sv.name) AND NOT coalesce(sv.is_meds, false)
           ORDER BY sv.active DESC, sv.created_at, sv.id LOOP
    SELECT count(*) INTO v_entries FROM public.service_logs g WHERE g.service_id = f.id AND g.state <> 'REJECTED';

    IF f.name ~ '^Downpayment: \S' THEN
      RETURN QUERY SELECT 1, f.name, f.name, v_entries, CASE WHEN f.active THEN 'ALREADY NAMED' ELSE 'ALREADY NAMED (switched off)' END;
      CONTINUE;
    END IF;

    -- The service the down payment is for: the name without "DP" / "down payment" and the leftovers around it.
    v_base := regexp_replace(f.name, 'down ?payments?|(?<![a-z])dp(?![a-z])', ' ', 'gi');
    v_base := regexp_replace(v_base, '\(\s*\)|\[\s*\]', ' ', 'g');
    v_base := btrim(regexp_replace(v_base, '\s+', ' ', 'g'), ' :;,./·-');
    v_base := btrim(regexp_replace(v_base, '^(for|of|on)\s+', '', 'i'), ' :;,./·-');
    IF length(v_base) < 2 THEN
      RETURN QUERY SELECT 1, f.name, NULL::text, v_entries, 'LEFT AS IS: tell Claude which service this down payment is for'::text;
      CONTINUE;
    END IF;
    v_new := left('Downpayment: ' || v_base, 120);

    IF lower(v_new) = ANY (array_remove(v_taken, lower(btrim(f.name)))) THEN
      -- The new name is already there: that one is kept. This old one is switched off for new entries.
      IF f.active THEN
        IF p_apply THEN
          UPDATE public.services SET active = false, updated_at = now() WHERE id = f.id;
          INSERT INTO private.dp_names_0120_log (service_id, change, old_name, new_name) VALUES (f.id, 'SWITCHED OFF', f.name, f.name);
        END IF;
        RETURN QUERY SELECT 1, f.name, v_new, v_entries,
          CASE WHEN p_apply THEN 'SWITCHED OFF' ELSE 'WOULD BE SWITCHED OFF' END || ': "' || v_new || '" is already there (past entries keep the old name)';
      ELSE
        RETURN QUERY SELECT 1, f.name, v_new, v_entries, ('LEFT SWITCHED OFF: "' || v_new || '" is already there')::text;
      END IF;
      CONTINUE;
    END IF;

    IF p_apply THEN
      UPDATE public.services SET name = v_new, updated_at = now() WHERE id = f.id;
      INSERT INTO private.dp_names_0120_log (service_id, change, old_name, new_name) VALUES (f.id, 'RENAMED', f.name, v_new);
    END IF;
    v_taken := array_remove(v_taken, lower(btrim(f.name))) || lower(v_new);
    IF lower(v_new) = 'downpayment: hiko' THEN v_hiko := f.id; v_hiko_on := f.active; END IF;
    RETURN QUERY SELECT 1, f.name, v_new, v_entries,
      CASE WHEN p_apply THEN 'RENAMED' ELSE 'WOULD BE RENAMED' END || CASE WHEN f.active THEN '' ELSE ' (it is switched off)' END;
  END LOOP;

  -- 2. "Downpayment: Hiko" must be there and switched on.
  IF v_hiko IS NULL THEN
    SELECT sv.id, sv.active INTO v_hiko, v_hiko_on FROM public.services sv
    WHERE sv.organization_id = v_org AND lower(btrim(sv.name)) = 'downpayment: hiko';
  END IF;
  IF v_hiko IS NULL THEN
    IF p_apply THEN
      INSERT INTO public.services (organization_id, name, price_cents, commission_cents, created_by, updated_at)
      VALUES (v_org, 'Downpayment: Hiko', NULL, NULL, v_owner, now()) RETURNING id INTO v_hiko;
      INSERT INTO private.dp_names_0120_log (service_id, change, old_name, new_name) VALUES (v_hiko, 'ADDED', NULL, 'Downpayment: Hiko');
    END IF;
    RETURN QUERY SELECT 2, NULL::text, 'Downpayment: Hiko'::text, 0::bigint,
      CASE WHEN p_apply THEN 'ADDED' ELSE 'WOULD BE ADDED' END || ': there was no Hiko down payment service';
  ELSIF NOT v_hiko_on THEN
    IF p_apply THEN
      UPDATE public.services SET active = true, updated_at = now() WHERE id = v_hiko;
      INSERT INTO private.dp_names_0120_log (service_id, change, old_name, new_name) VALUES (v_hiko, 'SWITCHED ON', 'Downpayment: Hiko', 'Downpayment: Hiko');
    END IF;
    RETURN QUERY SELECT 2, NULL::text, 'Downpayment: Hiko'::text, NULL::bigint,
      CASE WHEN p_apply THEN 'SWITCHED ON' ELSE 'WOULD BE SWITCHED ON' END || ': it was switched off, so it was not in the Add a service list';
  END IF;
END $$;
REVOKE ALL ON FUNCTION private.dp_names_0120(boolean) FROM PUBLIC, anon, authenticated;

COMMIT;

-- Run it. One line per down payment service. To only look first, change true to false on the next line.
WITH r AS (SELECT * FROM private.dp_names_0120(true))
SELECT x.result, x.service AS old_name, x.new_name, x.past_entries FROM (
  SELECT 0 AS step, 0::bigint AS n, 'update-0120 is installed'::text AS result, NULL::text AS service, NULL::text AS new_name, NULL::bigint AS past_entries
  UNION ALL
  SELECT r.step, row_number() OVER (ORDER BY r.step, r.new_name, r.service), r.result, r.service, r.new_name, r.past_entries FROM r
) x ORDER BY x.step, x.n;
