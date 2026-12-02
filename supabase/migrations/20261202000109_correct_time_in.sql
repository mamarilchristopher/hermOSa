-- update-0109 (CHRIS Dec 2, NTE-0011): management (owners and the GM) can correct someone's recorded time-in when the
-- time clock got it wrong or they forgot to tap Time In, e.g. 10:51 -> 10:05 with the biometric photo as proof.
-- * The first Time In of that day is moved (or added, if there was none). The original time is kept on the punch and in
--   public.time_corrections, with who corrected it, when, and why. The audit log gets an entry too.
-- * The Late NTE for that day is recomputed: within grace (or no shift / irregular day) it's cancelled with the
--   correction as the reason; still late, its minutes and time are updated. An NTE already in an IR is left alone.
-- * Lateness this cutoff, the tardiness dashboard and draft payslips all read the corrected time (drafts are recomputed now).
-- * The employee gets a notification. Nobody can correct their own time-in.
-- * On Duty (Home and Time page) stops showing "late" once that day's Late NTE is cancelled (Doesn't count).
-- Safe to run more than once.
-- Already run? (read-only):
-- select case when to_regprocedure('public.correct_time_in(uuid,date,time,text)') is not null then 'ALREADY RUN: tick the box on your To-Do' else 'NOT RUN YET: run the rest of this file' end as result;

ALTER TABLE public.time_punches ADD COLUMN IF NOT EXISTS original_punched_at timestamptz;
ALTER TABLE public.time_punches ADD COLUMN IF NOT EXISTS corrected_by uuid REFERENCES public.app_users(id);
ALTER TABLE public.time_punches ADD COLUMN IF NOT EXISTS corrected_at timestamptz;
ALTER TABLE public.time_punches ADD COLUMN IF NOT EXISTS correction_reason text CHECK (correction_reason IS NULL OR length(correction_reason) <= 500);

ALTER TABLE public.late_ntes ADD COLUMN IF NOT EXISTS corrected_from timestamptz;
ALTER TABLE public.late_ntes ADD COLUMN IF NOT EXISTS correction_note text CHECK (correction_note IS NULL OR length(correction_note) <= 700);

CREATE TABLE IF NOT EXISTS public.time_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  employee_id uuid NOT NULL REFERENCES public.employees(id),
  work_date date NOT NULL,
  punch_id uuid REFERENCES public.time_punches(id) ON DELETE SET NULL,
  old_time timestamptz,            -- NULL = there was no time-in (forgot to tap)
  new_time timestamptz NOT NULL,
  reason text NOT NULL CHECK (length(reason) BETWEEN 3 AND 500),
  nte_id uuid REFERENCES public.late_ntes(id) ON DELETE SET NULL,
  nte_result text CHECK (nte_result IS NULL OR nte_result IN ('CANCELLED','UPDATED','CREATED','IN_IR')),
  created_by uuid NOT NULL REFERENCES public.app_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS time_corrections_day ON public.time_corrections (employee_id, work_date);
ALTER TABLE public.time_corrections ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.time_corrections TO authenticated;
DROP POLICY IF EXISTS time_corrections_read ON public.time_corrections;
-- Only functions already granted to authenticated (see update-0083): can_schedule, my_employee_id, current_org_id.
CREATE POLICY time_corrections_read ON public.time_corrections FOR SELECT TO authenticated
  USING (organization_id = private.current_org_id() AND (private.can_schedule(employee_id) OR employee_id = private.my_employee_id()));

