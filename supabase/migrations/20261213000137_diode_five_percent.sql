-- ============================================================================
-- Hermosa OS update-0137: Diode Full Legs and Diode Bikini Line commission down to 5% (CHRIS, Dec 13 2026)
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
-- CHRIS: "take these down to 5%. nothing else changes."
--   Diode Full Legs    ₱1,999   set ₱200 (10%)  ->  5% of what was paid (₱99.95 at full price; ₱59.97 / ₱39.98 if assisted)
--   Diode Bikini Line  ₱1,999   set ₱200 (10%)  ->  5% of what was paid
-- Only these two single-session items change. Their 10+3 / 5+1 packages, every other service, entries already logged
-- and payslips are NOT touched: only entries saved after this runs pay 5%.
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN (SELECT count(*) FROM public.services WHERE lower(btrim(name)) IN ('diode full legs','diode bikini line') AND commission_cents IS NOT NULL) = 0 THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
--
-- Running it twice is harmless. Undo: update-0137-undo.sql (Library).
-- ============================================================================
UPDATE public.services SET commission_cents = NULL, updated_at = now()
WHERE lower(btrim(name)) IN ('diode full legs', 'diode bikini line') AND commission_cents IS NOT NULL;

SELECT name, price_cents / 100.0 AS price, coalesce(to_char(commission_cents / 100.0, 'FM999,990.00'), '5% of paid') AS commission, active,
       'update-0137 is installed' AS result
FROM public.services WHERE lower(btrim(name)) IN ('diode full legs', 'diode bikini line') ORDER BY name;
