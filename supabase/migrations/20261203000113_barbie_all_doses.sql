-- update-0113 (CHRIS Dec 3): new service "Barbie Arms Trio (All Doses)", for a client who has all 3 doses in the first
-- session. ₱8,000, commission ₱400 (the 3 doses' commissions together: ₱300 + ₱50 + ₱50). Nothing else changes.
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN EXISTS (SELECT 1 FROM public.services WHERE lower(btrim(name)) = 'barbie arms trio (all doses)' AND active AND price_cents = 800000 AND commission_cents = 40000) THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
--
-- Running it twice is harmless.
DO $$
DECLARE v_org uuid; v_owner uuid;
BEGIN
  SELECT og.id, (SELECT g.user_id FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id
                 WHERE u.organization_id = og.id AND g.role_code = 'OWNER' AND g.revoked_at IS NULL ORDER BY g.created_at LIMIT 1)
    INTO v_org, v_owner
  FROM public.organizations og
  WHERE EXISTS (SELECT 1 FROM public.services sv WHERE sv.organization_id = og.id)
  ORDER BY og.created_at LIMIT 1;
  IF v_org IS NULL OR v_owner IS NULL THEN RETURN; END IF; -- empty database (test app set-up): nothing to do
  IF EXISTS (SELECT 1 FROM public.services WHERE organization_id = v_org AND lower(btrim(name)) = 'barbie arms trio (all doses)') THEN
    UPDATE public.services SET price_cents = 800000, commission_cents = 40000, session_prices = NULL, active = true, updated_at = now()
    WHERE organization_id = v_org AND lower(btrim(name)) = 'barbie arms trio (all doses)';
  ELSE
    INSERT INTO public.services (organization_id, name, price_cents, commission_cents, created_by, updated_at)
    VALUES (v_org, 'Barbie Arms Trio (All Doses)', 800000, 40000, v_owner, now());
  END IF;
END $$;

SELECT name, price_cents / 100 AS price, commission_cents / 100.0 AS commission, active, 'update-0113 is installed' AS result
FROM public.services WHERE lower(btrim(name)) = 'barbie arms trio (all doses)';