-- A time-in added by a correction doesn't go through the usual trigger: correct_time_in makes the Late NTE itself with a
-- fresh deadline, so an old day doesn't turn straight into an automatic IR (from update-0032).
CREATE OR REPLACE FUNCTION private.time_punch_tardiness() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.kind = 'IN' AND NEW.corrected_by IS NULL THEN
    PERFORM private.make_late_nte(NEW.id);
    PERFORM private.escalate_ntes(NEW.organization_id);
  END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.correct_time_in(p_employee uuid, p_date date, p_time time, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_org uuid := private.current_org_id(); v_user uuid := private.current_user_id();
  v_reason text := left(btrim(coalesce(p_reason, '')), 500);
  e public.employees%ROWTYPE; s public.shifts%ROWTYPE; t public.time_punches%ROWTYPE; n public.late_ntes%ROWTYPE;
  v_new timestamptz; v_old timestamptz; v_first_out timestamptz; v_grace integer; v_late integer := NULL;
  v_result text := NULL; v_note text; v_was text; v_now text; p record;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF NOT (private.has_role(ARRAY['OWNER'], NULL) OR private.is_gm()) THEN RETURN private.deny(NULL, 'time_punch'); END IF;
  SELECT * INTO e FROM public.employees WHERE id = p_employee AND organization_id = v_org;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF p_employee = private.my_employee_id() THEN RETURN jsonb_build_object('ok', false, 'error', 'OWN_TIME'); END IF;
  IF length(v_reason) < 3 THEN RETURN jsonb_build_object('ok', false, 'error', 'REASON_REQUIRED'); END IF;
  IF p_date IS NULL OR p_time IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST'); END IF;
  v_new := (p_date + p_time) AT TIME ZONE 'Asia/Manila';
  IF v_new > now() THEN RETURN jsonb_build_object('ok', false, 'error', 'FUTURE_TIME'); END IF;
  IF p_date < (now() AT TIME ZONE 'Asia/Manila')::date - 62 THEN RETURN jsonb_build_object('ok', false, 'error', 'TOO_OLD'); END IF;

  PERFORM pg_advisory_xact_lock(hashtext('time_in:' || p_employee::text || p_date::text));
  SELECT * INTO t FROM public.time_punches WHERE employee_id = p_employee AND work_date = p_date AND kind = 'IN' ORDER BY punched_at LIMIT 1 FOR UPDATE;
  SELECT min(punched_at) INTO v_first_out FROM public.time_punches WHERE employee_id = p_employee AND work_date = p_date AND kind = 'OUT';
  IF v_first_out IS NOT NULL AND v_new >= v_first_out THEN RETURN jsonb_build_object('ok', false, 'error', 'AFTER_TIME_OUT'); END IF;
  SELECT * INTO s FROM public.shifts WHERE employee_id = p_employee AND work_date = p_date AND state = 'PUBLISHED' AND NOT is_off LIMIT 1;

  IF t.id IS NOT NULL THEN
    v_old := t.punched_at;
    UPDATE public.time_punches SET punched_at = v_new, original_punched_at = coalesce(original_punched_at, v_old),
      corrected_by = v_user, corrected_at = now(), correction_reason = v_reason
    WHERE id = t.id RETURNING * INTO t;
  ELSE
    -- Forgot to tap Time In: add one (the Late NTE, if still late, is made below).
    IF coalesce(s.branch_id, e.branch_id) IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_BRANCH'); END IF;
    INSERT INTO public.time_punches (organization_id, employee_id, user_id, branch_id, kind, punched_at, work_date, corrected_by, corrected_at, correction_reason)
    VALUES (v_org, p_employee, coalesce(e.app_user_id, v_user), coalesce(s.branch_id, e.branch_id), 'IN', v_new, p_date, v_user, now(), v_reason)
    RETURNING * INTO t;
  END IF;

  -- Recompute the Late NTE.
  IF s.id IS NOT NULL AND s.start_time IS NOT NULL AND NOT private.is_irregular(p_employee, p_date) THEN
    SELECT late_grace_minutes INTO v_grace FROM public.organizations WHERE id = v_org;
    v_late := floor(extract(epoch FROM ((v_new AT TIME ZONE 'Asia/Manila') - (p_date + s.start_time))) / 60)::int;
    IF v_late <= coalesce(v_grace, 0) THEN v_late := NULL; END IF;
  END IF;
  v_was := coalesce(to_char(v_old AT TIME ZONE 'Asia/Manila', 'FMHH12:MI AM'), 'no time-in');
  v_now := to_char(v_new AT TIME ZONE 'Asia/Manila', 'FMHH12:MI AM');
  v_note := 'Time-in corrected to ' || v_now || ' (was ' || v_was || '): ' || v_reason;
  SELECT * INTO n FROM public.late_ntes WHERE employee_id = p_employee AND work_date = p_date FOR UPDATE;
  IF n.id IS NOT NULL AND n.ir_id IS NOT NULL THEN
    v_result := 'IN_IR';
  ELSIF n.id IS NOT NULL THEN
    IF v_late IS NULL THEN
      IF n.state <> 'VOID' THEN
        UPDATE public.late_ntes SET state = 'VOID', void_reason = left(v_note, 500), voided_by = v_user, voided_at = now(),
          corrected_from = coalesce(corrected_from, n.time_in), correction_note = left(v_note, 700) WHERE id = n.id;
        v_result := 'CANCELLED';
      END IF;
    ELSE
      UPDATE public.late_ntes SET time_in = v_new, late_minutes = v_late, punch_id = t.id,
        corrected_from = coalesce(corrected_from, n.time_in), correction_note = left(v_note, 700) WHERE id = n.id;
      v_result := 'UPDATED';
    END IF;
  ELSIF v_late IS NOT NULL THEN
    n.id := private.make_late_nte(t.id);
    IF n.id IS NOT NULL THEN
      -- The explanation deadline counts from today, not from the (past) work day.
      UPDATE public.late_ntes SET respond_by = private.nte_respond_by(p_employee, (now() AT TIME ZONE 'Asia/Manila')::date),
        correction_note = left(v_note, 700) WHERE id = n.id;
      v_result := 'CREATED';
    END IF;
  END IF;

  INSERT INTO public.time_corrections (organization_id, employee_id, work_date, punch_id, old_time, new_time, reason, nte_id, nte_result, created_by)
  VALUES (v_org, p_employee, p_date, t.id, v_old, v_new, v_reason, n.id, v_result, v_user);

  -- Draft payslips covering that day pick up the corrected time now (final ones are never touched).
  FOR p IN SELECT s2.run_id FROM public.payslips s2 JOIN public.payroll_runs r ON r.id = s2.run_id
           WHERE s2.employee_id = p_employee AND r.state = 'DRAFT' AND p_date BETWEEN r.period_start AND r.period_end LOOP
    PERFORM private.compute_payslip(p.run_id, p_employee);
  END LOOP;

  PERFORM private.audit(coalesce(s.branch_id, t.branch_id), 'TIME_IN_CORRECTED', 'time_punch', t.id::text,
    jsonb_build_object('punched_at', v_old),
    jsonb_build_object('punched_at', v_new, 'reason', v_reason, 'nte', n.id, 'nte_result', v_result));
  PERFORM private.notify_employee(p_employee, 'TIME_CORRECTED', 'Your time-in was corrected',
    'Your time-in on ' || to_char(p_date, 'Dy, Mon FMDD') || ' is now ' || v_now || ' (was ' || v_was || '). Reason: ' || v_reason
    || CASE v_result WHEN 'CANCELLED' THEN '. Your Late NTE for that day is cancelled.' WHEN 'UPDATED' THEN '. Your Late NTE now shows ' || v_late || ' minutes.' ELSE '.' END,
    '/time');
  RETURN jsonb_build_object('ok', true, 'nte', v_result, 'late_minutes', coalesce(v_late, 0), 'was', v_was, 'now', v_now);
END $$;
REVOKE ALL ON FUNCTION public.correct_time_in(uuid, date, time, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.correct_time_in(uuid, date, time, text) TO authenticated;

-- On Duty (Home, Time page): a late time-in whose Late NTE was cancelled ("Doesn't count", or a correction) no longer
-- shows as late (CHRIS Dec 2: Sara still showed "36m late" after Doesn't count). Corrected time-ins are flagged. From update-0044.
CREATE OR REPLACE FUNCTION public.on_duty(p_date date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH people AS (
    SELECT s.employee_id, s.branch_id, s.start_time, s.end_time, s.is_off, s.note, s.leave_type FROM public.shifts s
    WHERE s.organization_id = private.current_org_id() AND s.work_date = p_date AND s.state = 'PUBLISHED'
    UNION
    SELECT DISTINCT ON (t.employee_id) t.employee_id, t.branch_id, NULL::time, NULL::time, false, 'Not on the schedule', NULL::text
    FROM public.time_punches t
    WHERE t.organization_id = private.current_org_id() AND t.work_date = p_date
      AND NOT EXISTS (SELECT 1 FROM public.shifts s WHERE s.employee_id = t.employee_id AND s.work_date = p_date AND s.state = 'PUBLISHED' AND NOT s.is_off)
    ORDER BY 1
  ), grace AS (SELECT late_grace_minutes AS g FROM public.organizations WHERE id = private.current_org_id())
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'employee_id', p.employee_id, 'name', e.full_name, 'uid', e.uid, 'position', e.position, 'branch_id', p.branch_id,
      'off', p.is_off, 'leave', p.leave_type, 'start', p.start_time, 'end', p.end_time, 'note', p.note,
      'time_in', i.punched_at, 'time_out', o.punched_at, 'in_photo', i.photo_path, 'in_distance_m', i.distance_m,
      'irregular', (SELECT jsonb_build_object('id', x.id, 'reason', x.reason, 'note', x.note, 'whole_day', x.employee_id IS NULL)
                    FROM public.irregular_days x WHERE x.organization_id = private.current_org_id() AND x.work_date = p_date
                      AND (x.employee_id = p.employee_id OR x.employee_id IS NULL) ORDER BY x.employee_id NULLS LAST LIMIT 1),
      'corrected', i.corrected_by IS NOT NULL,
      'late_min', CASE WHEN p.start_time IS NOT NULL AND i.punched_at IS NOT NULL AND NOT private.is_irregular(p.employee_id, p_date)
                        AND NOT EXISTS (SELECT 1 FROM public.late_ntes n WHERE n.employee_id = p.employee_id AND n.work_date = p_date AND n.state = 'VOID')
                       THEN greatest(0, floor(extract(epoch FROM ((i.punched_at AT TIME ZONE 'Asia/Manila') - (p_date + p.start_time))) / 60)::int
                                       - (SELECT g FROM grace)) END)
    ORDER BY p.is_off, e.full_name), '[]'::jsonb)
  FROM people p JOIN public.employees e ON e.id = p.employee_id
  LEFT JOIN LATERAL (SELECT t.punched_at, t.photo_path, t.distance_m, t.corrected_by FROM public.time_punches t WHERE t.employee_id = p.employee_id AND t.work_date = p_date AND t.kind = 'IN' ORDER BY t.punched_at LIMIT 1) i ON true
  LEFT JOIN LATERAL (SELECT t.punched_at FROM public.time_punches t WHERE t.employee_id = p.employee_id AND t.work_date = p_date AND t.kind = 'OUT' ORDER BY t.punched_at DESC LIMIT 1) o ON true
  WHERE private.can_schedule(p.employee_id)
$$;

SELECT 'update-0109 is installed' AS result;
