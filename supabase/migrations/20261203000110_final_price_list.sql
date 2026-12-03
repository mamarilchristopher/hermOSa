-- ============================================================================
-- Hermosa OS update-0110: the FINAL price list and commission table (CHRIS, Dec 3 2026, Services_Payment-4.xlsx)
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
-- Paste this whole file into a New query, then Run. The result table lists every change.
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regprocedure('private.apply_price_list_0110(boolean)') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM private.price_list_0110() l LEFT JOIN public.services s ON private.svc_key_0110(s.name) = private.svc_key_0110(l.name) AND s.active WHERE s.id IS NULL OR s.price_cents IS DISTINCT FROM l.price_cents OR s.commission_cents IS DISTINCT FROM l.commission_cents OR s.session_prices IS DISTINCT FROM l.sessions) THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
--
-- Want to look first without saving anything? Change apply_price_list_0110(true) at the very bottom to (false) and Run:
-- every line then says WOULD BE ... Change it back to (true) and Run to save. Running it twice is harmless.
--
-- What it does (the final table wins over everything already in the app):
--   1. PRICE LIST: adds every service and package on the final table that the app doesn't have yet, and sets the price,
--      the set commission and the session payment schedule of every one that is already there (switched back on if off).
--      New packages: each paid session = the single-session price, free sessions ₱0 (each package = 5% commission).
--      Readings CHRIS approved Dec 3: BB Glow with BB Blush ₱2,500; NovoForm Phase 1–4 (4+1) ₱22,000 / ₱26,000 /
--      ₱34,000 / ₱52,500; UA Carbon Laser 4+1 = 5 sessions; Signature Facial 5+1; Lemon Bottle Face packages.
--   2. OLD ENTRIES: every past Service log entry of a service whose set commission changed gets its commission
--      re-worked with the new amount (60/40 with an assistant, staff on commission only). Entries already on a FINAL
--      payslip are never touched (listed). Entries whose commission was set some other way (an add-on, a hand fix)
--      are left alone and listed so they can be checked by hand.
--   3. Services in the app that are NOT on the final table are left as they are (listed). Meds aren't listed.
--   4. Past entries of a single-session service paid ₱0 (often a package session logged before the package existed)
--      are listed per service: they can't be matched to a package without your call.
-- ============================================================================

