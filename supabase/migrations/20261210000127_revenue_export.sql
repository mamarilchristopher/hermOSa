-- update-0127 (v1.15.0, CHRIS Dec 10 2026): nightly export of daily sales per clinic branch to a Google Sheet, so his ad
-- dashboard (Eustaril Pulse) can work out ROAS per branch. "Read-only on sales data; no personal data in the export."
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   select case when exists (select 1 from pg_proc where proname = 'revenue_export_rows') then 'ALREADY RUN: tick the box on your To-Do' else 'NOT RUN YET: run the rest of this file' end as result;
--
-- What it does (reads sales, never changes them):
--   1. private.revenue_daily_rows(): one row per day per clinic branch (branches.kind = 'CLINIC'), zeros on quiet days.
--      From 2026-11-01: APPROVED + PAID Service log entries by service_date (basis 'service_log'), with the part tagged
--      as from an ad (service_log_sources = AD) and the part logged from a Facebook/Instagram booking.
--      2024-12-01 to 2026-10-31: the declared daily totals in historical_sales (basis 'historical').
--      Only dates, branch codes and peso amounts: no client, staff or entry details.
--   2. Every night at 02:00 Manila (pg_cron, 18:00 UTC) the database sends those rows up to yesterday to
--      hermosaos.com/api/exports/revenue (pg_net, signed with the same secret the app's phone notices use). The app writes
--      them to the Google Sheet with a Google service account. The app never gets a database key.
--   3. Owners can press "Sync now" on Business > Ads: same rows up to today, read under the owner's own sign-in.
--   4. Every run (nightly or Sync now) is logged, so the Ads page shows when the Sheet was last updated and whether it worked.
-- Safe to run more than once.

-- 1. The rows.
CREATE OR REPLACE FUNCTION private.revenue_daily_rows(p_org uuid, p_from date, p_to date)
RETURNS TABLE (day date, branch_code text, revenue numeric, paid_lines integer, ad_sourced_revenue numeric,
               fb_ig_booking_revenue numeric, basis text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH lim AS (
    SELECT greatest(coalesce(p_from, DATE '2024-12-01'), DATE '2024-12-01') AS d0, p_to AS d1, DATE '2026-11-01' AS cut
  ), days AS (
    SELECT g::date AS day FROM lim, generate_series(lim.d0, lim.d1, interval '1 day') g
  ), br AS (
    SELECT b.id, b.code FROM public.branches b WHERE b.organization_id = p_org AND b.kind = 'CLINIC'
  ), logs AS (
    SELECT l.branch_id, l.service_date AS day,
           sum(l.amount_paid_cents) AS rev,
           count(*) FILTER (WHERE l.merged_into IS NULL) AS n,
           coalesce(sum(l.amount_paid_cents) FILTER (WHERE src.source = 'AD'), 0) AS ad,
           coalesce(sum(l.amount_paid_cents) FILTER (WHERE bk.platform IN ('FACEBOOK','INSTAGRAM')), 0) AS fbig
    FROM lim, public.service_logs l
    LEFT JOIN public.service_log_sources src ON src.service_log_id = l.id
    LEFT JOIN public.bookings bk ON bk.id = l.booking_id
    WHERE l.organization_id = p_org AND l.state = 'APPROVED' AND l.visit_kind = 'PAID'
      AND l.service_date BETWEEN greatest(lim.d0, lim.cut) AND lim.d1
    GROUP BY l.branch_id, l.service_date
  ), hist AS (
    SELECT h.branch_id, h.posting_date AS day, sum(h.gross_cents) AS rev
    FROM lim, public.historical_sales h
    WHERE h.organization_id = p_org AND h.reversed_at IS NULL
      AND h.posting_date BETWEEN lim.d0 AND least(lim.d1, lim.cut - 1)
    GROUP BY h.branch_id, h.posting_date
  )
  SELECT d.day, b.code,
         round(CASE WHEN d.day >= lim.cut THEN coalesce(lg.rev, 0) ELSE coalesce(h.rev, 0) END / 100.0, 2),
         CASE WHEN d.day >= lim.cut THEN coalesce(lg.n, 0)::integer END,
         CASE WHEN d.day >= lim.cut THEN round(coalesce(lg.ad, 0) / 100.0, 2) END,
         CASE WHEN d.day >= lim.cut THEN round(coalesce(lg.fbig, 0) / 100.0, 2) END,
         CASE WHEN d.day >= lim.cut THEN 'service_log' ELSE 'historical' END
  FROM lim CROSS JOIN days d CROSS JOIN br b
  LEFT JOIN logs lg ON lg.branch_id = b.id AND lg.day = d.day
  LEFT JOIN hist h ON h.branch_id = b.id AND h.day = d.day
  ORDER BY d.day, coalesce(array_position(ARRAY['QC_MAIN','FAIRVIEW','STA_MARIA','MARIKINA'], b.code), 99), b.code
$$;
REVOKE ALL ON FUNCTION private.revenue_daily_rows(uuid, date, date) FROM PUBLIC, anon, authenticated;

-- The same rows as compact JSON arrays: [date, branch_code, revenue, paid_lines, ad_sourced_revenue, fb_ig_booking_revenue, basis].
CREATE OR REPLACE FUNCTION private.revenue_rows_json(p_org uuid, p_to date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_array(to_char(r.day, 'YYYY-MM-DD'), r.branch_code, r.revenue, r.paid_lines,
                                              r.ad_sourced_revenue, r.fb_ig_booking_revenue, r.basis)), '[]'::jsonb)
  FROM private.revenue_daily_rows(p_org, DATE '2024-12-01', p_to) r
$$;
REVOKE ALL ON FUNCTION private.revenue_rows_json(uuid, date) FROM PUBLIC, anon, authenticated;

-- 2. Run log.
CREATE TABLE IF NOT EXISTS private.revenue_export_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  kind text NOT NULL CHECK (kind IN ('NIGHTLY','MANUAL')),
  through date NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  started_by uuid REFERENCES public.app_users(id),
  finished_at timestamptz,
  ok boolean,
  row_count integer,
  note text CHECK (note IS NULL OR length(note) <= 300)
);
CREATE INDEX IF NOT EXISTS revenue_export_runs_recent ON private.revenue_export_runs (organization_id, started_at DESC);
REVOKE ALL ON private.revenue_export_runs FROM PUBLIC, anon, authenticated;

