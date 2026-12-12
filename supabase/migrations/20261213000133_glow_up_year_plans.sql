-- ============================================================================
-- Hermosa OS update-0133: Glow Up Year plans updated: free Signature Facials 4 / 6 / 12 by price, higher package commission rates (CHRIS, Dec 13 2026, v1.19.2)
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
-- Paste this whole file into a New query, then Run. The result table lists every plan and item.
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regprocedure('private.glow_up_setup_0133(boolean)') IS NULL THEN 'NOT RUN YET: run update-0133' WHEN (SELECT count(*) FROM public.promos WHERE title LIKE 'Glow Up Year: %' AND state = 'APPROVED' AND parts::text LIKE '%"glow"%') < 9 THEN 'NOT RUN YET (or plans changed): run update-0133' ELSE 'ALREADY RUN: tick the box on your To-Do' END AS result;
--
-- Anyone already on a plan? (their sessions follow the new plan once this runs):
--   SELECT p.title, c.client, c.start_on FROM public.promo_clients c JOIN public.promos p ON p.id = c.promo_id WHERE p.title LIKE 'Glow Up Year: %' ORDER BY c.start_on;
--
-- Want to look first without saving anything? Change glow_up_setup_0133(true) at the very bottom to (false) and Run.
-- Running it again is harmless: it brings the plans in line with the list below (used to load a changed plan).
--
-- What it does:
--   * Each Glow Up Year plan becomes a running promo program (like the update-0087 programs): a payment item
--     ("Glow Up Year: <plan> · payment", paid in full, no commission) plus one ₱0 item per service in the plan, each
--     paying that service's regular or package commission per session (CHRIS Dec 11), split 60/40 when assisted.
--   * Each item carries its fixed weeks (week 1 = first visit), so the app makes the client's safe schedule, clinic
--     copy, session card and safety checklist the moment the payment is logged with "New client".
--   * A plan that changes later: run the new file; sessions already logged are kept, items no longer in a plan are
--     switched off (never deleted).
-- ============================================================================

BEGIN;

