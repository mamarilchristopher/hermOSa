-- ============================================================================
-- Hermosa OS update-0134: NovoForm single sessions (CHRIS, Dec 13 2026, v1.20.0)
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
-- New Service log items, 5% commission per session (CHRIS: "5% commi per session"):
--   NovoForm Phase 1 Single Session  ₱5,500   commission ₱275
--   NovoForm Phase 2 Single Session  ₱6,500   commission ₱325
--   NovoForm Phase 3 Single Session  ₱8,500   commission ₱425
--   NovoForm Phase 4 Single Session  ₱10,500  commission ₱525
-- Split 60/40 when assisted, like every item. The NovoForm Phase 1-4 (4+1) packages don't change.
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN (SELECT count(*) FROM public.services WHERE active AND lower(btrim(name)) IN ('novoform phase 1 single session','novoform phase 2 single session','novoform phase 3 single session','novoform phase 4 single session')) = 4 THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
--
-- Running it twice is harmless.
-- ============================================================================
DO $$
DECLARE v_org uuid; v_owner uuid; r record;
BEGIN
  SELECT og.id, (SELECT g.user_id FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id
                 WHERE u.organization_id = og.id AND g.role_code = 'OWNER' AND g.revoked_at IS NULL ORDER BY g.created_at LIMIT 1)
    INTO v_org, v_owner
  FROM public.organizations og
  WHERE EXISTS (SELECT 1 FROM public.services sv WHERE sv.organization_id = og.id)
  ORDER BY og.created_at LIMIT 1;
  IF v_org IS NULL OR v_owner IS NULL THEN RETURN; END IF; -- empty database (test app set-up): nothing to do
  FOR r IN SELECT * FROM (VALUES ('NovoForm Phase 1 Single Session', 550000::bigint, 27500::bigint),
                                 ('NovoForm Phase 2 Single Session', 650000::bigint, 32500::bigint),
                                 ('NovoForm Phase 3 Single Session', 850000::bigint, 42500::bigint),
                                 ('NovoForm Phase 4 Single Session', 1050000::bigint, 52500::bigint)) v(name, price, commission)
  LOOP
    IF EXISTS (SELECT 1 FROM public.services WHERE organization_id = v_org AND lower(btrim(name)) = lower(r.name)) THEN
      UPDATE public.services SET price_cents = r.price, commission_cents = r.commission, session_prices = NULL, active = true, updated_at = now()
      WHERE organization_id = v_org AND lower(btrim(name)) = lower(r.name);
    ELSE
      INSERT INTO public.services (organization_id, name, price_cents, commission_cents, created_by, updated_at)
      VALUES (v_org, r.name, r.price, r.commission, v_owner, now());
    END IF;
  END LOOP;
END $$;

SELECT name, price_cents / 100 AS price, commission_cents / 100.0 AS commission, active, 'update-0134 is installed' AS result
FROM public.services WHERE lower(name) LIKE 'novoform phase % single session' ORDER BY name;
