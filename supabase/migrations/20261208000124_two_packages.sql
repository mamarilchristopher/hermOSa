-- ============================================================================
-- Hermosa OS update-0124 (CHRIS Dec 8 2026): two new packages in the Service log's service list.
--   Acne Control + PDT 4+1   ₱5,999 for 5 sessions (4 paid + 1 free)
--   Hifu Face and Neck 2+1   ₱8,000 for 3 sessions (2 paid + 1 free)
-- Set up like every other package (update-0110): price ₱0 on the item, the payment schedule per session, free session ₱0,
-- a set commission per session = 5% of the package ÷ its sessions (Acne ₱59.99, HIFU ₱133.33).
-- If a package with the same name is already there, its price, schedule and commission are set to these and it is
-- switched on. Nothing else changes. Safe to run again (a second run changes nothing).
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN (SELECT count(*) FROM public.services WHERE active AND ((lower(btrim(name)) = 'acne control + pdt 4+1' AND session_prices = ARRAY[150000,150000,150000,149900,0]::bigint[] AND commission_cents = 5999) OR (lower(btrim(name)) = 'hifu face and neck 2+1' AND session_prices = ARRAY[400000,400000,0]::bigint[] AND commission_cents = 13333))) = 2 THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
--
-- Want to look first without saving anything? Change packages_0124(true) at the very bottom to (false) and Run.
-- Undo: update-0124-undo.sql switches the two packages off again (past entries keep them).
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION private.packages_0124(p_apply boolean)
RETURNS TABLE (service text, before_txt text, after_txt text, result text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_org uuid; v_owner uuid; li record; s record;
BEGIN
  SELECT og.id, (SELECT g.user_id FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id
                 WHERE u.organization_id = og.id AND g.role_code = 'OWNER' AND g.revoked_at IS NULL ORDER BY g.created_at LIMIT 1)
    INTO v_org, v_owner
  FROM public.organizations og
  WHERE EXISTS (SELECT 1 FROM public.services sv WHERE sv.organization_id = og.id)
  ORDER BY og.created_at LIMIT 1;
  IF v_org IS NULL OR v_owner IS NULL THEN RETURN; END IF; -- empty database: nothing to do

  FOR li IN SELECT * FROM (VALUES
      ('Acne Control + PDT 4+1', 5999::bigint, ARRAY[150000,150000,150000,149900,0]::bigint[]),
      ('Hifu Face and Neck 2+1', 13333::bigint, ARRAY[400000,400000,0]::bigint[])
    ) AS t(name, commission_cents, sessions) LOOP
    SELECT sv.* INTO s FROM public.services sv
    WHERE sv.organization_id = v_org AND lower(regexp_replace(btrim(sv.name), '\s+', ' ', 'g')) = lower(li.name)
    ORDER BY sv.active DESC, sv.created_at LIMIT 1;
    IF NOT FOUND THEN
      IF p_apply THEN
        INSERT INTO public.services (organization_id, name, price_cents, commission_cents, session_prices, created_by, updated_at)
        VALUES (v_org, li.name, 0, li.commission_cents, li.sessions, v_owner, now());
      END IF;
      RETURN QUERY SELECT li.name, ''::text,
        cardinality(li.sessions) || ' sessions, ₱' || to_char((SELECT sum(x) FROM unnest(li.sessions) x) / 100.0, 'FM999,999,990.00')
          || ' · ₱' || to_char(li.commission_cents / 100.0, 'FM999,999,990.00') || ' commission a session',
        CASE WHEN p_apply THEN 'ADDED' ELSE 'WOULD BE ADDED' END;
      CONTINUE;
    END IF;
    IF s.active AND coalesce(s.price_cents, 0) = 0 AND s.commission_cents IS NOT DISTINCT FROM li.commission_cents
       AND s.session_prices IS NOT DISTINCT FROM li.sessions THEN
      RETURN QUERY SELECT s.name, ''::text, ''::text, 'ALREADY THERE'::text;
      CONTINUE;
    END IF;
    IF p_apply THEN
      UPDATE public.services SET price_cents = 0, commission_cents = li.commission_cents, session_prices = li.sessions,
        active = true, updated_at = now() WHERE id = s.id;
      PERFORM private.audit(NULL, 'PACKAGES_0124', 'service', s.id::text,
        jsonb_build_object('price_cents', s.price_cents, 'commission_cents', s.commission_cents, 'session_prices', s.session_prices, 'active', s.active),
        jsonb_build_object('price_cents', 0, 'commission_cents', li.commission_cents, 'session_prices', li.sessions, 'active', true));
    END IF;
    RETURN QUERY SELECT s.name,
      'sessions ' || coalesce(array_to_string(s.session_prices, ','), 'none') || ' · commission ' || coalesce(s.commission_cents::text, '5%') || CASE WHEN s.active THEN '' ELSE ' · switched off' END,
      'sessions ' || array_to_string(li.sessions, ',') || ' · commission ' || li.commission_cents,
      CASE WHEN p_apply THEN 'UPDATED' ELSE 'WOULD BE UPDATED' END;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.packages_0124(boolean) FROM PUBLIC, anon, authenticated;

SELECT * FROM private.packages_0124(true);

COMMIT;
