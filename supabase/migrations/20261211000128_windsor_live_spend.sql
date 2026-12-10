-- update-0128 (v1.16.0, CHRIS Dec 11 2026): Meta ad spend and ROAS come only from live Windsor.ai data.
-- "Have the Hermosa server pull spend directly from the Windsor.ai API ... every few hours ... Re-pull ALL history from
-- Windsor (Jan 2025 to today) and rebuild ads_feed.meta_ads_daily and ad_spend_monthly from it ... Show me old vs new
-- monthly totals before replacing. Keep the branch mapping by Facebook page (actor_id) and the service keywords as they
-- are now. Remove or lock the manual monthly entry on Business > Ads once live data covers it."
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   select case when exists (select 1 from pg_proc where proname = 'ads_sync_status') then 'ALREADY RUN: tick the box on your To-Do' else 'NOT RUN YET: run the rest of this file' end as result;
--
-- What it does:
--   1. Every 3 hours (pg_cron) the database asks the app (pg_net, signed with the phone-notice secret) to pull the last
--      10 days of Meta ads from Windsor (35 days on the 2:00 AM run, for Meta's late corrections). The app holds the
--      Windsor key (Cloudflare secret WINDSOR_API_KEY) and sends the rows back here; those days are replaced.
--   2. Only ads that ran on the 4 Hermosa Facebook pages are kept (branch = page), from any ad account. Hiring ads are
--      left out, as before. Service = the same Hiko/Gluta/Other name keywords as the app.
--   3. Owners press "Rebuild from Windsor" on Business > Ads: Jan 2025 to today goes into a holding table and the page
--      shows the app's monthly totals next to Windsor's. Nothing changes until the owner presses "Replace". Replace keeps
--      a backup of the old numbers (undo file restores them), loads Windsor's rows, rebuilds the monthly totals from them,
--      and from then on the monthly totals follow the live feed and can no longer be typed in.
--   4. The old Windsor database login (windsor_writer) is no longer needed and is removed.
-- Reads nothing personal. Safe to run more than once.

-- 1. Rules shared with the app (src/lib/adsAdvisor.ts PAGES + serviceOfAd).
CREATE OR REPLACE FUNCTION private.ads_pages() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT '{"103117851723422":"QC_MAIN","101404945363588":"FAIRVIEW","112393681804031":"STA_MARIA","257589974108824":"MARIKINA"}'::jsonb
$$;
CREATE OR REPLACE FUNCTION private.ads_service(p_campaign text, p_adset text, p_ad text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN lower(coalesce(p_campaign, '') || ' | ' || coalesce(p_adset, '') || ' | ' || coalesce(p_ad, '')) ~ 'drip|gluta|lux|glow|non-?\s?invasive' THEN 'GLUTA'
    WHEN lower(coalesce(p_campaign, '') || ' | ' || coalesce(p_adset, '') || ' | ' || coalesce(p_ad, '')) ~ 'hiko|nose|contour|vid\+pic|trending|worth it|failed' THEN 'HIKO'
    ELSE 'OTHER' END
$$;
CREATE OR REPLACE FUNCTION private.ads_is_hiring(p_campaign text, p_adset text, p_ad text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT (coalesce(p_campaign, '') || ' | ' || coalesce(p_adset, '') || ' | ' || coalesce(p_ad, '')) ~* 'hiring'
$$;
CREATE OR REPLACE FUNCTION private.ads_num(p text) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p ~ '^-?\d+(\.\d+)?([eE][-+]?\d+)?$' THEN p::numeric END
$$;
REVOKE ALL ON FUNCTION private.ads_pages(), private.ads_service(text, text, text), private.ads_is_hiring(text, text, text),
  private.ads_num(text) FROM PUBLIC, anon, authenticated;

-- 2. Run log, holding table for Rebuild, backups for undo.
CREATE TABLE IF NOT EXISTS private.ads_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  kind text NOT NULL CHECK (kind IN ('SCHEDULED','MANUAL','REBUILD')),
  date_from date NOT NULL,
  date_to date NOT NULL CHECK (date_to >= date_from),
  started_at timestamptz NOT NULL DEFAULT now(),
  started_by uuid REFERENCES public.app_users(id),
  finished_at timestamptz,
  ok boolean,
  row_count integer,
  replaced_at timestamptz,
  note text CHECK (note IS NULL OR length(note) <= 300)
);
CREATE INDEX IF NOT EXISTS ads_sync_runs_recent ON private.ads_sync_runs (organization_id, started_at DESC);
REVOKE ALL ON private.ads_sync_runs FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS ads_feed.meta_ads_stage (LIKE ads_feed.meta_ads_daily INCLUDING DEFAULTS);
ALTER TABLE ads_feed.meta_ads_stage ADD COLUMN IF NOT EXISTS run_id uuid;
CREATE INDEX IF NOT EXISTS meta_ads_stage_run ON ads_feed.meta_ads_stage (run_id, date);
REVOKE ALL ON ads_feed.meta_ads_stage FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.ad_spend_monthly_backup_0128 (LIKE public.ad_spend_monthly INCLUDING DEFAULTS);
CREATE TABLE IF NOT EXISTS private.meta_ads_daily_backup_0128 (LIKE ads_feed.meta_ads_daily INCLUDING DEFAULTS);
REVOKE ALL ON private.ad_spend_monthly_backup_0128, private.meta_ads_daily_backup_0128 FROM PUBLIC, anon, authenticated;

-- Where the 3-hourly pings go: the app's address, taken from the phone-notice address (so the test app calls itself).
INSERT INTO private.app_settings (key, value)
SELECT 'ads_sync_url', coalesce(
  (SELECT replace(value, '/api/push', '/api/ads/windsor-sync') FROM private.app_settings WHERE key = 'push_url' AND value LIKE '%/api/push'),
  'https://hermosaos.com/api/ads/windsor-sync')
ON CONFLICT (key) DO NOTHING;

-- 3. Monthly totals from the daily feed: one row per month, branch (by page) and service. Hiring ads left out.
CREATE OR REPLACE FUNCTION private.ads_rebuild_monthly(p_org uuid, p_from date, p_to date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE m0 date := date_trunc('month', p_from)::date; m1 date := date_trunc('month', p_to)::date; n integer;
        v_month_now date := date_trunc('month', (now() AT TIME ZONE 'Asia/Manila')::date)::date;
BEGIN
  DELETE FROM public.ad_spend_monthly WHERE organization_id = p_org AND month BETWEEN m0 AND m1;
  INSERT INTO public.ad_spend_monthly (organization_id, month, branch_id, service, spend_cents, messages, through, updated_at)
  SELECT p_org, t.month, b.id, t.service, round(t.spend * 100)::bigint, t.msgs::integer,
         CASE WHEN t.month = v_month_now THEN t.last_day END, now()
  FROM (
    SELECT date_trunc('month', l.date)::date AS month, private.ads_pages() ->> l.actor_id AS code,
           private.ads_service(l.campaign, l.adset_name, l.ad_name) AS service,
           sum(coalesce(l.spend, 0)) AS spend,
           sum(coalesce(l.actions_onsite_conversion_messaging_conversation_started_7d, 0)) AS msgs,
           max(l.date) AS last_day
    FROM (SELECT DISTINCT ON (d.date, d.ad_id) d.*
          FROM ads_feed.meta_ads_daily d
          WHERE d.date >= m0 AND d.date < (m1 + interval '1 month')::date AND d.ad_id IS NOT NULL
            AND private.ads_pages() ? d.actor_id AND NOT private.ads_is_hiring(d.campaign, d.adset_name, d.ad_name)
          ORDER BY d.date, d.ad_id, d._loaded_at DESC) l
    GROUP BY 1, 2, 3
  ) t
  JOIN public.branches b ON b.organization_id = p_org AND b.code = t.code AND b.kind = 'CLINIC'
  WHERE t.spend > 0 OR t.msgs > 0;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION private.ads_rebuild_monthly(uuid, date, date) FROM PUBLIC, anon, authenticated;

-- Who may write: the app's scheduled call (shared secret) or an owner under their own sign-in.
CREATE OR REPLACE FUNCTION private.ads_sync_allowed(p_secret text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (p_secret IS NOT NULL AND p_secret = (SELECT value FROM private.app_settings WHERE key = 'push_secret'))
      OR (private.current_user_id() IS NOT NULL AND private.has_role(ARRAY['OWNER'], NULL))
$$;
REVOKE ALL ON FUNCTION private.ads_sync_allowed(text) FROM PUBLIC, anon, authenticated;

-- 4. Owners start a Sync now (last days, straight into the feed) or a Rebuild (into the holding table).
CREATE OR REPLACE FUNCTION public.ads_sync_start(p_kind text, p_from date, p_to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := private.current_user_id(); v_org uuid := private.current_org_id(); v_run uuid;
        v_today date := (now() AT TIME ZONE 'Asia/Manila')::date;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF NOT private.has_role(ARRAY['OWNER'], NULL) THEN RETURN private.deny(NULL, 'ads_sync'); END IF;
  IF p_kind NOT IN ('MANUAL','REBUILD') OR p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_from < DATE '2024-01-01'
     OR p_to > v_today + 1 OR (p_kind = 'MANUAL' AND p_to - p_from > 62) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST');
  END IF;
  IF p_kind = 'MANUAL' AND (SELECT value FROM private.app_settings WHERE key = 'ads_feed_live_from') IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_LIVE');
  END IF;
  IF p_kind = 'REBUILD' THEN DELETE FROM ads_feed.meta_ads_stage; END IF;
  INSERT INTO private.ads_sync_runs (organization_id, kind, date_from, date_to, started_by)
  VALUES (v_org, p_kind, p_from, p_to, v_user) RETURNING id INTO v_run;
  RETURN jsonb_build_object('ok', true, 'run', v_run);
END $$;
REVOKE ALL ON FUNCTION public.ads_sync_start(text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ads_sync_start(text, date, date) TO authenticated;

-- The app hands over Windsor's rows for p_from..p_to (at most 62 days a call). Windsor field names as keys.
-- Live runs replace those days in the feed (and the months' totals once the feed is live); Rebuild fills the holding table.
CREATE OR REPLACE FUNCTION public.ads_feed_ingest(p_run uuid, p_from date, p_to date, p_rows jsonb, p_secret text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; n integer; v_live date; v_old numeric;
BEGIN
  IF NOT private.ads_sync_allowed(p_secret) THEN RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN'); END IF;
  SELECT * INTO r FROM private.ads_sync_runs WHERE id = p_run;
  IF r.id IS NULL OR r.finished_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_RUN'); END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 62 OR p_from < r.date_from OR p_to > r.date_to
     OR p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 30000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST');
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) e
             WHERE jsonb_typeof(e) <> 'object' OR coalesce(e ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_ROW');
  END IF;

  IF r.kind = 'REBUILD' THEN
    DELETE FROM ads_feed.meta_ads_stage WHERE run_id = p_run AND date BETWEEN p_from AND p_to;
  ELSE
    -- An empty answer for days that had spend is more likely a Windsor hiccup than real: keep what's there.
    IF jsonb_array_length(p_rows) = 0 THEN
      SELECT coalesce(sum(spend), 0) INTO v_old FROM ads_feed.meta_ads_daily WHERE date BETWEEN p_from AND p_to;
      IF v_old > 0 THEN RETURN jsonb_build_object('ok', false, 'error', 'EMPTY'); END IF;
    END IF;
    DELETE FROM ads_feed.meta_ads_daily WHERE date BETWEEN p_from AND p_to;
  END IF;

  WITH src AS (
    SELECT e FROM jsonb_array_elements(p_rows) e
    WHERE (e ->> 'date')::date BETWEEN p_from AND p_to AND nullif(e ->> 'ad_id', '') IS NOT NULL
      AND private.ads_pages() ? (e ->> 'actor_id') AND NOT private.ads_is_hiring(e ->> 'campaign', e ->> 'adset_name', e ->> 'ad_name')
  ), vals AS (
    SELECT (e ->> 'date')::date AS date, left(e ->> 'account_id', 40) AS account_id, left(e ->> 'account_name', 200) AS account_name,
           e ->> 'actor_id' AS actor_id, left(e ->> 'campaign_id', 40) AS campaign_id, left(e ->> 'campaign', 300) AS campaign,
           left(e ->> 'adset_id', 40) AS adset_id, left(e ->> 'adset_name', 300) AS adset_name, left(e ->> 'ad_id', 40) AS ad_id,
           left(e ->> 'ad_name', 300) AS ad_name, private.ads_num(e ->> 'spend') AS spend, private.ads_num(e ->> 'impressions') AS impressions,
           private.ads_num(e ->> 'reach') AS reach, private.ads_num(e ->> 'frequency') AS frequency, private.ads_num(e ->> 'clicks') AS clicks,
           private.ads_num(e ->> 'actions_onsite_conversion_messaging_conversation_started_7d') AS msgs,
           private.ads_num(e ->> 'adset_daily_budget') AS sb, private.ads_num(e ->> 'campaign_daily_budget') AS cb,
           left(e ->> 'adset_effective_status', 40) AS ss, left(e ->> 'ad_effective_status', 40) AS ast,
           left(CASE WHEN jsonb_typeof(e -> 'adset_targeting') IN ('object','array') THEN (e -> 'adset_targeting')::text ELSE e ->> 'adset_targeting' END, 20000) AS tg
    FROM src
  ), ins_stage AS (
    INSERT INTO ads_feed.meta_ads_stage (date, account_id, account_name, actor_id, campaign_id, campaign, adset_id, adset_name, ad_id, ad_name,
      spend, impressions, reach, frequency, clicks, actions_onsite_conversion_messaging_conversation_started_7d, adset_daily_budget,
      campaign_daily_budget, adset_effective_status, ad_effective_status, adset_targeting, _source, run_id)
    SELECT date, account_id, account_name, actor_id, campaign_id, campaign, adset_id, adset_name, ad_id, ad_name, spend, impressions, reach,
           frequency, clicks, msgs, sb, cb, ss, ast, tg, 'windsor_api', p_run
    FROM vals WHERE r.kind = 'REBUILD'
    RETURNING 1
  ), ins_live AS (
    INSERT INTO ads_feed.meta_ads_daily (date, account_id, account_name, actor_id, campaign_id, campaign, adset_id, adset_name, ad_id, ad_name,
      spend, impressions, reach, frequency, clicks, actions_onsite_conversion_messaging_conversation_started_7d, adset_daily_budget,
      campaign_daily_budget, adset_effective_status, ad_effective_status, adset_targeting, _source)
    SELECT date, account_id, account_name, actor_id, campaign_id, campaign, adset_id, adset_name, ad_id, ad_name, spend, impressions, reach,
           frequency, clicks, msgs, sb, cb, ss, ast, tg, 'windsor_api'
    FROM vals WHERE r.kind <> 'REBUILD'
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM ins_stage) + (SELECT count(*) FROM ins_live) INTO n;

  IF r.kind <> 'REBUILD' THEN
    v_live := (SELECT value FROM private.app_settings WHERE key = 'ads_feed_live_from')::date;
    IF v_live IS NOT NULL AND p_to >= v_live THEN
      PERFORM private.ads_rebuild_monthly(r.organization_id, greatest(p_from, v_live), p_to);
    END IF;
  END IF;
  RETURN jsonb_build_object('ok', true, 'rows', n);
END $$;
REVOKE ALL ON FUNCTION public.ads_feed_ingest(uuid, date, date, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ads_feed_ingest(uuid, date, date, jsonb, text) TO anon, authenticated;

-- The app reports how a run went.
CREATE OR REPLACE FUNCTION public.ads_sync_report(p_run uuid, p_ok boolean, p_rows integer, p_note text, p_secret text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  IF NOT private.ads_sync_allowed(p_secret) THEN RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN'); END IF;
  UPDATE private.ads_sync_runs SET finished_at = now(), ok = coalesce(p_ok, false), row_count = p_rows, note = left(p_note, 300)
  WHERE id = p_run AND finished_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('ok', n = 1);
END $$;
REVOKE ALL ON FUNCTION public.ads_sync_report(uuid, boolean, integer, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ads_sync_report(uuid, boolean, integer, text, text) TO anon, authenticated;

-- 5. Rebuild check: the app's monthly totals next to Windsor's, per month and branch (pre-VAT centavos).
CREATE OR REPLACE FUNCTION public.ads_rebuild_compare(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_org uuid := private.current_org_id(); r record; v_rows jsonb;
BEGIN
  IF NOT private.has_role(ARRAY['OWNER'], NULL) THEN RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN'); END IF;
  SELECT * INTO r FROM private.ads_sync_runs WHERE id = p_run AND organization_id = v_org AND kind = 'REBUILD';
  IF r.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_RUN'); END IF;
  WITH months AS (
    SELECT generate_series(date_trunc('month', r.date_from), date_trunc('month', r.date_to), interval '1 month')::date AS month
  ), br AS (
    SELECT id, code FROM public.branches WHERE organization_id = v_org AND kind = 'CLINIC'
  ), old AS (
    SELECT a.month, a.branch_id, sum(a.spend_cents) AS cents FROM public.ad_spend_monthly a
    WHERE a.organization_id = v_org GROUP BY 1, 2
  ), neu AS (
    SELECT date_trunc('month', l.date)::date AS month, private.ads_pages() ->> l.actor_id AS code, round(sum(coalesce(l.spend, 0)) * 100)::bigint AS cents
    FROM (SELECT DISTINCT ON (s.date, s.ad_id) s.* FROM ads_feed.meta_ads_stage s WHERE s.run_id = p_run
          ORDER BY s.date, s.ad_id, s._loaded_at DESC) l
    GROUP BY 1, 2
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'branch', b.code, 'old', coalesce(o.cents, 0), 'new', coalesce(nw.cents, 0))
                            ORDER BY m.month, coalesce(array_position(ARRAY['QC_MAIN','FAIRVIEW','STA_MARIA','MARIKINA'], b.code), 99)), '[]'::jsonb)
  INTO v_rows
  FROM months m CROSS JOIN br b
  LEFT JOIN old o ON o.month = m.month AND o.branch_id = b.id
  LEFT JOIN neu nw ON nw.month = m.month AND nw.code = b.code;
  RETURN jsonb_build_object('ok', true, 'run', r.id, 'from', r.date_from, 'to', r.date_to, 'finished_at', r.finished_at,
    'run_ok', r.ok, 'replaced_at', r.replaced_at, 'rows', (SELECT count(*) FROM ads_feed.meta_ads_stage WHERE run_id = p_run), 'months', v_rows);
END $$;
REVOKE ALL ON FUNCTION public.ads_rebuild_compare(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ads_rebuild_compare(uuid) TO authenticated;

-- Replace: keep a backup once, load Windsor's rows, rebuild the monthly totals, lock typing from then on.
CREATE OR REPLACE FUNCTION public.ads_rebuild_replace(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_org uuid := private.current_org_id(); r record; n_rows integer; n_months integer;
BEGIN
  IF private.current_user_id() IS NULL OR NOT private.has_role(ARRAY['OWNER'], NULL) THEN RETURN private.deny(NULL, 'ads_sync'); END IF;
  SELECT * INTO r FROM private.ads_sync_runs WHERE id = p_run AND organization_id = v_org AND kind = 'REBUILD' FOR UPDATE;
  IF r.id IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_RUN'); END IF;
  IF r.replaced_at IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_REPLACED'); END IF;
  IF r.finished_at IS NULL OR NOT r.ok THEN RETURN jsonb_build_object('ok', false, 'error', 'RUN_NOT_OK'); END IF;
  SELECT count(*) INTO n_rows FROM ads_feed.meta_ads_stage WHERE run_id = p_run;
  IF n_rows = 0 THEN RETURN jsonb_build_object('ok', false, 'error', 'EMPTY'); END IF;

  IF NOT EXISTS (SELECT 1 FROM private.ad_spend_monthly_backup_0128) AND NOT EXISTS (SELECT 1 FROM private.meta_ads_daily_backup_0128) THEN
    INSERT INTO private.ad_spend_monthly_backup_0128 SELECT * FROM public.ad_spend_monthly;
    INSERT INTO private.meta_ads_daily_backup_0128 SELECT * FROM ads_feed.meta_ads_daily;
  END IF;

  DELETE FROM ads_feed.meta_ads_daily WHERE date BETWEEN r.date_from AND r.date_to;
  INSERT INTO ads_feed.meta_ads_daily (date, account_id, account_name, actor_id, campaign_id, campaign, adset_id, adset_name, ad_id, ad_name,
    spend, impressions, reach, frequency, clicks, actions_onsite_conversion_messaging_conversation_started_7d, adset_daily_budget,
    campaign_daily_budget, adset_effective_status, ad_effective_status, adset_targeting, _source, _loaded_at)
  SELECT date, account_id, account_name, actor_id, campaign_id, campaign, adset_id, adset_name, ad_id, ad_name,
    spend, impressions, reach, frequency, clicks, actions_onsite_conversion_messaging_conversation_started_7d, adset_daily_budget,
    campaign_daily_budget, adset_effective_status, ad_effective_status, adset_targeting, _source, _loaded_at
  FROM ads_feed.meta_ads_stage WHERE run_id = p_run;

  INSERT INTO private.app_settings (key, value) VALUES ('ads_feed_live_from', r.date_from::text)
  ON CONFLICT (key) DO UPDATE SET value = least(private.app_settings.value::date, excluded.value::date)::text;
  -- Months before the rebuild range keep nothing typed either: the feed is the only source from here on.
  DELETE FROM public.ad_spend_monthly WHERE organization_id = v_org AND month < date_trunc('month', r.date_from)::date;
  n_months := private.ads_rebuild_monthly(v_org, r.date_from, r.date_to);
  DELETE FROM ads_feed.meta_ads_stage WHERE run_id = p_run;
  UPDATE private.ads_sync_runs SET replaced_at = now() WHERE id = p_run;
  PERFORM private.audit(NULL, 'AD_SPEND_REPLACED', 'ad_spend', NULL, NULL, jsonb_build_object('rows', n_rows, 'from', r.date_from, 'to', r.date_to));
  RETURN jsonb_build_object('ok', true, 'rows', n_rows, 'monthly', n_months);
END $$;
REVOKE ALL ON FUNCTION public.ads_rebuild_replace(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ads_rebuild_replace(uuid) TO authenticated;

-- Owners and the GM: is the feed live, recent runs, whether the schedule is on, the latest Rebuild waiting for a check.
CREATE OR REPLACE FUNCTION public.ads_sync_status() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_org uuid := private.current_org_id(); v_runs jsonb; v_sched boolean := false; v_pending uuid; v_last date; v_loaded timestamptz;
BEGIN
  IF NOT (private.has_role(ARRAY['OWNER'], NULL) OR private.is_gm()) THEN RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN'); END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'from', r.date_from, 'to', r.date_to, 'started_at', r.started_at,
           'finished_at', r.finished_at, 'ok', r.ok, 'rows', r.row_count, 'note', r.note, 'replaced_at', r.replaced_at) ORDER BY r.started_at DESC), '[]'::jsonb)
  INTO v_runs
  FROM (SELECT * FROM private.ads_sync_runs WHERE organization_id = v_org ORDER BY started_at DESC LIMIT 8) r;
  SELECT r.id INTO v_pending FROM private.ads_sync_runs r
  WHERE r.organization_id = v_org AND r.kind = 'REBUILD' AND r.replaced_at IS NULL AND r.finished_at IS NOT NULL
    AND EXISTS (SELECT 1 FROM ads_feed.meta_ads_stage s WHERE s.run_id = r.id)
  ORDER BY r.started_at DESC LIMIT 1;
  SELECT max(date), max(_loaded_at) INTO v_last, v_loaded FROM ads_feed.meta_ads_daily;
  IF to_regclass('cron.job') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM cron.job WHERE jobname = ''hermosa-ads-sync'' AND active)' INTO v_sched;
  END IF;
  RETURN jsonb_build_object('ok', true, 'live_from', (SELECT value FROM private.app_settings WHERE key = 'ads_feed_live_from'),
    'scheduled', v_sched, 'last_date', v_last, 'loaded_at', v_loaded, 'pending_rebuild', v_pending, 'runs', v_runs);
END $$;
REVOKE ALL ON FUNCTION public.ads_sync_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ads_sync_status() TO authenticated;

-- 6. Typing monthly ad spend stops once the live feed covers it.
CREATE OR REPLACE FUNCTION public.save_ad_spend(p_rows jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := private.current_user_id(); v_org uuid := private.current_org_id(); r jsonb; v_branch uuid; v_month date; n integer := 0;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF NOT (private.has_role(ARRAY['OWNER'], NULL) OR private.is_gm()) THEN RETURN private.deny(NULL, 'ad_spend'); END IF;
  IF EXISTS (SELECT 1 FROM private.app_settings WHERE key = 'ads_feed_live_from') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'LIVE_FEED');
  END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) = 0 OR jsonb_array_length(p_rows) > 2000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST');
  END IF;
  -- Check every row before saving any.
  FOR r IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    IF coalesce(r ->> 'service', '') NOT IN ('HIKO','GLUTA','OTHER')
       OR coalesce(r ->> 'month', '') !~ '^\d{4}-\d{2}-01$'
       OR coalesce(r ->> 'spend_cents', '') !~ '^\d{1,11}$'
       OR coalesce(r ->> 'messages', '0') !~ '^\d{1,7}$'
       OR (r ->> 'through' IS NOT NULL AND (r ->> 'through') !~ '^\d{4}-\d{2}-\d{2}$')
       OR NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.organization_id = v_org AND b.code = r ->> 'branch' AND b.kind = 'CLINIC') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'BAD_ROW', 'row', r);
    END IF;
  END LOOP;
  FOR r IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    SELECT b.id INTO v_branch FROM public.branches b WHERE b.organization_id = v_org AND b.code = r ->> 'branch';
    v_month := (r ->> 'month')::date;
    INSERT INTO public.ad_spend_monthly AS a (organization_id, month, branch_id, service, spend_cents, messages, through, updated_at)
    VALUES (v_org, v_month, v_branch, r ->> 'service', (r ->> 'spend_cents')::bigint, coalesce((r ->> 'messages')::integer, 0), (r ->> 'through')::date, now())
    ON CONFLICT (organization_id, month, branch_id, service) DO UPDATE
      SET spend_cents = excluded.spend_cents, messages = excluded.messages, through = excluded.through, updated_at = now();
    n := n + 1;
  END LOOP;
  PERFORM private.audit(NULL, 'AD_SPEND_SAVED', 'ad_spend', NULL, NULL, jsonb_build_object('rows', n));
  RETURN jsonb_build_object('ok', true, 'saved', n);
END $$;
REVOKE ALL ON FUNCTION public.save_ad_spend(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_ad_spend(jsonb) TO authenticated;

-- 7. The 3-hourly ping (pg_cron): last 10 days, or 35 on the 2:00 AM Manila run.
CREATE OR REPLACE FUNCTION private.ads_sync_tick() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o record; v_run uuid; v_now timestamp := now() AT TIME ZONE 'Asia/Manila'; v_to date; v_from date; v_url text; v_secret text;
BEGIN
  v_to := v_now::date;
  v_from := v_to - CASE WHEN extract(hour FROM v_now) BETWEEN 1 AND 3 THEN 35 ELSE 10 END;
  SELECT value INTO v_url FROM private.app_settings WHERE key = 'ads_sync_url';
  SELECT value INTO v_secret FROM private.app_settings WHERE key = 'push_secret';
  FOR o IN SELECT id FROM public.organizations LOOP
    INSERT INTO private.ads_sync_runs (organization_id, kind, date_from, date_to) VALUES (o.id, 'SCHEDULED', v_from, v_to) RETURNING id INTO v_run;
    IF to_regnamespace('net') IS NULL OR v_url IS NULL OR v_secret IS NULL THEN
      UPDATE private.ads_sync_runs SET finished_at = now(), ok = false, note = 'Database cannot call the app (pg_net or settings missing).' WHERE id = v_run;
      CONTINUE;
    END IF;
    EXECUTE 'SELECT net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 120000)'
    USING v_url, jsonb_build_object('run', v_run, 'from', v_from, 'to', v_to),
      jsonb_build_object('Content-Type', 'application/json', 'X-Push-Secret', v_secret);
  END LOOP;
  -- Runs that never reported back (app down) are closed after a day, so the page doesn't show them as running.
  UPDATE private.ads_sync_runs SET finished_at = now(), ok = false, note = 'The app did not answer.'
  WHERE finished_at IS NULL AND started_at < now() - interval '1 day';
END $$;
REVOKE ALL ON FUNCTION private.ads_sync_tick() FROM PUBLIC, anon, authenticated;

DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    BEGIN
      CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
      EXECUTE $s$SELECT cron.schedule('hermosa-ads-sync', '0 */3 * * *', 'SELECT private.ads_sync_tick()')$s$;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'pg_cron could not be used here (%): the 3-hourly pull is not scheduled (Sync now still works).', SQLERRM;
    END;
  ELSE
    RAISE NOTICE 'pg_cron is not available here: the 3-hourly pull is not scheduled (Sync now still works).';
  END IF;
END $cron$;

-- 8. The old Windsor database login is no longer used.
DO $role$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'windsor_writer') THEN
    DROP POLICY IF EXISTS meta_ads_daily_windsor ON ads_feed.meta_ads_daily;
    REVOKE ALL ON ads_feed.meta_ads_daily FROM windsor_writer;
    REVOKE ALL ON SCHEMA ads_feed FROM windsor_writer;
    BEGIN
      DROP ROLE windsor_writer;
    EXCEPTION WHEN OTHERS THEN
      ALTER ROLE windsor_writer NOLOGIN;
      RAISE NOTICE 'windsor_writer could not be removed (%), so it can no longer log in.', SQLERRM;
    END;
  END IF;
END $role$;

SELECT 'update-0128 is installed' AS result,
       CASE WHEN to_regclass('cron.job') IS NOT NULL THEN 'Windsor pull every 3 hours scheduled' ELSE 'pull NOT scheduled (no pg_cron)' END AS schedule,
       'Next: add the Windsor key in Cloudflare, then Rebuild from Windsor on Business > Ads' AS next_step;