-- The plans (generated from the approved A4 schedules; amounts in centavos).
CREATE OR REPLACE FUNCTION private.glow_up_plans_0133() RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = '' AS $plans$ SELECT $json$[{"key":"A-39990","letter":"A","track":"Lift & V-Line","tier":"Essential","price":3999000,"value":4500000,"parts":[{"code":"VL","name":"Ultra V Lift","sessions":1,"commission":50000,"unit":1000000,"base":"Ultra VLift","weeks":[1]},{"code":"M20","name":"Mono thread lift (20 threads)","sessions":2,"commission":30000,"unit":600000,"base":"Additional Mono Thread (20pcs)","weeks":[21,45]},{"code":"HF","name":"HIFU Face & Neck","sessions":2,"commission":20000,"unit":400000,"base":"Hifu Face and Neck","weeks":[25,49]},{"code":"FAC","name":"Glass Skin Hydrafacial","sessions":12,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[3,7,11,15,19,23,27,31,35,39,43,47]},{"code":"SIG","name":"FREE Signature Facial","sessions":4,"commission":4166,"unit":0,"base":"Signature facial","weeks":[8,18,34,42]},{"code":"BDAY","name":"Birthday Glass Skin Hydrafacial","sessions":1,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[]}]},{"key":"A-49990","letter":"A","track":"Lift & V-Line","tier":"Signature","price":4999000,"value":5746154,"parts":[{"code":"VL","name":"Ultra V Lift","sessions":1,"commission":50000,"unit":1000000,"base":"Ultra VLift","weeks":[1]},{"code":"M20","name":"Mono thread lift (20 threads)","sessions":2,"commission":30000,"unit":600000,"base":"Additional Mono Thread (20pcs)","weeks":[21,45]},{"code":"HF","name":"HIFU Face & Neck","sessions":2,"commission":20000,"unit":400000,"base":"Hifu Face and Neck","weeks":[25,49]},{"code":"JAW","name":"Jawtox","sessions":1,"commission":45000,"unit":900000,"base":"Jawtox","weeks":[29]},{"code":"VC","name":"V-Contour","sessions":3,"commission":6250,"unit":115385,"base":"VContour","weeks":[17,33,51]},{"code":"FAC","name":"Glass Skin Hydrafacial","sessions":12,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[3,7,11,15,19,23,27,31,35,39,43,47]},{"code":"SIG","name":"FREE Signature Facial","sessions":6,"commission":4166,"unit":0,"base":"Signature facial","weeks":[5,14,36,40]},{"code":"BDAY","name":"Birthday Glass Skin Hydrafacial","sessions":1,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[]}]},{"key":"A-59990","letter":"A","track":"Lift & V-Line","tier":"Ultimate","price":5999000,"value":7030769,"parts":[{"code":"VL","name":"Ultra V Lift","sessions":1,"commission":50000,"unit":1000000,"base":"Ultra VLift","weeks":[1]},{"code":"M30","name":"Mono thread lift (30 threads)","sessions":2,"commission":42500,"unit":850000,"base":"Additional Mono Thread (30pcs)","weeks":[21,45]},{"code":"HF","name":"HIFU Face & Neck","sessions":2,"commission":20000,"unit":400000,"base":"Hifu Face and Neck","weeks":[25,49]},{"code":"JAW","name":"Jawtox","sessions":2,"commission":45000,"unit":900000,"base":"Jawtox","weeks":[17,41]},{"code":"VC","name":"V-Contour","sessions":2,"commission":6250,"unit":115385,"base":"VContour","weeks":[29,51]},{"code":"FAC","name":"Glass Skin Hydrafacial","sessions":12,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[3,7,11,15,19,23,27,31,35,39,43,47]},{"code":"SIG","name":"FREE Signature Facial","sessions":12,"commission":4166,"unit":0,"base":"Signature facial","weeks":[4,8,12,32,36]},{"code":"BDAY","name":"Birthday Glass Skin Hydrafacial","sessions":1,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[]}]},{"key":"B-39990","letter":"B","track":"Skin Glow","tier":"Essential","price":3999000,"value":4500000,"parts":[{"code":"FAC","name":"Glass Skin Hydrafacial","sessions":6,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[6,15,24,32,41,50]},{"code":"LQ","name":"Lux Queen drip","sessions":24,"commission":12000,"unit":153846,"base":"Lux Queen Single Session","weeks":[1,3,5,7,9,11,13,15,17,19,21,23,25,27,29,31,33,35,37,39,41,43,45,47]},{"code":"SIG","name":"FREE Signature Facial","sessions":4,"commission":4166,"unit":0,"base":"Signature facial","weeks":[8,20,34,46]},{"code":"BDAY","name":"Birthday Glass Skin Hydrafacial","sessions":1,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[]}]},{"key":"B-49990","letter":"B","track":"Skin Glow","tier":"Signature","price":4999000,"value":5792308,"parts":[{"code":"M20","name":"Mono thread lift (20 threads)","sessions":1,"commission":30000,"unit":600000,"base":"Additional Mono Thread (20pcs)","weeks":[21]},{"code":"FAC","name":"Glass Skin Hydrafacial","sessions":12,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[3,7,11,15,19,23,27,31,35,39,43,47]},{"code":"LQ","name":"Lux Queen drip","sessions":24,"commission":12000,"unit":153846,"base":"Lux Queen Single Session","weeks":[1,3,5,7,9,11,13,15,17,19,21,23,25,27,29,31,33,35,37,39,41,43,45,47]},{"code":"SIG","name":"FREE Signature Facial","sessions":6,"commission":4166,"unit":0,"base":"Signature facial","weeks":[5,14,24,30,40,49]},{"code":"BDAY","name":"Birthday Glass Skin Hydrafacial","sessions":1,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[]}]},{"key":"B-59990","letter":"B","track":"Skin Glow","tier":"Ultimate","price":5999000,"value":7023077,"parts":[{"code":"M20","name":"Mono thread lift (20 threads)","sessions":1,"commission":30000,"unit":600000,"base":"Additional Mono Thread (20pcs)","weeks":[21]},{"code":"FAC","name":"Glass Skin Hydrafacial","sessions":12,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[3,7,11,15,19,23,27,31,35,39,43,47]},{"code":"LQ","name":"Lux Queen drip","sessions":32,"commission":12000,"unit":153846,"base":"Lux Queen Single Session","weeks":[1,2,3,4,5,6,7,8,9,10,11,12,14,16,18,20,22,24,26,28,30,32,34,36,38,40,42,44,46,48,50,52]},{"code":"SIG","name":"FREE Signature Facial","sessions":12,"commission":4166,"unit":0,"base":"Signature facial","weeks":[2,8,12,16,24,28,32,36,40,44,48,51]},{"code":"BDAY","name":"Birthday Glass Skin Hydrafacial","sessions":1,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[]}]},{"key":"C-39990","letter":"C","track":"Body Sculpt","tier":"Essential","price":3999000,"value":4607692,"parts":[{"code":"BAR1","name":"Barbie Arms 1st dose","sessions":2,"commission":30000,"unit":266667,"base":"Barbie Arms Trio","weeks":[1,27]},{"code":"BAR2","name":"Barbie Arms 2nd dose","sessions":2,"commission":5000,"unit":266667,"base":"Barbie Arms Trio 2nd dose","weeks":[3,29]},{"code":"BAR3","name":"Barbie Arms 3rd dose","sessions":2,"commission":5000,"unit":266666,"base":"Barbie Arms Trio 3rd dose","weeks":[5,31]},{"code":"HB","name":"HIFU Arms","sessions":2,"commission":25000,"unit":500000,"base":"Hifu Arms","weeks":[9,40]},{"code":"MESO","name":"Mesolipo Tummy","sessions":6,"commission":11250,"unit":200000,"base":"Mesolipo Arms/Tummy/Love Handle/ Backfat","weeks":[13,15,17,19,21,23]},{"code":"RFB","name":"RF Body","sessions":6,"commission":6250,"unit":115385,"base":"RF Body Single Session","weeks":[10,18,25,35,44,52]},{"code":"SIG","name":"FREE Signature Facial","sessions":4,"commission":4166,"unit":0,"base":"Signature facial","weeks":[8,20,34,46]},{"code":"BDAY","name":"Birthday Glass Skin Hydrafacial","sessions":1,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[]}]},{"key":"C-49990","letter":"C","track":"Body Sculpt","tier":"Signature","price":4999000,"value":5869231,"parts":[{"code":"BAR1","name":"Barbie Arms 1st dose","sessions":2,"commission":30000,"unit":266667,"base":"Barbie Arms Trio","weeks":[1,27]},{"code":"BAR2","name":"Barbie Arms 2nd dose","sessions":2,"commission":5000,"unit":266667,"base":"Barbie Arms Trio 2nd dose","weeks":[3,29]},{"code":"BAR3","name":"Barbie Arms 3rd dose","sessions":2,"commission":5000,"unit":266666,"base":"Barbie Arms Trio 3rd dose","weeks":[5,31]},{"code":"SHO","name":"Barbie Shoulder","sessions":1,"commission":40000,"unit":800000,"base":"Barbie Shoulder","weeks":[44]},{"code":"HB","name":"HIFU Arms","sessions":2,"commission":25000,"unit":500000,"base":"Hifu Arms","weeks":[9,40]},{"code":"MESO","name":"Mesolipo Tummy","sessions":6,"commission":11250,"unit":200000,"base":"Mesolipo Arms/Tummy/Love Handle/ Backfat","weeks":[13,15,17,19,21,23]},{"code":"RFB","name":"RF Body","sessions":10,"commission":6250,"unit":115385,"base":"RF Body Single Session","weeks":[8,12,18,22,25,33,37,42,47,52]},{"code":"SIG","name":"FREE Signature Facial","sessions":6,"commission":4166,"unit":0,"base":"Signature facial","weeks":[5,14,23,31,40,49]},{"code":"BDAY","name":"Birthday Glass Skin Hydrafacial","sessions":1,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[]}]},{"key":"C-59990","letter":"C","track":"Body Sculpt","tier":"Ultimate","price":5999000,"value":6984615,"parts":[{"code":"BAR1","name":"Barbie Arms 1st dose","sessions":2,"commission":30000,"unit":266667,"base":"Barbie Arms Trio","weeks":[1,27]},{"code":"BAR2","name":"Barbie Arms 2nd dose","sessions":2,"commission":5000,"unit":266667,"base":"Barbie Arms Trio 2nd dose","weeks":[3,29]},{"code":"BAR3","name":"Barbie Arms 3rd dose","sessions":2,"commission":5000,"unit":266666,"base":"Barbie Arms Trio 3rd dose","weeks":[5,31]},{"code":"SHO","name":"Barbie Shoulder","sessions":1,"commission":40000,"unit":800000,"base":"Barbie Shoulder","weeks":[44]},{"code":"HB","name":"HIFU Arms","sessions":3,"commission":25000,"unit":500000,"base":"Hifu Arms","weeks":[9,25,40]},{"code":"MESO","name":"Mesolipo Tummy","sessions":6,"commission":11250,"unit":200000,"base":"Mesolipo Arms/Tummy/Love Handle/ Backfat","weeks":[13,15,17,19,21,23]},{"code":"RFB","name":"RF Body","sessions":12,"commission":6250,"unit":115385,"base":"RF Body Single Session","weeks":[8,12,16,20,24,33,35,37,39,42,48,52]},{"code":"BR","name":"Brilliant drip","sessions":5,"commission":4000,"unit":76923,"base":"Brilliant Single Session","weeks":[2,4,6,8,10]},{"code":"SIG","name":"FREE Signature Facial","sessions":12,"commission":4166,"unit":0,"base":"Signature facial","weeks":[3,8,12,16,20,25,29,34,38,42,46,51]},{"code":"BDAY","name":"Birthday Glass Skin Hydrafacial","sessions":1,"commission":6250,"unit":115385,"base":"Glass Skin Hydrafacial","weeks":[]}]}]$json$::jsonb $plans$;