-- Where the nightly rows go: the app's address, taken from the phone-notice address (so the test app sends to itself).
INSERT INTO private.app_settings (key, value)
SELECT 'revenue_export_url', coalesce(
  (SELECT replace(value, '/api/push', '/api/exports/revenue') FROM private.app_settings WHERE key = 'push_url' AND value LIKE '%/api/push'),
  'https://hermosaos.com/api/exports/revenue')
ON CONFLICT (key) DO NOTHING;

-- 3. Sync now (owners, under their own sign-in): logs a run and returns the rows up to today.
CREATE OR REPLACE FUNCTION public.revenue_export_rows() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := private.current_user_id(); v_org uuid := private.current_org_id();
        v_today date := (now() AT TIME ZONE 'Asia/Manila')::date; v_run uuid;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF NOT private.has_role(ARRAY['OWNER'], NULL) THEN RETURN private.deny(NULL, 'revenue_export'); END IF;
  INSERT INTO private.revenue_export_runs (organization_id, kind, through, started_by)
  VALUES (v_org, 'MANUAL', v_today, v_user) RETURNING id INTO v_run;
  RETURN jsonb_build_object('ok', true, 'run', v_run, 'through', v_today, 'rows', private.revenue_rows_json(v_org, v_today));
END $$;
REVOKE ALL ON FUNCTION public.revenue_export_rows() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revenue_export_rows() TO authenticated;

