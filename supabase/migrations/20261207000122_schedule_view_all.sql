-- update-0122 (CHRIS Dec 7): CMAs see the whole approved weekly schedule, view only.
-- Before: staff saw only the published days of coworkers at their own branch. Now everyone with a login sees every
-- clinic's PUBLISHED week (all branches, all CMAs). Drafts, usual schedules and editing stay with owners, the GM and
-- branch managers, exactly as before. Only public.week_schedule changes.
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN position('mine AS' in pg_get_functiondef('public.week_schedule(date)'::regprocedure)) = 0 THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
--
-- Running it twice is harmless.

CREATE OR REPLACE FUNCTION public.week_schedule(p_monday date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH me AS (SELECT private.my_employee_id() AS id),
  wk AS (
    SELECT s.* FROM public.shifts s
    WHERE s.organization_id = private.current_org_id() AND s.work_date BETWEEN p_monday AND p_monday + 6
      AND private.is_cma_employee(s.employee_id)
      AND (private.can_schedule(s.employee_id) OR s.state = 'PUBLISHED')
  ), ppl AS (
    SELECT e.id, e.full_name, e.position, e.branch_id, private.can_schedule(e.id) AS can_edit,
           coalesce(nullif(btrim(e.nickname), ''), nullif(btrim((SELECT d.data ->> 'nickname' FROM public.employee_details d WHERE d.employee_id = e.id)), '')) AS nick,
           private.is_csr_employee(e.id) AS csr FROM public.employees e
    WHERE e.organization_id = private.current_org_id() AND e.active AND private.is_cma_employee(e.id)
      AND (private.can_schedule(e.id) OR e.id IN (SELECT employee_id FROM wk) OR e.id = (SELECT id FROM me))
  )
  SELECT jsonb_build_object(
    'me', (SELECT id FROM me),
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'position', p.position, 'branch_id', p.branch_id,
        'can_edit', p.can_edit, 'csr', p.csr, 'nick', p.nick,
        'pattern', CASE WHEN p.can_edit THEN (SELECT jsonb_build_object('branch_id', sp.branch_id, 'days_off', sp.days_off,
                         'start', to_char(sp.start_time, 'HH24:MI'), 'end', to_char(sp.end_time, 'HH24:MI'))
                         FROM public.schedule_patterns sp WHERE sp.employee_id = p.id) END)
        ORDER BY p.full_name) FROM ppl p), '[]'::jsonb),
    'shifts', coalesce((SELECT jsonb_agg(jsonb_build_object('employee_id', w.employee_id, 'date', w.work_date, 'off', w.is_off,
        'branch_id', w.branch_id, 'start', to_char(w.start_time, 'HH24:MI'), 'end', to_char(w.end_time, 'HH24:MI'),
        'state', w.state, 'note', w.note, 'leave', w.leave_type)) FROM wk w), '[]'::jsonb),
    'requests', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'employee_id', r.employee_id, 'name', e.full_name,
        'date', r.work_date, 'other_employee_id', r.other_employee_id, 'other_name', o.full_name, 'other_date', r.other_date,
        'reason', r.reason, 'mine', r.requested_by = private.current_user_id(), 'coworker_state', r.coworker_state,
        'can_respond', r.kind = 'SWAP' AND r.coworker_state = 'WAITING' AND r.other_employee_id = me.id,
        'can_decide', CASE WHEN r.kind = 'SWAP'
            THEN r.coworker_state = 'ACCEPTED' AND private.swap_approver(r.employee_id, r.other_employee_id)
            ELSE private.can_schedule(r.employee_id) AND r.requested_by <> private.current_user_id() END,
        'created_at', r.created_at) ORDER BY r.created_at)
        FROM public.schedule_requests r JOIN public.employees e ON e.id = r.employee_id
        LEFT JOIN public.employees o ON o.id = r.other_employee_id, me
        WHERE r.organization_id = private.current_org_id() AND r.state = 'PENDING'
          AND (r.requested_by = private.current_user_id() OR r.other_employee_id = me.id OR private.can_schedule(r.employee_id)
               OR private.has_role(ARRAY['OWNER'], NULL) OR private.is_gm())), '[]'::jsonb))
$$;

SELECT 'update-0122 is installed' AS result;
