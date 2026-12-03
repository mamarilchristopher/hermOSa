-- update-0114 (CHRIS Dec 3, 7 PM): CSRs who time in at 5 PM and time out at 1 AM lost their time-in: after midnight the
-- app started a new day, so Time out saw no time-in. Now a shift that runs past midnight stays ONE shift on the day it
-- started: the time-out is saved on that day (lateness, hours, payroll and On duty all read it as one shift).
-- Safe to run more than once.
-- Already run? (read-only):
-- select case when pg_get_functiondef('public.clock_punch(text,uuid,text,double precision,double precision,integer,timestamptz)'::regprocedure) like '%update-0114%' then 'ALREADY RUN: tick the box on your To-Do' else 'NOT RUN YET: run the rest of this file' end as result;

CREATE OR REPLACE FUNCTION public.clock_punch(p_kind text, p_branch uuid, p_photo text, p_lat double precision, p_lng double precision,
  p_accuracy integer, p_photo_taken_at timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := private.current_user_id(); v_emp uuid := private.my_employee_id(); v_kind text := upper(coalesce(p_kind, ''));
  v_date date := (now() AT TIME ZONE 'Asia/Manila')::date; br public.branches%ROWTYPE; v_last text; v_id uuid; v_dist integer;
  v_taken timestamptz := p_photo_taken_at; v_last_date date; v_last_at timestamptz; v_branch uuid := p_branch; v_near uuid; v_near_m integer; v_moved boolean := false;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF v_emp IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_EMPLOYEE_RECORD'); END IF;
  IF v_kind NOT IN ('IN','OUT') THEN RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST'); END IF;
  SELECT * INTO br FROM public.branches WHERE id = p_branch AND organization_id = private.current_org_id() AND kind IN ('CLINIC','WFH') AND active;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'UNKNOWN_BRANCH'); END IF;
  IF p_photo IS NULL OR p_photo !~ ('^' || v_user::text || '/[0-9a-f-]{36}\.jpg$') THEN RETURN jsonb_build_object('ok', false, 'error', 'PHOTO_REQUIRED'); END IF;
  IF v_taken IS NOT NULL AND abs(extract(epoch FROM (v_taken - now()))) > 400 * 86400 THEN v_taken := NULL; END IF;
  -- update-0114 (CHRIS Dec 3): a shift that runs past midnight (CSR 5 PM to 1 AM) is ONE shift. While the last punch is a
  -- time-in from an earlier day within the last 20 hours, the person is still on that shift: the time-out goes on
  -- that day's record (and a new time-in is refused until they time out). Older than 20 hours = forgot to time out; today starts fresh.
  SELECT kind, work_date, punched_at INTO v_last, v_last_date, v_last_at FROM public.time_punches WHERE employee_id = v_emp ORDER BY punched_at DESC LIMIT 1;
  IF v_last = 'IN' AND v_last_date < v_date AND v_last_at > now() - interval '20 hours' THEN
    v_date := v_last_date;
  ELSIF v_last_date IS DISTINCT FROM v_date THEN
    v_last := NULL;
  END IF;
  IF v_kind = 'IN' AND v_last = 'IN' THEN RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_IN'); END IF;
  IF v_kind = 'OUT' AND v_last IS DISTINCT FROM 'IN' THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_IN'); END IF;
  -- update-0097: at a clinic (within 300 m of its saved location), that clinic is the branch on record.
  IF br.kind = 'CLINIC' AND p_lat IS NOT NULL AND p_lng IS NOT NULL THEN
    SELECT b.id, private.meters(p_lat, p_lng, b.lat, b.lng) INTO v_near, v_near_m FROM public.branches b
     WHERE b.organization_id = br.organization_id AND b.kind = 'CLINIC' AND b.active AND b.lat IS NOT NULL AND b.lng IS NOT NULL
     ORDER BY private.meters(p_lat, p_lng, b.lat, b.lng) LIMIT 1;
    IF v_near IS NOT NULL AND v_near_m <= 300 AND v_near <> p_branch THEN
      v_branch := v_near; v_moved := true;
      SELECT * INTO br FROM public.branches WHERE id = v_near;
    END IF;
  END IF;
  IF p_lat IS NOT NULL AND p_lng IS NOT NULL AND br.lat IS NOT NULL THEN v_dist := private.meters(p_lat, p_lng, br.lat, br.lng); END IF;
  INSERT INTO public.time_punches (organization_id, employee_id, user_id, branch_id, kind, work_date, photo_path, lat, lng, accuracy_m, distance_m, photo_taken_at)
  VALUES (private.current_org_id(), v_emp, v_user, v_branch, v_kind, v_date, p_photo, p_lat, p_lng, p_accuracy, v_dist, v_taken)
  RETURNING id INTO v_id;
  IF v_moved THEN
    PERFORM private.audit(v_branch, 'TIME_PUNCH_BRANCH_BY_LOCATION', 'time_punch', v_id::text,
      jsonb_build_object('picked', p_branch), jsonb_build_object('branch', v_branch, 'meters', v_near_m));
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'kind', v_kind, 'at', now(), 'distance_m', v_dist,
    'branch_id', v_branch, 'branch_name', br.name, 'moved', v_moved, 'work_date', v_date);
END $$;
REVOKE ALL ON FUNCTION public.clock_punch(text, uuid, text, double precision, double precision, integer, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clock_punch(text, uuid, text, double precision, double precision, integer, timestamptz) TO authenticated;

SELECT 'update-0114 is installed' AS result;