-- The app reports how a run went: the nightly call with the shared secret, Sync now as the owner.
CREATE OR REPLACE FUNCTION public.revenue_export_report(p_run uuid, p_ok boolean, p_rows integer, p_note text, p_secret text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  IF NOT ((p_secret IS NOT NULL AND p_secret = (SELECT value FROM private.app_settings WHERE key = 'push_secret'))
          OR (private.current_user_id() IS NOT NULL AND private.has_role(ARRAY['OWNER'], NULL))) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN');
  END IF;
  UPDATE private.revenue_export_runs
  SET finished_at = now(), ok = coalesce(p_ok, false), row_count = p_rows, note = left(p_note, 300)
  WHERE id = p_run AND finished_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('ok', n = 1);
END $$;
REVOKE ALL ON FUNCTION public.revenue_export_report(uuid, boolean, integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.revenue_export_report(uuid, boolean, integer, text, text) TO anon, authenticated;

-- Owners: the last runs and whether the nightly job is scheduled.
CREATE OR REPLACE FUNCTION public.revenue_export_status() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_org uuid := private.current_org_id(); v_runs jsonb; v_sched boolean := false;
BEGIN
  IF NOT private.has_role(ARRAY['OWNER'], NULL) THEN RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN'); END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('kind', r.kind, 'through', r.through, 'started_at', r.started_at,
           'finished_at', r.finished_at, 'ok', r.ok, 'rows', r.row_count, 'note', r.note) ORDER BY r.started_at DESC), '[]'::jsonb)
  INTO v_runs
  FROM (SELECT * FROM private.revenue_export_runs WHERE organization_id = v_org ORDER BY started_at DESC LIMIT 5) r;
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM cron.job WHERE jobname = ''hermosa-revenue-export'' AND active)' INTO v_sched;
  END IF;
  RETURN jsonb_build_object('ok', true, 'scheduled', v_sched, 'runs', v_runs);
END $$;
REVOKE ALL ON FUNCTION public.revenue_export_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revenue_export_status() TO authenticated;

-- 4. The nightly send (run by pg_cron): rows up to yesterday, to the app, with the shared secret.
CREATE OR REPLACE FUNCTION private.revenue_export_nightly() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o record; v_run uuid; v_to date := (now() AT TIME ZONE 'Asia/Manila')::date - 1;
        v_url text; v_secret text;
BEGIN
  SELECT value INTO v_url FROM private.app_settings WHERE key = 'revenue_export_url';
  SELECT value INTO v_secret FROM private.app_settings WHERE key = 'push_secret';
  FOR o IN SELECT id FROM public.organizations LOOP
    INSERT INTO private.revenue_export_runs (organization_id, kind, through) VALUES (o.id, 'NIGHTLY', v_to) RETURNING id INTO v_run;
    IF to_regnamespace('net') IS NULL OR v_url IS NULL OR v_secret IS NULL THEN
      UPDATE private.revenue_export_runs SET finished_at = now(), ok = false, note = 'Database cannot call the app (pg_net or settings missing).' WHERE id = v_run;
      CONTINUE;
    END IF;
    EXECUTE 'SELECT net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 60000)'
    USING v_url,
      jsonb_build_object('run', v_run, 'through', v_to, 'rows', private.revenue_rows_json(o.id, v_to)),
      jsonb_build_object('Content-Type', 'application/json', 'X-Push-Secret', v_secret);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION private.revenue_export_nightly() FROM PUBLIC, anon, authenticated;

-- 5. Schedule it: 18:00 UTC = 02:00 Manila. Scheduling the same name again just updates it.
DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
    EXECUTE $s$SELECT cron.schedule('hermosa-revenue-export', '0 18 * * *', 'SELECT private.revenue_export_nightly()')$s$;
  ELSE
    RAISE NOTICE 'pg_cron is not available here: the nightly run is not scheduled (Sync now still works).';
  END IF;
END $cron$;

SELECT 'update-0127 is installed' AS result,
       CASE WHEN to_regclass('cron.job') IS NOT NULL THEN 'nightly 2:00 AM run scheduled' ELSE 'nightly run NOT scheduled (no pg_cron)' END AS nightly;