CREATE OR REPLACE FUNCTION private.glow_up_setup_0133(p_apply boolean)
RETURNS TABLE (plan text, item text, sessions integer, commission text, result text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_org uuid; v_owner uuid; pl jsonb; pt jsonb; v_title text; v_promo uuid; v_pay uuid; v_svc uuid; v_base uuid; v_name text;
  v_parts jsonb; v_items jsonb; v_ids uuid[]; v_sessions integer; v_new boolean; v_had boolean;
  peso constant text := 'FM999,999,990.00';
BEGIN
  SELECT og.id, (SELECT g.user_id FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id
                 WHERE u.organization_id = og.id AND g.role_code = 'OWNER' AND g.revoked_at IS NULL ORDER BY g.created_at LIMIT 1)
    INTO v_org, v_owner
  FROM public.organizations og
  WHERE EXISTS (SELECT 1 FROM public.services sv WHERE sv.organization_id = og.id)
  ORDER BY og.created_at LIMIT 1;
  IF v_org IS NULL OR v_owner IS NULL THEN RETURN; END IF; -- empty database (test app set-up): nothing to do

  FOR pl IN SELECT * FROM jsonb_array_elements(private.glow_up_plans_0133()) LOOP
    v_title := 'Glow Up Year: ' || (pl ->> 'track') || ' ' || (pl ->> 'tier');
    SELECT id, pay_service_id INTO v_promo, v_pay FROM public.promos WHERE organization_id = v_org AND title = v_title ORDER BY created_at LIMIT 1;
    v_new := v_promo IS NULL;
    v_parts := '[]'::jsonb; v_items := '[]'::jsonb; v_ids := '{}'; v_sessions := 0;

    -- Payment line: the plan price, paid in full, no commission.
    IF v_pay IS NULL THEN
      SELECT id INTO v_pay FROM public.services WHERE organization_id = v_org AND lower(btrim(name)) = lower(v_title || ' · payment');
    END IF;
    IF v_pay IS NULL AND p_apply THEN
      INSERT INTO public.services (organization_id, name, price_cents, commission_cents, created_by, updated_at)
      VALUES (v_org, v_title || ' · payment', NULL, 0, v_owner, now()) RETURNING id INTO v_pay;
    ELSIF v_pay IS NOT NULL AND p_apply THEN
      UPDATE public.services SET price_cents = NULL, commission_cents = 0, session_prices = NULL, active = true, updated_at = now() WHERE id = v_pay;
    END IF;
    RETURN QUERY SELECT v_title, 'payment'::text, NULL::integer, '₱' || to_char((pl ->> 'price')::bigint / 100.0, peso) || ' in full, no commission',
      CASE WHEN v_new THEN (CASE WHEN p_apply THEN 'ADDED' ELSE 'WOULD BE ADDED' END) ELSE 'KEPT' END;

    FOR pt IN SELECT * FROM jsonb_array_elements(pl -> 'parts') LOOP
      v_name := (pt ->> 'name') || ' · ' || v_title;
      SELECT id INTO v_svc FROM public.services WHERE organization_id = v_org AND lower(btrim(name)) = lower(v_name);
      v_had := v_svc IS NOT NULL;
      IF p_apply THEN
        IF v_svc IS NULL THEN
          INSERT INTO public.services (organization_id, name, price_cents, commission_cents, created_by, updated_at)
          VALUES (v_org, v_name, 0, (pt ->> 'commission')::bigint, v_owner, now()) RETURNING id INTO v_svc;
        ELSE
          UPDATE public.services SET price_cents = 0, commission_cents = (pt ->> 'commission')::bigint, session_prices = NULL, active = true, updated_at = now() WHERE id = v_svc;
        END IF;
      END IF;
      SELECT id INTO v_base FROM public.services WHERE organization_id = v_org AND lower(btrim(name)) = lower(pt ->> 'base') ORDER BY active DESC LIMIT 1;
      v_ids := v_ids || v_svc;
      v_sessions := v_sessions + (pt ->> 'sessions')::integer;
      v_parts := v_parts || jsonb_build_object('service_id', v_svc, 'base_id', v_base, 'name', pt ->> 'name', 'sessions', (pt ->> 'sessions')::integer,
        'unit_cents', (pt ->> 'unit')::bigint, 'commission_cents', (pt ->> 'commission')::bigint, 'glow', pl ->> 'key', 'code', pt ->> 'code', 'weeks', pt -> 'weeks');
      IF (pt ->> 'code') NOT IN ('BAR2', 'BAR3') AND jsonb_array_length(v_items) < 8 THEN
        v_items := v_items || jsonb_build_object('service_id', v_base, 'name', regexp_replace(pt ->> 'name', ' 1st dose$', ''),
          'paid', CASE WHEN (pt ->> 'unit')::bigint > 0 THEN (pt ->> 'sessions')::integer ELSE 0 END,
          'free', CASE WHEN (pt ->> 'unit')::bigint > 0 THEN 0 ELSE (pt ->> 'sessions')::integer END, 'unit_cents', (pt ->> 'unit')::bigint);
      END IF;
      RETURN QUERY SELECT v_title, pt ->> 'name', (pt ->> 'sessions')::integer, '₱' || to_char((pt ->> 'commission')::bigint / 100.0, peso) || ' a session',
        CASE WHEN v_had THEN (CASE WHEN p_apply THEN 'UPDATED' ELSE 'WOULD BE UPDATED' END) ELSE (CASE WHEN p_apply THEN 'ADDED' ELSE 'WOULD BE ADDED' END) END;
    END LOOP;

    IF p_apply THEN
      IF v_new THEN
        INSERT INTO public.promos (organization_id, title, tagline, items, price_cents, value_cents, sessions, valid_months, source, state,
          created_by, approved_by, approved_at, parts, pay_service_id, service_id, pay_options)
        VALUES (v_org, v_title, 'Year plan, paid in full', v_items, (pl ->> 'price')::bigint, (pl ->> 'value')::bigint, v_sessions, 12, 'MANUAL', 'APPROVED',
          v_owner, v_owner, now(), v_parts, v_pay, v_pay, 'FULL') RETURNING id INTO v_promo;
      ELSE
        UPDATE public.promos SET items = v_items, price_cents = (pl ->> 'price')::bigint, value_cents = (pl ->> 'value')::bigint, sessions = v_sessions,
          valid_months = 12, state = 'APPROVED', parts = v_parts, pay_service_id = v_pay, service_id = v_pay, pay_options = 'FULL', max_payments = NULL,
          approved_at = coalesce(approved_at, now()), approved_by = coalesce(approved_by, v_owner), updated_at = now()
        WHERE id = v_promo;
      END IF;
      -- Items of this plan that are no longer in it: switched off (never deleted; logged sessions stay).
      UPDATE public.services SET active = false, updated_at = now()
      WHERE organization_id = v_org AND name LIKE '% · ' || v_title AND id <> ALL (v_ids) AND id <> v_pay AND active;
      PERFORM private.audit(NULL, 'GLOW_UP_PLAN_0133', 'promo', v_promo::text, NULL, jsonb_build_object('title', v_title, 'price_cents', pl -> 'price'));
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.glow_up_setup_0133(boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.glow_up_plans_0133() FROM PUBLIC, anon, authenticated;

COMMIT;

-- Run it. To only look first, change true to false on the next line: nothing is saved then.
SELECT * FROM private.glow_up_setup_0133(true);
