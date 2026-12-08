-- Hermosa OS update-0125: tag a sale as a backjob, handling stages and numbered return visits (v1.13.0). Safe to run again.
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
-- CHRIS Dec 9: "I need a way to tag client on sales records as backjob. Ask tagger like geraldine for short reason.
-- Notify the Lead/Solo worker on it. Add it to backjob logs and then track it." and "Each employee should have an entry on
-- the Backjobs page with all their backjobs ... Backjob tracking should have a stage of handling tracker. Returned to
-- clinic, asked to visit to clinic, referred to doctor, Client agreed to Refund with quitclaim ask amount ... Resolved.
-- Client satisfied. Client returned to clinic x times. log each record with client visits, 1,2,3,4,5."
-- * Owners and the GM tag any Service log sale as a backjob, with what needs fixing and a short reason (both required).
--   The tag opens a backjob case on that sale (or joins the client's open case for the same service), so it is on the
--   Backjob log right away, before the client comes back. Commission is not touched (CHRIS: track only for now).
-- * The Done by of that sale (the Lead or Solo) is notified (bell + phone push) and sees the tag on their entry; again
--   when the case is closed. A case opened by a Backjob entry (the usual Service log way) also tells them, once.
-- * Stages: New → Asked to visit clinic → Returned to clinic → Referred to doctor → closed as Refund with quitclaim (amount),
--   Resolved, client satisfied, or Client stopped responding. Every change is kept in the case's history.
-- * Each time the client comes back is a numbered return visit (Visit 1, 2, 3 ...): logged on the case, or added by itself
--   when a Backjob entry for that case is saved in the Service log.
-- * Old "Being fixed" cases become "Returned to clinic"; old Refunded / Quitclaim signed cases keep their label.
-- * A tag made by mistake can be removed while the client has not come back for it.
-- CHECK FIRST (changes nothing):
-- select case when exists (select 1 from pg_proc where proname = 'tag_sale_backjob') then 'ALREADY RUN: tick the box on your To-Do' else 'NOT RUN YET: run the rest of this file' end as result;

-- 1. Cases: stages, what needed fixing, where the tag came from.
ALTER TABLE public.backjob_cases DROP CONSTRAINT IF EXISTS backjob_cases_status_check;
ALTER TABLE public.backjob_cases ADD CONSTRAINT backjob_cases_status_check CHECK (status IN
  ('OPEN','ASKED_TO_VISIT','RETURNED','REFERRED_DOCTOR','REFUND_QUITCLAIM','RESOLVED','NO_RESPONSE','IN_PROGRESS','REFUNDED','QUITCLAIM'));
ALTER TABLE public.backjob_cases ADD COLUMN IF NOT EXISTS reason text
  CHECK (reason IS NULL OR reason IN ('UNEVEN','THREAD','SWELLING','REACTION','FADED','NOT_SATISFIED','OTHER'));
ALTER TABLE public.backjob_cases ADD COLUMN IF NOT EXISTS note text CHECK (note IS NULL OR length(note) <= 200);
ALTER TABLE public.backjob_cases ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'VISIT' CHECK (source IN ('VISIT','SALE'));
ALTER TABLE public.backjob_cases ADD COLUMN IF NOT EXISTS tagged_by uuid REFERENCES public.app_users(id);
ALTER TABLE public.backjob_cases ADD COLUMN IF NOT EXISTS tagged_at timestamptz;
CREATE INDEX IF NOT EXISTS backjob_cases_original ON public.backjob_cases (original_log_id) WHERE original_log_id IS NOT NULL;

CREATE OR REPLACE FUNCTION private.backjob_is_open(p_status text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT p_status IN ('OPEN','ASKED_TO_VISIT','RETURNED','REFERRED_DOCTOR','IN_PROGRESS') $$;
REVOKE ALL ON FUNCTION private.backjob_is_open(text) FROM PUBLIC, anon, authenticated;
DROP INDEX IF EXISTS public.backjob_cases_open;
CREATE INDEX IF NOT EXISTS backjob_cases_open2 ON public.backjob_cases (organization_id, client_key, service_id)
  WHERE status IN ('OPEN','ASKED_TO_VISIT','RETURNED','REFERRED_DOCTOR','IN_PROGRESS');

-- Old cases: "Being fixed" = the client came back; what needed fixing = the first reason given on their backjob entries.
UPDATE public.backjob_cases SET status = 'RETURNED' WHERE status = 'IN_PROGRESS';
UPDATE public.backjob_cases c SET reason = x.reason
FROM (SELECT DISTINCT ON (t.case_id) t.case_id, t.reason FROM public.backjob_tags t JOIN public.service_logs l ON l.id = t.service_log_id
      WHERE t.case_id IS NOT NULL AND t.reason IS NOT NULL ORDER BY t.case_id, l.service_date, l.created_at) x
WHERE x.case_id = c.id AND c.reason IS NULL;

-- 2. Each case's history: tagged, stage changes, and return visits (numbered by date in the app).
CREATE TABLE IF NOT EXISTS public.backjob_case_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  case_id uuid NOT NULL REFERENCES public.backjob_cases(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('TAGGED','STAGE','RETURN')),
  stage text,
  note text CHECK (note IS NULL OR length(note) <= 500),
  refund_cents bigint CHECK (refund_cents IS NULL OR refund_cents BETWEEN 0 AND 100000000),
  visit_date date,
  service_log_id uuid REFERENCES public.service_logs(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.app_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS backjob_case_events_case ON public.backjob_case_events (case_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS backjob_case_events_log ON public.backjob_case_events (service_log_id) WHERE service_log_id IS NOT NULL AND kind = 'RETURN';
ALTER TABLE public.backjob_case_events ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.backjob_case_events FROM anon, authenticated;
GRANT SELECT ON public.backjob_case_events TO authenticated;

-- The Lead / Solo of a case sees it (their own entry and notification); management sees every case (update-0090 policy).
DROP POLICY IF EXISTS backjob_cases_own ON public.backjob_cases;
CREATE POLICY backjob_cases_own ON public.backjob_cases FOR SELECT TO authenticated
  USING (organization_id = (SELECT private.current_org_id()) AND staff_id IS NOT NULL AND staff_id = (SELECT private.my_employee_id()));
DROP POLICY IF EXISTS backjob_case_events_read ON public.backjob_case_events;
CREATE POLICY backjob_case_events_read ON public.backjob_case_events FOR SELECT TO authenticated
  USING (organization_id = (SELECT private.current_org_id()) AND (private.is_management((SELECT private.current_user_id()))
    OR EXISTS (SELECT 1 FROM public.backjob_cases c WHERE c.id = case_id AND c.staff_id = (SELECT private.my_employee_id()))));

-- Old cases' history: each backjob entry is a return visit; a closed case gets its closing stage.
INSERT INTO public.backjob_case_events (organization_id, case_id, kind, visit_date, service_log_id, created_by, created_at)
SELECT t.organization_id, t.case_id, 'RETURN', l.service_date, l.id, l.created_by, l.created_at
FROM public.backjob_tags t JOIN public.service_logs l ON l.id = t.service_log_id
WHERE t.case_id IS NOT NULL AND l.state <> 'REJECTED'
ON CONFLICT (service_log_id) WHERE service_log_id IS NOT NULL AND kind = 'RETURN' DO NOTHING;
INSERT INTO public.backjob_case_events (organization_id, case_id, kind, stage, note, refund_cents, created_by, created_at)
SELECT c.organization_id, c.id, 'STAGE', c.status, c.resolution, c.refund_cents, c.closed_by, c.updated_at
FROM public.backjob_cases c
WHERE NOT private.backjob_is_open(c.status) AND NOT EXISTS (SELECT 1 FROM public.backjob_case_events e WHERE e.case_id = c.id AND e.kind = 'STAGE');

CREATE OR REPLACE FUNCTION private.backjob_reason_text(p_reason text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_reason WHEN 'UNEVEN' THEN 'Uneven / not symmetric' WHEN 'THREAD' THEN 'Thread showing or loose'
    WHEN 'SWELLING' THEN 'Swelling or bruising' WHEN 'REACTION' THEN 'Skin reaction' WHEN 'FADED' THEN 'Result faded early'
    WHEN 'NOT_SATISFIED' THEN 'Client not satisfied' WHEN 'OTHER' THEN 'Other' ELSE NULL END
$$;
REVOKE ALL ON FUNCTION private.backjob_reason_text(text) FROM PUBLIC, anon, authenticated;

-- 3. Tell the case's Lead / Solo. p_event: SALE (tagged from the sale), VISIT (a Backjob entry opened it), CLOSED.
CREATE OR REPLACE FUNCTION private.notify_backjob(p_case uuid, p_event text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  c public.backjob_cases; o record; v_svc text; v_by text; v_why text; v_when text := ''; v_link text := '/services'; v_title text; v_body text;
BEGIN
  SELECT * INTO c FROM public.backjob_cases WHERE id = p_case;
  IF NOT FOUND OR c.staff_id IS NULL THEN RETURN; END IF;
  SELECT l.id, coalesce(l.merged_into, l.id) AS entry, l.service_date, l.log_no, b.code INTO o
  FROM public.service_logs l LEFT JOIN public.branches b ON b.id = l.branch_id WHERE l.id = c.original_log_id;
  IF o.id IS NOT NULL THEN
    v_link := '/services?date=' || o.service_date || '&branch=' || coalesce(o.code, 'ALL') || '&entry=' || o.entry;
    v_when := ' (' || to_char(o.service_date, 'Mon FMDD') || coalesce(', ' || o.log_no, '') || ')';
  END IF;
  v_svc := coalesce((SELECT s.name FROM public.services s WHERE s.id = c.service_id), 'treatment');
  v_by := coalesce((SELECT u.display_name FROM public.app_users u WHERE u.id = private.current_user_id()), 'Management');
  v_why := nullif(concat_ws(' - ', private.backjob_reason_text(c.reason), c.note), '');
  IF p_event = 'CLOSED' THEN
    v_title := 'Backjob closed: ' || c.client_name;
    v_body := 'The backjob on your ' || v_svc || ' for ' || c.client_name || v_when || ' was closed: '
      || CASE c.status WHEN 'RESOLVED' THEN 'Resolved, client satisfied' WHEN 'REFUND_QUITCLAIM' THEN 'Refund with quitclaim'
                       WHEN 'NO_RESPONSE' THEN 'Client stopped responding' ELSE initcap(replace(c.status, '_', ' ')) END
      || coalesce('. ' || c.resolution, '') || '.';
  ELSIF p_event = 'SALE' THEN
    v_title := 'Backjob: ' || c.client_name;
    v_body := v_by || ' tagged your ' || v_svc || ' for ' || c.client_name || v_when || ' as a backjob. Reason: '
      || coalesce(v_why, 'not given') || '. Management will follow up with you.';
  ELSE
    v_title := 'Backjob: ' || c.client_name;
    v_body := c.client_name || ' came back for a backjob on your ' || v_svc || v_when || '.' || coalesce(' Reason: ' || v_why || '.', '');
  END IF;
  PERFORM private.notify_employee(c.staff_id, 'BACKJOB', v_title, v_body, v_link);
END $$;
REVOKE ALL ON FUNCTION private.notify_backjob(uuid, text) FROM PUBLIC, anon, authenticated;

-- 4. A return visit on a case (from a Backjob entry, or logged on the case). Moves an early stage to "Returned to clinic".
CREATE OR REPLACE FUNCTION private.backjob_add_return(p_case uuid, p_date date, p_note text, p_log uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO public.backjob_case_events (organization_id, case_id, kind, visit_date, note, service_log_id, created_by)
  SELECT c.organization_id, c.id, 'RETURN', p_date, p_note, p_log, private.current_user_id() FROM public.backjob_cases c WHERE c.id = p_case
  ON CONFLICT (service_log_id) WHERE service_log_id IS NOT NULL AND kind = 'RETURN' DO NOTHING
  RETURNING id INTO v_id;
  UPDATE public.backjob_cases SET status = 'RETURNED', updated_at = now() WHERE id = p_case AND status IN ('OPEN','ASKED_TO_VISIT');
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION private.backjob_add_return(uuid, date, text, uuid) FROM PUBLIC, anon, authenticated;

-- 5. update-0090's rule (a Backjob entry joins the client's open case for that service, else opens one), plus: the entry
--    is the case's next return visit; a new case keeps what needed fixing and tells the Lead / Solo once.
CREATE OR REPLACE FUNCTION private.backjob_case_for(p_log uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE l public.service_logs; t public.backjob_tags; v_case uuid; v_key text; v_new boolean := false;
BEGIN
  SELECT * INTO l FROM public.service_logs WHERE id = p_log;
  SELECT * INTO t FROM public.backjob_tags WHERE service_log_id = p_log;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF t.case_id IS NOT NULL THEN
    UPDATE public.backjob_cases SET staff_id = coalesce(t.staff_id, staff_id), original_log_id = coalesce(t.original_log_id, original_log_id),
      reason = coalesce(reason, t.reason), updated_at = now() WHERE id = t.case_id;
    RETURN t.case_id;
  END IF;
  v_key := private.client_key(l.client_name);
  SELECT id INTO v_case FROM public.backjob_cases
  WHERE organization_id = l.organization_id AND client_key = v_key AND service_id IS NOT DISTINCT FROM l.service_id AND private.backjob_is_open(status)
  ORDER BY opened_on DESC LIMIT 1;
  IF v_case IS NULL THEN
    INSERT INTO public.backjob_cases (organization_id, client_name, client_key, branch_id, service_id, original_log_id, staff_id, status, opened_on, reason, source)
    VALUES (l.organization_id, coalesce(nullif(btrim(l.client_name), ''), 'Client'), v_key, l.branch_id, l.service_id, t.original_log_id, t.staff_id, 'OPEN', l.service_date, t.reason, 'VISIT')
    RETURNING id INTO v_case;
    v_new := true;
  ELSE
    UPDATE public.backjob_cases SET reason = coalesce(reason, t.reason), updated_at = now() WHERE id = v_case;
  END IF;
  UPDATE public.backjob_tags SET case_id = v_case WHERE service_log_id = p_log;
  PERFORM private.backjob_add_return(v_case, l.service_date, NULL, p_log);
  IF v_new THEN PERFORM private.notify_backjob(v_case, 'VISIT'); END IF;
  RETURN v_case;
END $$;
REVOKE ALL ON FUNCTION private.backjob_case_for(uuid) FROM PUBLIC, anon, authenticated;

-- 6. Tag a sale as a backjob (owners and the GM). What needs fixing and a short reason (3 to 200 letters) are required.
CREATE OR REPLACE FUNCTION public.tag_sale_backjob(p_log uuid, p_reason text, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid := private.current_user_id(); l public.service_logs; v_case uuid; v_key text; v_joined boolean := false;
  v_reason text := nullif(upper(btrim(coalesce(p_reason, ''))), ''); v_note text := nullif(regexp_replace(btrim(coalesce(p_note, '')), '\s+', ' ', 'g'), '');
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF NOT private.is_management(v_user) THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_ALLOWED'); END IF;
  SELECT * INTO l FROM public.service_logs WHERE id = p_log AND organization_id = private.current_org_id();
  IF NOT FOUND OR l.state = 'REJECTED' THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF coalesce(l.visit_kind, 'PAID') <> 'PAID' THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_A_SALE'); END IF;
  IF v_reason IS NULL OR private.backjob_reason_text(v_reason) IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'BAD_REASON'); END IF;
  IF v_note IS NULL OR length(v_note) < 3 OR length(v_note) > 200 THEN RETURN jsonb_build_object('ok', false, 'error', 'NOTE_REQUIRED'); END IF;
  -- Already tagged from this very sale (and still open): nothing new.
  SELECT id INTO v_case FROM public.backjob_cases WHERE original_log_id = l.id AND tagged_at IS NOT NULL AND private.backjob_is_open(status) LIMIT 1;
  IF v_case IS NOT NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_TAGGED', 'case', v_case); END IF;
  v_key := private.client_key(l.client_name);
  -- The client's open case for the same service (e.g. the Backjob entry came first): this sale becomes its first treatment.
  SELECT id INTO v_case FROM public.backjob_cases
  WHERE organization_id = l.organization_id AND private.backjob_is_open(status)
    AND (original_log_id = l.id OR (client_key = v_key AND v_key <> '' AND service_id IS NOT DISTINCT FROM l.service_id))
  ORDER BY (original_log_id IS NOT DISTINCT FROM l.id) DESC, opened_on DESC LIMIT 1 FOR UPDATE;
  IF v_case IS NOT NULL THEN
    UPDATE public.backjob_cases SET original_log_id = l.id, staff_id = l.performer_id, reason = v_reason, note = v_note,
      tagged_by = v_user, tagged_at = now(), updated_at = now() WHERE id = v_case;
    UPDATE public.backjob_tags SET original_log_id = l.id, staff_id = l.performer_id WHERE case_id = v_case;
    v_joined := true;
  ELSE
    INSERT INTO public.backjob_cases (organization_id, client_name, client_key, branch_id, service_id, original_log_id, staff_id, status, opened_on,
      reason, note, source, tagged_by, tagged_at)
    VALUES (l.organization_id, coalesce(nullif(btrim(l.client_name), ''), 'Client'), v_key, l.branch_id, l.service_id, l.id, l.performer_id, 'OPEN',
      (now() AT TIME ZONE 'Asia/Manila')::date, v_reason, v_note, 'SALE', v_user, now())
    RETURNING id INTO v_case;
  END IF;
  INSERT INTO public.backjob_case_events (organization_id, case_id, kind, stage, note, created_by)
  VALUES (l.organization_id, v_case, 'TAGGED', v_reason, v_note, v_user);
  PERFORM private.notify_backjob(v_case, 'SALE');
  PERFORM private.audit(l.branch_id, 'BACKJOB_SALE_TAGGED', 'backjob_case', v_case::text, NULL,
    jsonb_build_object('sale', l.id, 'staff', l.performer_id, 'reason', v_reason, 'note', v_note, 'joined', v_joined));
  RETURN jsonb_build_object('ok', true, 'case', v_case, 'joined', v_joined, 'staff', l.performer_id);
END $$;
REVOKE ALL ON FUNCTION public.tag_sale_backjob(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tag_sale_backjob(uuid, text, text) TO authenticated;

-- 7. Remove a tag made by mistake (owners and the GM): only a case tagged from a sale that the client hasn't come back for.
CREATE OR REPLACE FUNCTION public.untag_sale_backjob(p_case uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := private.current_user_id(); c public.backjob_cases;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF NOT private.is_management(v_user) THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_ALLOWED'); END IF;
  SELECT * INTO c FROM public.backjob_cases WHERE id = p_case AND organization_id = private.current_org_id() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF c.source <> 'SALE' OR EXISTS (SELECT 1 FROM public.backjob_tags t WHERE t.case_id = c.id)
     OR EXISTS (SELECT 1 FROM public.backjob_case_events e WHERE e.case_id = c.id AND e.kind = 'RETURN') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'HAS_VISITS');
  END IF;
  DELETE FROM public.backjob_cases WHERE id = c.id;
  PERFORM private.audit(c.branch_id, 'BACKJOB_SALE_UNTAGGED', 'backjob_case', c.id::text, to_jsonb(c), NULL);
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION public.untag_sale_backjob(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.untag_sale_backjob(uuid) TO authenticated;

-- 8. Move a case to a stage (owners and the GM). Closing needs a short note; a refund needs its amount. "Returned to
--    clinic" logs a return visit on p_visit_date (today when empty). p_legacy: the pre-0125 app's statuses still work.
CREATE OR REPLACE FUNCTION private.backjob_set_stage(p_case uuid, p_stage text, p_note text, p_refund_cents bigint, p_visit_date date, p_legacy boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid := private.current_user_id(); c public.backjob_cases; v_stage text := upper(btrim(coalesce(p_stage, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), ''); v_closed boolean; v_today date := (now() AT TIME ZONE 'Asia/Manila')::date;
  v_day date := coalesce(p_visit_date, (now() AT TIME ZONE 'Asia/Manila')::date); v_visit uuid;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF NOT private.is_management(v_user) THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_ALLOWED'); END IF;
  SELECT * INTO c FROM public.backjob_cases WHERE id = p_case AND organization_id = private.current_org_id() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF p_legacy AND v_stage = 'IN_PROGRESS' THEN v_stage := 'RETURNED'; END IF;
  IF v_stage NOT IN ('OPEN','ASKED_TO_VISIT','RETURNED','REFERRED_DOCTOR','REFUND_QUITCLAIM','RESOLVED','NO_RESPONSE')
     AND NOT (p_legacy AND v_stage IN ('REFUNDED','QUITCLAIM')) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST');
  END IF;
  v_closed := NOT private.backjob_is_open(v_stage);
  IF v_closed AND (v_note IS NULL OR length(v_note) < 3) THEN RETURN jsonb_build_object('ok', false, 'error', 'RESOLUTION_REQUIRED'); END IF;
  IF v_stage IN ('REFUND_QUITCLAIM','REFUNDED') AND (p_refund_cents IS NULL OR p_refund_cents <= 0) THEN RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT'); END IF;
  IF v_note IS NOT NULL AND length(v_note) > 500 THEN RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST'); END IF;
  IF v_day > v_today OR v_day < c.opened_on - 400 THEN RETURN jsonb_build_object('ok', false, 'error', 'BAD_DATE'); END IF;
  IF v_stage = 'RETURNED' AND NOT p_legacy THEN
    v_visit := private.backjob_add_return(c.id, v_day, v_note, NULL);
  ELSE
    INSERT INTO public.backjob_case_events (organization_id, case_id, kind, stage, note, refund_cents, created_by)
    VALUES (c.organization_id, c.id, 'STAGE', v_stage, v_note, CASE WHEN v_stage IN ('REFUND_QUITCLAIM','REFUNDED') THEN p_refund_cents END, v_user);
  END IF;
  UPDATE public.backjob_cases SET status = v_stage, resolution = CASE WHEN v_closed THEN v_note ELSE resolution END,
    refund_cents = CASE WHEN v_stage IN ('REFUND_QUITCLAIM','REFUNDED') THEN p_refund_cents ELSE refund_cents END,
    closed_on = CASE WHEN v_closed THEN v_today ELSE NULL END,
    closed_by = CASE WHEN v_closed THEN v_user ELSE NULL END, updated_at = now()
  WHERE id = c.id;
  PERFORM private.audit(c.branch_id, 'BACKJOB_CASE_' || v_stage, 'backjob_case', c.id::text, NULL, jsonb_build_object('refund_cents', p_refund_cents));
  IF v_closed AND private.backjob_is_open(c.status) THEN PERFORM private.notify_backjob(c.id, 'CLOSED'); END IF;
  RETURN jsonb_build_object('ok', true, 'id', c.id, 'status', v_stage, 'visit', v_visit);
END $$;
REVOKE ALL ON FUNCTION private.backjob_set_stage(uuid, text, text, bigint, date, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.backjob_case_stage(p_case uuid, p_stage text, p_note text, p_refund_cents bigint, p_visit_date date) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT private.backjob_set_stage(p_case, p_stage, p_note, p_refund_cents, p_visit_date, false) $$;
REVOKE ALL ON FUNCTION public.backjob_case_stage(uuid, text, text, bigint, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.backjob_case_stage(uuid, text, text, bigint, date) TO authenticated;

-- The pre-0125 app's call keeps working until the new app is live.
CREATE OR REPLACE FUNCTION public.update_backjob_case(p_case uuid, p_status text, p_resolution text, p_refund_cents bigint) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT private.backjob_set_stage(p_case, p_status, p_resolution, p_refund_cents, NULL, true) $$;
REVOKE ALL ON FUNCTION public.update_backjob_case(uuid, text, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_backjob_case(uuid, text, text, bigint) TO authenticated;

SELECT 'update-0125 is installed' AS result;
