-- update-0112 (CHRIS Dec 3): two more Sales follow-up outcomes, with an optional Service log link.
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regprocedure('public.followup_log_matches(uuid[])') IS NOT NULL THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
--
--   * "Booked after follow-up" (was "Rebooked"): the client agreed to a new date; the booking goes back on Bookings.
--   * "Already served": the client came in after the follow-up and the service was done. The booking becomes Done on
--     the day they were served. It can be linked to that Service log entry: entries whose client name matches are
--     suggested, or any SL no. can be typed. Linking is optional.
-- Running it twice is harmless.

ALTER TABLE public.booking_followups DROP CONSTRAINT IF EXISTS booking_followups_outcome_check;
ALTER TABLE public.booking_followups ADD CONSTRAINT booking_followups_outcome_check
  CHECK (outcome IN ('STILL_UNRESPONSIVE','REBOOKED','SERVED','CANCELLED'));
ALTER TABLE public.booking_followups ADD COLUMN IF NOT EXISTS service_log_id uuid REFERENCES public.service_logs(id);

-- Names compared without case, dots, commas or extra spaces ("Ma. Rachel  Cruz" = "ma rachel cruz").
CREATE OR REPLACE FUNCTION private.followup_name_key(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT btrim(regexp_replace(regexp_replace(lower(coalesce(p, '')), '[^a-z0-9ñ ]', ' ', 'g'), '\s+', ' ', 'g')) $$;

-- Service log entries that look like each booking's client (same name, or one name inside the other), from 7 days
-- before the booked date to today, not yet linked to another booking. For the follow-up page (people who book).
CREATE OR REPLACE FUNCTION public.followup_log_matches(p_bookings uuid[])
RETURNS TABLE (booking_id uuid, log_id uuid, log_no text, service_date date, branch text, service text, amount_cents bigint, client_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF private.current_user_id() IS NULL OR NOT private.can_book() THEN RETURN; END IF;
  RETURN QUERY
  SELECT x.bid, x.lid, x.log_no, x.service_date, x.branch, x.service, x.amount, x.client_name FROM (
    SELECT b.id AS bid, l.id AS lid, l.log_no::text AS log_no, l.service_date, br.name::text AS branch, sv.name::text AS service,
           l.amount_paid_cents AS amount, l.client_name::text AS client_name,
           row_number() OVER (PARTITION BY b.id ORDER BY (private.followup_name_key(l.client_name) = private.followup_name_key(b.client_name)) DESC,
                              (l.branch_id = b.branch_id) DESC, l.service_date DESC, l.created_at DESC) AS rn
    FROM public.bookings b
    JOIN public.service_logs l ON l.organization_id = b.organization_id
     AND l.service_date BETWEEN b.appointment_date - 7 AND (now() AT TIME ZONE 'Asia/Manila')::date
     AND l.state <> 'REJECTED' AND l.merged_into IS NULL AND (l.booking_id IS NULL OR l.booking_id = b.id)
     AND length(private.followup_name_key(l.client_name)) >= 3
     AND (private.followup_name_key(l.client_name) = private.followup_name_key(b.client_name)
          OR (length(private.followup_name_key(b.client_name)) >= 5 AND position(private.followup_name_key(b.client_name) IN private.followup_name_key(l.client_name)) > 0)
          OR (length(private.followup_name_key(l.client_name)) >= 5 AND position(private.followup_name_key(l.client_name) IN private.followup_name_key(b.client_name)) > 0))
    JOIN public.services sv ON sv.id = l.service_id
    JOIN public.branches br ON br.id = l.branch_id
    WHERE b.id = ANY (p_bookings) AND b.organization_id = private.current_org_id()
  ) x WHERE x.rn <= 5;
END $$;
REVOKE ALL ON FUNCTION public.followup_log_matches(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.followup_log_matches(uuid[]) TO authenticated;

-- log_booking_followup as in update-0094, plus SERVED and an optional Service log link (its id or its SL no.).
-- p_new_date: REBOOKED = the new visit date (today or later); SERVED = the day they were served (not in the future;
-- empty = the linked entry's date, else today).
DROP FUNCTION IF EXISTS public.log_booking_followup(uuid, text, text, date, text);
CREATE OR REPLACE FUNCTION public.log_booking_followup(p_booking uuid, p_channel text, p_outcome text, p_new_date date, p_note text,
  p_log text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  b public.bookings%ROWTYPE; v_user uuid := private.current_user_id(); v_today date := (now() AT TIME ZONE 'Asia/Manila')::date;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 300), ''); v_channel text := upper(coalesce(p_channel, ''));
  v_outcome text := upper(coalesce(p_outcome, '')); v_ref text := nullif(btrim(coalesce(p_log, '')), '');
  v_log uuid; v_log_date date; v_log_booking uuid; v_log_client text; v_day date;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF NOT private.can_book() THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_ALLOWED'); END IF;
  IF v_channel NOT IN ('CALL','FACEBOOK','SMS','OTHER') OR v_outcome NOT IN ('STILL_UNRESPONSIVE','REBOOKED','SERVED','CANCELLED') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST');
  END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_booking AND organization_id = private.current_org_id() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF b.status NOT IN ('UNRESPONSIVE','NO_SHOW') THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_UNRESPONSIVE'); END IF;
  IF v_outcome = 'CANCELLED' AND (v_note IS NULL OR length(v_note) < 3) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'CANCEL_REASON_REQUIRED'); -- update-0094
  END IF;
  IF v_outcome = 'REBOOKED' AND (p_new_date IS NULL OR p_new_date < v_today OR p_new_date > v_today + 365) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BOOKING_DATE');
  END IF;

  IF v_outcome = 'SERVED' THEN
    IF v_ref IS NOT NULL THEN
      SELECT sl.id, sl.service_date, sl.booking_id, sl.client_name INTO v_log, v_log_date, v_log_booking, v_log_client
      FROM public.service_logs sl
      WHERE sl.organization_id = b.organization_id AND sl.state <> 'REJECTED'
        AND (sl.id::text = lower(v_ref) OR upper(sl.log_no) = upper(v_ref))
      ORDER BY sl.created_at DESC LIMIT 1;
      IF v_log IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'LOG_NOT_FOUND'); END IF;
      IF v_log_booking IS NOT NULL AND v_log_booking <> b.id THEN RETURN jsonb_build_object('ok', false, 'error', 'LOG_TAKEN'); END IF;
    END IF;
    v_day := coalesce(p_new_date, v_log_date, v_today);
    IF v_day > v_today OR v_day < b.appointment_date - 60 THEN RETURN jsonb_build_object('ok', false, 'error', 'SERVED_DATE'); END IF;
  END IF;

  INSERT INTO public.booking_followups (organization_id, booking_id, channel, outcome, old_date, new_date, note, created_by, service_log_id)
  VALUES (b.organization_id, b.id, v_channel, v_outcome, b.appointment_date,
    CASE WHEN v_outcome = 'REBOOKED' THEN p_new_date WHEN v_outcome = 'SERVED' THEN v_day END, v_note, v_user,
    v_log);

  IF v_outcome = 'REBOOKED' THEN
    UPDATE public.bookings SET appointment_date = p_new_date, status = 'BOOKED', resched_count = resched_count + 1,
      rescheduled_from = CASE WHEN p_new_date <> b.appointment_date THEN b.appointment_date ELSE rescheduled_from END,
      status_note = coalesce(v_note, 'Booked after follow-up'), status_by = v_user, status_at = now(), updated_at = now()
    WHERE id = b.id;
  ELSIF v_outcome = 'SERVED' THEN
    UPDATE public.bookings SET appointment_date = v_day, status = 'DONE',
      rescheduled_from = CASE WHEN v_day <> b.appointment_date THEN b.appointment_date ELSE rescheduled_from END,
      status_note = coalesce(v_note, 'Already served (after follow-up)'), status_by = v_user, status_at = now(), updated_at = now()
    WHERE id = b.id;
    IF v_log IS NOT NULL THEN
      PERFORM set_config('hermosa.booking_link', 'on', true); -- update-0091: may change only the booking link and client name
      UPDATE public.service_logs SET booking_id = b.id, client_name = coalesce(b.waiver_name, v_log_client) WHERE id = v_log;
      PERFORM set_config('hermosa.booking_link', '', true);
    END IF;
  ELSIF v_outcome = 'CANCELLED' THEN
    UPDATE public.bookings SET status = 'CANCELLED', cancel_reason = v_note,
      status_by = v_user, status_at = now(), updated_at = now() WHERE id = b.id;
  ELSE
    UPDATE public.bookings SET updated_at = now() WHERE id = b.id; -- still unresponsive: wakes the live board
  END IF;
  PERFORM private.audit(b.branch_id, 'BOOKING_FOLLOWUP_' || v_outcome, 'booking', b.id::text,
    jsonb_build_object('status', b.status, 'date', b.appointment_date),
    CASE WHEN v_outcome = 'SERVED' THEN jsonb_build_object('served', v_day, 'service_log', v_log) END);
  RETURN jsonb_build_object('ok', true, 'linked', v_log IS NOT NULL);
END $$;
REVOKE ALL ON FUNCTION public.log_booking_followup(uuid, text, text, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_booking_followup(uuid, text, text, date, text, text) TO authenticated;

SELECT 'update-0112 is installed' AS result;