CREATE OR REPLACE FUNCTION private.svc_key_0110(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')) $$;

-- The final table, in the app's names. Amounts in centavos.
CREATE OR REPLACE FUNCTION private.price_list_0110()
RETURNS TABLE (name text, price_cents bigint, commission_cents bigint, sessions bigint[])
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ VALUES
    ('Hiko Deluxe', 899900::bigint, 45000::bigint, NULL::bigint[]),
    ('Hiko Pro', 899900::bigint, 45000::bigint, NULL::bigint[]),
    ('Ultra Max Hiko', 1400000::bigint, 70000::bigint, NULL::bigint[]),
    ('Diamond Tip (No Alartox)', 600000::bigint, 30000::bigint, NULL::bigint[]),
    ('Diamond Tip (with Alartox)', 700000::bigint, 35000::bigint, NULL::bigint[]),
    ('Additional per Thread', 150000::bigint, 7500::bigint, NULL::bigint[]),
    ('Alar Botox', 400000::bigint, 20000::bigint, NULL::bigint[]),
    ('Fox Eye', 1400000::bigint, 70000::bigint, NULL::bigint[]),
    ('Hexalift', 1500000::bigint, 75000::bigint, NULL::bigint[]),
    ('Ultra VLift', 1000000::bigint, 50000::bigint, NULL::bigint[]),
    ('Additional Mono Thread (20pcs)', 600000::bigint, 30000::bigint, NULL::bigint[]),
    ('Additional Mono Thread (30pcs)', 850000::bigint, 42500::bigint, NULL::bigint[]),
    ('Additional Mono Thread (50pcs)', 1250000::bigint, 62500::bigint, NULL::bigint[]),
    ('Fillers', 899900::bigint, 45000::bigint, NULL::bigint[]),
    ('Signature facial', 100000::bigint, 5000::bigint, NULL::bigint[]),
    ('Diamond Peel', 100000::bigint, 5000::bigint, NULL::bigint[]),
    ('Acne Control', 100000::bigint, 5000::bigint, NULL::bigint[]),
    ('Glass Skin Hydrafacial', 150000::bigint, 7500::bigint, NULL::bigint[]),
    ('Carbon Laser Face', 250000::bigint, 12500::bigint, NULL::bigint[]),
    ('Acne Control + PDT', 150000::bigint, 7500::bigint, NULL::bigint[]),
    ('Acne Control + PDT + Kanolone', 250000::bigint, 12500::bigint, NULL::bigint[]),
    ('Kanolone', 150000::bigint, 7500::bigint, NULL::bigint[]),
    ('Hifu Face and Neck', 400000::bigint, 20000::bigint, NULL::bigint[]),
    ('Hifu Arms', 500000::bigint, 25000::bigint, NULL::bigint[]),
    ('Hifu Tummy', 600000::bigint, 30000::bigint, NULL::bigint[]),
    ('Hifu Back Fat', 700000::bigint, 35000::bigint, NULL::bigint[]),
    ('Microshading', 400000::bigint, 20000::bigint, NULL::bigint[]),
    ('Lip Blushing', 450000::bigint, 22500::bigint, NULL::bigint[]),
    ('BB Glow', 150000::bigint, 7500::bigint, NULL::bigint[]),
    ('BB Glow with BB Blush', 250000::bigint, 12500::bigint, NULL::bigint[]),
    ('Warts Removal Face', 150000::bigint, 7500::bigint, NULL::bigint[]),
    ('Warts Removal Face and Neck', 250000::bigint, 12500::bigint, NULL::bigint[]),
    ('Warts Removal Whole Body', 400000::bigint, 20000::bigint, NULL::bigint[]),
    ('Skin tag Face', 200000::bigint, 10000::bigint, NULL::bigint[]),
    ('Skin Tag Face and Neck', 300000::bigint, 15000::bigint, NULL::bigint[]),
    ('Skin Tag Whole Body', 450000::bigint, 22500::bigint, NULL::bigint[]),
    ('VContour', 150000::bigint, 7500::bigint, NULL::bigint[]),
    ('Mesolipo Arms/Tummy/Love Handle/ Backfat', 300000::bigint, 15000::bigint, NULL::bigint[]),
    ('Sweatox', 900000::bigint, 45000::bigint, NULL::bigint[]),
    ('Jawtox', 900000::bigint, 45000::bigint, NULL::bigint[]),
    ('Barbie Arms Trio', 800000::bigint, 30000::bigint, NULL::bigint[]),
    ('Barbie Arms Trio 2nd dose', 0::bigint, 5000::bigint, NULL::bigint[]),
    ('Barbie Arms Trio 3rd dose', 0::bigint, 5000::bigint, NULL::bigint[]),
    ('Barbie Shoulder', 800000::bigint, 40000::bigint, NULL::bigint[]),
    ('RF Face Single Session', 80000::bigint, 4000::bigint, NULL::bigint[]),
    ('RF Body Single Session', 150000::bigint, 7500::bigint, NULL::bigint[]),
    ('Face Botox Package', 900000::bigint, 45000::bigint, NULL::bigint[]),
    ('Botox: Forehead/Crowsfeet/Frownline/Nasal Fold (PER UNIT)', 30000::bigint, NULL::bigint, NULL::bigint[]),
    ('Botox: Undereye (PER UNIT)', 35000::bigint, NULL::bigint, NULL::bigint[]),
    ('UA Whitening Single session', 100000::bigint, 5000::bigint, NULL::bigint[]),
    ('UA Carbon Laser', 200000::bigint, 10000::bigint, NULL::bigint[]),
    ('Lemon Bottle Face Single Session', 300000::bigint, 15000::bigint, NULL::bigint[]),
    ('Lemon Bottle Arms/Love Handle/Backfat/Love Handle Single Session', 500000::bigint, 25000::bigint, NULL::bigint[]),
    ('Lux Queen Single Session', 300000::bigint, 15000::bigint, NULL::bigint[]),
    ('Illumina Single Session', 250000::bigint, 12500::bigint, NULL::bigint[]),
    ('Brilliant Single Session', 150000::bigint, 7500::bigint, NULL::bigint[]),
    ('L-Carnitine', 50000::bigint, 2500::bigint, NULL::bigint[]),
    ('Diode Upper Lip (Male)', 49900::bigint, 2500::bigint, NULL::bigint[]),
    ('Diode Upper Lip (Female)', 59900::bigint, 3000::bigint, NULL::bigint[]),
    ('Diode Lower Lip (Male)', 49900::bigint, 2500::bigint, NULL::bigint[]),
    ('Diode Lower Lip (Female)', 59900::bigint, 3000::bigint, NULL::bigint[]),
    ('Diode Full Face', 149900::bigint, 7500::bigint, NULL::bigint[]),
    ('Diode Underarms', 149900::bigint, 7500::bigint, NULL::bigint[]),
    ('Diode Arms', 149900::bigint, 7500::bigint, NULL::bigint[]),
    ('Diode Half Leg', 149900::bigint, 7500::bigint, NULL::bigint[]),
    ('Diode Full Legs', 199900::bigint, 20000::bigint, NULL::bigint[]),
    ('Diode Bikini Line', 199900::bigint, 20000::bigint, NULL::bigint[]),
    ('Diode Beard (Male)', 99900::bigint, 5000::bigint, NULL::bigint[]),
    ('Diode Upper Neck (Male)', 59900::bigint, 3000::bigint, NULL::bigint[]),
    ('Lux Queen 10+3', 0::bigint, 8000::bigint, ARRAY[680000,250000,250000,250000,250000,250000,70000,0,0,0,0,0,0]::bigint[]),
    ('Lux Queen 5+1', 0::bigint, 12000::bigint, ARRAY[560000,210000,210000,210000,210000,0]::bigint[]),
    ('Illumina 10+3', 0::bigint, 8000::bigint, ARRAY[799900,200000,200000,200000,200000,200000,100000,100000,0,0,0,0,0]::bigint[]),
    ('Illumina 5+1', 0::bigint, 10000::bigint, ARRAY[660000,180000,180000,180000,0,0]::bigint[]),
    ('Brilliant 10+3', 0::bigint, 4000::bigint, ARRAY[400000,100000,100000,100000,100000,100000,50000,50000,0,0,0,0,0]::bigint[]),
    ('Brilliant 5+1', 0::bigint, 2500::bigint, ARRAY[390000,120000,120000,120000,0,0]::bigint[]),
    ('Carbon Laser Face 10+3', 0::bigint, 9600::bigint, ARRAY[250000,250000,250000,250000,250000,250000,250000,250000,250000,250000,0,0,0]::bigint[]),
    ('Carbon Laser Face 5+1', 0::bigint, 10500::bigint, ARRAY[250000,250000,250000,250000,250000,0]::bigint[]),
    ('Carbon Laser Face 4+1', 0::bigint, 10000::bigint, ARRAY[250000,250000,250000,250000,0]::bigint[]),
    ('VContour 10+3', 0::bigint, 5769::bigint, ARRAY[150000,150000,150000,150000,150000,150000,150000,150000,150000,150000,0,0,0]::bigint[]),
    ('VContour 5+1', 0::bigint, 6250::bigint, ARRAY[150000,150000,150000,150000,150000,0]::bigint[]),
    ('Mesolipo 6+3', 0::bigint, 10000::bigint, ARRAY[300000,300000,300000,300000,300000,300000,0,0,0]::bigint[]),
    ('Mesolipo 3+1', 0::bigint, 11250::bigint, ARRAY[300000,300000,300000,0]::bigint[]),
    ('Lemon Bottle Body 6+3', 0::bigint, 16666::bigint, ARRAY[500000,500000,500000,500000,500000,500000,0,0,0]::bigint[]),
    ('Lemon Bottle Body 3+1', 0::bigint, 18750::bigint, ARRAY[500000,500000,500000,0]::bigint[]),
    ('Lemon Bottle Face 6+3', 0::bigint, 10000::bigint, ARRAY[300000,300000,300000,300000,300000,300000,0,0,0]::bigint[]),
    ('Lemon Bottle Face 3+1', 0::bigint, 11250::bigint, ARRAY[300000,300000,300000,0]::bigint[]),
    ('RF Face 10+3', 0::bigint, 3076::bigint, ARRAY[80000,80000,80000,80000,80000,80000,80000,80000,80000,80000,0,0,0]::bigint[]),
    ('RF Face 5+1', 0::bigint, 3333::bigint, ARRAY[80000,80000,80000,80000,80000,0]::bigint[]),
    ('RF Body 10+3', 0::bigint, 5769::bigint, ARRAY[150000,150000,150000,150000,150000,150000,150000,150000,150000,150000,0,0,0]::bigint[]),
    ('RF Body 5+1', 0::bigint, 6250::bigint, ARRAY[150000,150000,150000,150000,150000,0]::bigint[]),
    ('UA Carbon Laser 10+3', 0::bigint, 7692::bigint, ARRAY[200000,200000,200000,200000,200000,200000,200000,200000,200000,200000,0,0,0]::bigint[]),
    ('UA Carbon Laser 5+1', 0::bigint, 8333::bigint, ARRAY[200000,200000,200000,200000,200000,0]::bigint[]),
    ('UA Carbon Laser 4+1', 0::bigint, 8000::bigint, ARRAY[200000,200000,200000,200000,0]::bigint[]),
    ('UA Whitening 10+3', 0::bigint, 3846::bigint, ARRAY[100000,100000,100000,100000,100000,100000,100000,100000,100000,100000,0,0,0]::bigint[]),
    ('UA Whitening 5+1', 0::bigint, 4166::bigint, ARRAY[100000,100000,100000,100000,100000,0]::bigint[]),
    ('BB Glow 10+3', 0::bigint, 5769::bigint, ARRAY[150000,150000,150000,150000,150000,150000,150000,150000,150000,150000,0,0,0]::bigint[]),
    ('BB Glow 5+1', 0::bigint, 6250::bigint, ARRAY[150000,150000,150000,150000,150000,0]::bigint[]),
    ('Glass Skin Hydrafacial 10+3', 0::bigint, 5769::bigint, ARRAY[150000,150000,150000,150000,150000,150000,150000,150000,150000,150000,0,0,0]::bigint[]),
    ('Glass Skin Hydrafacial 5+1', 0::bigint, 6250::bigint, ARRAY[150000,150000,150000,150000,150000,0]::bigint[]),
    ('Signature Facial 10+3', 0::bigint, 3846::bigint, ARRAY[100000,100000,100000,100000,100000,100000,100000,100000,100000,100000,0,0,0]::bigint[]),
    ('Signature Facial 5+1', 0::bigint, 4166::bigint, ARRAY[100000,100000,100000,100000,100000,0]::bigint[]),
    ('Acne Control 10+3', 0::bigint, 3846::bigint, ARRAY[100000,100000,100000,100000,100000,100000,100000,100000,100000,100000,0,0,0]::bigint[]),
    ('Acne Control 5+1', 0::bigint, 4166::bigint, ARRAY[100000,100000,100000,100000,100000,0]::bigint[]),
    ('Acne Control + PDT 10+3', 0::bigint, 5769::bigint, ARRAY[150000,150000,150000,150000,150000,150000,150000,150000,150000,150000,0,0,0]::bigint[]),
    ('Acne Control + PDT 5+1', 0::bigint, 6250::bigint, ARRAY[150000,150000,150000,150000,150000,0]::bigint[]),
    ('Kanolone 10+3', 0::bigint, 5769::bigint, ARRAY[150000,150000,150000,150000,150000,150000,150000,150000,150000,150000,0,0,0]::bigint[]),
    ('Kanolone 5+1', 0::bigint, 6250::bigint, ARRAY[150000,150000,150000,150000,150000,0]::bigint[]),
    ('NovoForm Phase 1 (4+1)', 0::bigint, 22000::bigint, ARRAY[550000,550000,550000,550000,0]::bigint[]),
    ('NovoForm Phase 2 (4+1)', 0::bigint, 26000::bigint, ARRAY[650000,650000,650000,650000,0]::bigint[]),
    ('NovoForm Phase 3 (4+1)', 0::bigint, 34000::bigint, ARRAY[850000,850000,850000,850000,0]::bigint[]),
    ('NovoForm Phase 4 (4+1)', 0::bigint, 52500::bigint, ARRAY[1312500,1312500,1312500,1312500,0]::bigint[]),
    ('Diode Upper Lip (Male) 10+3', 0::bigint, 1919::bigint, ARRAY[49900,49900,49900,49900,49900,49900,49900,49900,49900,49900,0,0,0]::bigint[]),
    ('Diode Upper Lip (Male) 5+1', 0::bigint, 2079::bigint, ARRAY[49900,49900,49900,49900,49900,0]::bigint[]),
    ('Diode Upper Lip (Female) 10+3', 0::bigint, 2303::bigint, ARRAY[59900,59900,59900,59900,59900,59900,59900,59900,59900,59900,0,0,0]::bigint[]),
    ('Diode Upper Lip (Female) 5+1', 0::bigint, 2495::bigint, ARRAY[59900,59900,59900,59900,59900,0]::bigint[]),
    ('Diode Lower Lip (Male) 10+3', 0::bigint, 1919::bigint, ARRAY[49900,49900,49900,49900,49900,49900,49900,49900,49900,49900,0,0,0]::bigint[]),
    ('Diode Lower Lip (Male) 5+1', 0::bigint, 2079::bigint, ARRAY[49900,49900,49900,49900,49900,0]::bigint[]),
    ('Diode Lower Lip (Female) 10+3', 0::bigint, 2303::bigint, ARRAY[59900,59900,59900,59900,59900,59900,59900,59900,59900,59900,0,0,0]::bigint[]),
    ('Diode Lower Lip (Female) 5+1', 0::bigint, 2495::bigint, ARRAY[59900,59900,59900,59900,59900,0]::bigint[]),
    ('Diode Full Face 10+3', 0::bigint, 5765::bigint, ARRAY[149900,149900,149900,149900,149900,149900,149900,149900,149900,149900,0,0,0]::bigint[]),
    ('Diode Full Face 5+1', 0::bigint, 6250::bigint, ARRAY[149900,149900,149900,149900,149900,0]::bigint[]),
    ('Diode Underarms 10+3', 0::bigint, 5765::bigint, ARRAY[149900,149900,149900,149900,149900,149900,149900,149900,149900,149900,0,0,0]::bigint[]),
    ('Diode Underarms 5+1', 0::bigint, 6250::bigint, ARRAY[149900,149900,149900,149900,149900,0]::bigint[]),
    ('Diode Arms 10+3', 0::bigint, 5765::bigint, ARRAY[149900,149900,149900,149900,149900,149900,149900,149900,149900,149900,0,0,0]::bigint[]),
    ('Diode Arms 5+1', 0::bigint, 6250::bigint, ARRAY[149900,149900,149900,149900,149900,0]::bigint[]),
    ('Diode Half Leg 10+3', 0::bigint, 5765::bigint, ARRAY[149900,149900,149900,149900,149900,149900,149900,149900,149900,149900,0,0,0]::bigint[]),
    ('Diode Half Leg 5+1', 0::bigint, 6250::bigint, ARRAY[149900,149900,149900,149900,149900,0]::bigint[]),
    ('Diode Full Legs 10+3', 0::bigint, 7688::bigint, ARRAY[199900,199900,199900,199900,199900,199900,199900,199900,199900,199900,0,0,0]::bigint[]),
    ('Diode Full Legs 5+1', 0::bigint, 8329::bigint, ARRAY[199900,199900,199900,199900,199900,0]::bigint[]),
    ('Diode Bikini Line 10+3', 0::bigint, 7688::bigint, ARRAY[199900,199900,199900,199900,199900,199900,199900,199900,199900,199900,0,0,0]::bigint[]),
    ('Diode Bikini Line 5+1', 0::bigint, 8329::bigint, ARRAY[199900,199900,199900,199900,199900,0]::bigint[]),
    ('Diode Beard (Male) 10+3', 0::bigint, 3842::bigint, ARRAY[99900,99900,99900,99900,99900,99900,99900,99900,99900,99900,0,0,0]::bigint[]),
    ('Diode Beard (Male) 5+1', 0::bigint, 4162::bigint, ARRAY[99900,99900,99900,99900,99900,0]::bigint[]),
    ('Diode Upper Neck (Male) 10+3', 0::bigint, 2303::bigint, ARRAY[59900,59900,59900,59900,59900,59900,59900,59900,59900,59900,0,0,0]::bigint[]),
    ('Diode Upper Neck (Male) 5+1', 0::bigint, 2495::bigint, ARRAY[59900,59900,59900,59900,59900,0]::bigint[])
$$;

-- What the commission rule pays in total on one entry (same as log_service): a set commission on any paid visit, or on
-- a ₱0 session of a package / ₱0-priced service; otherwise 5% of what was paid.
CREATE OR REPLACE FUNCTION private.commission_total_0110(p_amount bigint, p_fixed bigint, p_price bigint, p_bundle boolean)
RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN p_fixed IS NOT NULL AND (p_amount > 0 OR p_bundle OR coalesce(p_price, 0) = 0) THEN p_fixed
              ELSE (p_amount * 500 + 5000) / 10000 END $$;

CREATE OR REPLACE FUNCTION private.apply_price_list_0110(p_apply boolean)
RETURNS TABLE (ord integer, part text, service text, sl_no text, service_date date, branch text, staff text,
               before_txt text, after_txt text, change_cents bigint, result text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_org uuid; v_owner uuid; li record; s record; l record; e record;
  v_old jsonb := '{}'::jsonb;  -- service id -> {fixed, price, bundle} before the change, for services whose commission changed
  v_diff text; v_new text; v_seen uuid[] := '{}';
  o jsonb; v_lead_ok boolean; v_asst_ok boolean; v_type text; v_now jsonb; v_was jsonb; v_exp jsonb;
  v_tot_old bigint; v_tot_new bigint; v_lead_c bigint; v_locked boolean; v_result text;
BEGIN
  SELECT og.id, (SELECT g.user_id FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id
                 WHERE u.organization_id = og.id AND g.role_code = 'OWNER' AND g.revoked_at IS NULL ORDER BY g.created_at LIMIT 1)
    INTO v_org, v_owner
  FROM public.organizations og
  WHERE EXISTS (SELECT 1 FROM public.services sv WHERE sv.organization_id = og.id)
  ORDER BY og.created_at LIMIT 1;
  IF v_org IS NULL OR v_owner IS NULL THEN RETURN; END IF; -- empty database (test app set-up): nothing to do

  -- 1. Price list ---------------------------------------------------------------------------------------------
  FOR li IN SELECT pl.*, private.svc_key_0110(pl.name) AS k FROM private.price_list_0110() pl LOOP
    SELECT sv.* INTO s FROM public.services sv
    WHERE sv.organization_id = v_org AND private.svc_key_0110(sv.name) = li.k
    ORDER BY sv.active DESC, sv.created_at LIMIT 1;
    IF NOT FOUND THEN
      IF p_apply THEN
        INSERT INTO public.services (organization_id, name, price_cents, commission_cents, session_prices, created_by, updated_at)
        VALUES (v_org, li.name, li.price_cents, li.commission_cents, li.sessions, v_owner, now());
      END IF;
      RETURN QUERY SELECT 1, 'PRICE LIST'::text, li.name, NULL::text, NULL::date, NULL::text, NULL::text, ''::text,
        CASE WHEN li.sessions IS NULL THEN '₱' || to_char(li.price_cents / 100.0, 'FM999,999,990.00') || ' · commission ' || coalesce('₱' || to_char(li.commission_cents / 100.0, 'FM999,999,990.00'), '5%')
             ELSE cardinality(li.sessions) || ' sessions, ₱' || to_char((SELECT sum(x) FROM unnest(li.sessions) x) / 100.0, 'FM999,999,990.00') || ' · ₱' || to_char(li.commission_cents / 100.0, 'FM999,999,990.00') || ' a session' END,
        NULL::bigint, CASE WHEN p_apply THEN 'ADDED' ELSE 'WOULD BE ADDED' END;
      CONTINUE;
    END IF;
    v_seen := v_seen || s.id;
    IF s.price_cents IS NOT DISTINCT FROM li.price_cents AND s.commission_cents IS NOT DISTINCT FROM li.commission_cents
       AND s.session_prices IS NOT DISTINCT FROM li.sessions AND s.active THEN CONTINUE; END IF;
    v_diff := concat_ws(' · ',
      CASE WHEN s.price_cents IS DISTINCT FROM li.price_cents THEN 'price ' || coalesce('₱' || to_char(s.price_cents / 100.0, 'FM999,999,990.00'), 'none') END,
      CASE WHEN s.commission_cents IS DISTINCT FROM li.commission_cents THEN 'commission ' || coalesce('₱' || to_char(s.commission_cents / 100.0, 'FM999,999,990.00'), '5%') END,
      CASE WHEN s.session_prices IS DISTINCT FROM li.sessions THEN 'sessions ' || coalesce(array_to_string(s.session_prices, ','), 'none') END,
      CASE WHEN NOT s.active THEN 'switched off' END);
    v_new := concat_ws(' · ',
      CASE WHEN s.price_cents IS DISTINCT FROM li.price_cents THEN 'price ' || coalesce('₱' || to_char(li.price_cents / 100.0, 'FM999,999,990.00'), 'none') END,
      CASE WHEN s.commission_cents IS DISTINCT FROM li.commission_cents THEN 'commission ' || coalesce('₱' || to_char(li.commission_cents / 100.0, 'FM999,999,990.00'), '5%') END,
      CASE WHEN s.session_prices IS DISTINCT FROM li.sessions THEN 'sessions ' || coalesce(array_to_string(li.sessions, ','), 'none') END,
      CASE WHEN NOT s.active THEN 'switched on' END);
    IF s.commission_cents IS DISTINCT FROM li.commission_cents OR s.price_cents IS DISTINCT FROM li.price_cents
       OR (coalesce(cardinality(s.session_prices), 0) > 0) IS DISTINCT FROM (coalesce(cardinality(li.sessions), 0) > 0) THEN
      v_old := v_old || jsonb_build_object(s.id::text, jsonb_build_object(
        'fixed', s.commission_cents, 'price', s.price_cents, 'bundle', coalesce(cardinality(s.session_prices), 0) > 0,
        'nfixed', li.commission_cents, 'nprice', li.price_cents, 'nbundle', coalesce(cardinality(li.sessions), 0) > 0));
    END IF;
    IF p_apply THEN
      UPDATE public.services SET price_cents = li.price_cents, commission_cents = li.commission_cents, session_prices = li.sessions,
        active = true, updated_at = now() WHERE id = s.id;
      PERFORM private.audit(NULL, 'PRICE_LIST_0110', 'service', s.id::text,
        jsonb_build_object('price_cents', s.price_cents, 'commission_cents', s.commission_cents, 'session_prices', s.session_prices, 'active', s.active),
        jsonb_build_object('price_cents', li.price_cents, 'commission_cents', li.commission_cents, 'session_prices', li.sessions, 'active', true));
    END IF;
    RETURN QUERY SELECT 1, 'PRICE LIST'::text, s.name, NULL::text, NULL::date, NULL::text, NULL::text, v_diff, v_new, NULL::bigint,
      CASE WHEN p_apply THEN 'UPDATED' ELSE 'WOULD BE UPDATED' END;
  END LOOP;

  -- 2. Old entries of services whose commission changed ------------------------------------------------------------
  FOR l IN
    SELECT sl.id, sl.log_no, sl.service_date, sl.branch_id, b.name AS branch_name, sv.name AS service_name, sl.service_id,
           sl.amount_paid_cents AS amount, sl.commission_type, sl.performer_id, sl.assistant_id, coalesce(sl.lead_share_bp, 6000) AS share
    FROM public.service_logs sl
    JOIN public.services sv ON sv.id = sl.service_id
    JOIN public.branches b ON b.id = sl.branch_id
    WHERE v_old ? sl.service_id::text AND sl.state <> 'REJECTED' AND coalesce(sl.visit_kind, 'PAID') = 'PAID'
      AND sl.commission_type <> 'NONCOMMI'
    ORDER BY sl.service_date, sl.log_no
  LOOP
    o := v_old -> l.service_id::text;
    SELECT coalesce(jsonb_object_agg(c.employee_id::text, c.amount_cents), '{}'::jsonb) INTO v_now
    FROM public.commission_lines c WHERE c.service_log_id = l.id;
    SELECT commission_eligible INTO v_lead_ok FROM public.employees WHERE id = l.performer_id;
    v_asst_ok := false;
    IF l.assistant_id IS NOT NULL AND l.assistant_id <> l.performer_id THEN
      SELECT commission_eligible INTO v_asst_ok FROM public.employees WHERE id = l.assistant_id;
    END IF;
    v_tot_old := private.commission_total_0110(l.amount, (o ->> 'fixed')::bigint, (o ->> 'price')::bigint, (o ->> 'bundle')::boolean);
    v_tot_new := private.commission_total_0110(l.amount, (o ->> 'nfixed')::bigint, (o ->> 'nprice')::bigint, (o ->> 'nbundle')::boolean);
    -- What the old rule paid, and what the final table pays: 60/40 with an assistant, staff on commission only.
    v_was := '{}'::jsonb; v_exp := '{}'::jsonb;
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
    -- Drop ₱0 shares so "no line" and "₱0 line" compare the same.
    SELECT coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb) INTO v_now FROM jsonb_each(v_now) x WHERE (x.value)::bigint <> 0;
    SELECT coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb) INTO v_was FROM jsonb_each(v_was) x WHERE (x.value)::bigint <> 0;
    SELECT coalesce(jsonb_object_agg(x.key, x.value), '{}'::jsonb) INTO v_exp FROM jsonb_each(v_exp) x WHERE (x.value)::bigint <> 0;
    IF v_exp = v_now THEN CONTINUE; END IF;  -- already right

    v_locked := EXISTS (SELECT 1 FROM public.commission_paid cp JOIN public.commission_lines c ON c.id = cp.commission_line_id
                        WHERE c.service_log_id = l.id);
    v_result := CASE WHEN v_locked THEN 'NOT CHANGED: already on a final payslip'
                     WHEN v_now <> v_was THEN 'NOT CHANGED: commission was set another way (add-on or hand fix), check by hand'
                     WHEN p_apply THEN 'FIXED' ELSE 'WOULD BE FIXED' END;

    IF p_apply AND NOT v_locked AND v_now = v_was THEN
      PERFORM set_config('hermosa.log_delete', 'on', true);
      DELETE FROM public.commission_lines WHERE service_log_id = l.id;
      PERFORM set_config('hermosa.log_delete', 'off', true);
      FOR e IN SELECT x.key AS emp, (x.value)::bigint AS amt FROM jsonb_each(v_exp) x LOOP
        INSERT INTO public.commission_lines (service_log_id, employee_id, role, amount_cents)
        VALUES (l.id, e.emp::uuid, CASE WHEN v_type = 'SOLO' THEN 'SOLO' WHEN e.emp::uuid = l.performer_id THEN 'LEAD' ELSE 'ASSIST' END, e.amt);
      END LOOP;
      PERFORM private.audit(l.branch_id, 'COMMISSION_PRICE_LIST_0110', 'service_log', l.id::text,
        jsonb_build_object('commission', v_now), jsonb_build_object('commission', v_exp));
    END IF;

    FOR e IN SELECT k AS emp FROM (SELECT jsonb_object_keys(v_now) AS k UNION SELECT jsonb_object_keys(v_exp)) z LOOP
      IF coalesce((v_now ->> e.emp)::bigint, 0) <> coalesce((v_exp ->> e.emp)::bigint, 0) THEN
        RETURN QUERY SELECT 2, 'OLD ENTRY'::text, l.service_name, l.log_no::text, l.service_date, l.branch_name,
          (SELECT full_name FROM public.employees WHERE id = e.emp::uuid),
          '₱' || to_char(coalesce((v_now ->> e.emp)::bigint, 0) / 100.0, 'FM999,999,990.00'),
          '₱' || to_char(coalesce((v_exp ->> e.emp)::bigint, 0) / 100.0, 'FM999,999,990.00'),
          CASE WHEN v_result LIKE 'NOT CHANGED%' THEN 0 ELSE coalesce((v_exp ->> e.emp)::bigint, 0) - coalesce((v_now ->> e.emp)::bigint, 0) END,
          v_result;
      END IF;
    END LOOP;
  END LOOP;

  -- 3. In the app, not on the final table: left as they are -------------------------------------------------------
  RETURN QUERY SELECT 3, 'NOT ON LIST'::text, sv.name, NULL::text, NULL::date, NULL::text, NULL::text,
    concat_ws(' · ', CASE WHEN sv.session_prices IS NOT NULL THEN cardinality(sv.session_prices) || ' sessions' END,
      'price ' || coalesce('₱' || to_char(sv.price_cents / 100.0, 'FM999,999,990.00'), 'none'),
      'commission ' || coalesce('₱' || to_char(sv.commission_cents / 100.0, 'FM999,999,990.00'), '5%'),
      CASE WHEN coalesce(sv.is_addon, false) THEN 'add-on' END),
    (SELECT count(*) FROM public.service_logs g WHERE g.service_id = sv.id AND g.state <> 'REJECTED') || ' past entries',
    NULL::bigint, 'LEFT AS IS: tell Claude to keep, rename or switch off'::text
  FROM public.services sv
  WHERE sv.organization_id = v_org AND sv.active AND NOT coalesce(sv.is_meds, false) AND NOT (sv.id = ANY (v_seen))
    AND NOT EXISTS (SELECT 1 FROM private.price_list_0110() pl WHERE private.svc_key_0110(pl.name) = private.svc_key_0110(sv.name))
  ORDER BY sv.name;

  -- 4. Past ₱0 entries of single-session services --------------------------------------------------------------
  RETURN QUERY SELECT 4, '₱0 SINGLE'::text, sv.name, NULL::text, max(g.service_date), NULL::text, NULL::text,
    count(*) || ' entries paid ₱0', 'from ' || min(g.service_date)::text, NULL::bigint, 'NEEDS YOUR CALL: which package were these?'::text
  FROM public.service_logs g JOIN public.services sv ON sv.id = g.service_id
  WHERE g.organization_id = v_org AND g.state <> 'REJECTED' AND g.amount_paid_cents = 0 AND coalesce(g.visit_kind, 'PAID') = 'PAID'
    AND NOT coalesce(sv.is_meds, false) AND coalesce(cardinality(sv.session_prices), 0) = 0 AND coalesce(sv.price_cents, 0) > 0
  GROUP BY sv.name ORDER BY sv.name;
END $$;
REVOKE ALL ON FUNCTION private.apply_price_list_0110(boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.price_list_0110() FROM PUBLIC, anon, authenticated;

-- Run it. One line per change; old entries show each person's commission before and after, then a TOTAL per person.
-- To only look first, change true to false on the next line: nothing is saved then.
WITH r AS (SELECT * FROM private.apply_price_list_0110(true))
SELECT part, service, sl_no, service_date AS date, branch, staff, before_txt AS before, after_txt AS after,
       (change_cents / 100.0)::numeric(12,2) AS commission_change, result
FROM (
  SELECT r.*, 0 AS sub FROM r
  UNION ALL
  SELECT 2, 'OLD ENTRY', 'TOTAL for ' || coalesce(staff, '(no one)'), NULL, NULL, NULL, staff, NULL, NULL, sum(change_cents), 'TOTAL', 1
  FROM r WHERE ord = 2 GROUP BY staff
) z
ORDER BY ord, sub, staff NULLS FIRST, date, sl_no, service;
