-- update-0115 (CHRIS Dec 3, 7:17 PM): staff who timed in today can still add to the Service log after they time out
-- (e.g. a client they forgot to log before leaving). Staff who never timed in today still can't; owners and the GM
-- always can. A shift past midnight (update-0114) counts too while it is still open. Owner/GM sign-off is unchanged.
-- Safe to run more than once.
-- Already run? (read-only):
-- select case when pg_get_functiondef('private.on_duty(uuid)'::regprocedure) like '%update-0115%' then 'ALREADY RUN: tick the box on your To-Do' else 'NOT RUN YET: run the rest of this file' end as result;

CREATE OR REPLACE FUNCTION private.on_duty(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  -- update-0115: timed in today (even if timed out since), or still on an open shift from before midnight.
  SELECT EXISTS (SELECT 1 FROM public.employees e WHERE e.app_user_id = p_user AND e.active
    AND (EXISTS (SELECT 1 FROM public.time_punches t WHERE t.employee_id = e.id AND t.kind = 'IN'
                 AND t.work_date = (now() AT TIME ZONE 'Asia/Manila')::date)
         OR (SELECT t.kind = 'IN' AND t.punched_at > now() - interval '20 hours' FROM public.time_punches t
             WHERE t.employee_id = e.id ORDER BY t.punched_at DESC LIMIT 1)))
$$;
REVOKE ALL ON FUNCTION private.on_duty(uuid) FROM PUBLIC, anon, authenticated;

SELECT 'update-0115 is installed' AS result;
