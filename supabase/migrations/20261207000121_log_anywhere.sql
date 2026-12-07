-- update-0121 (CHRIS Dec 7, 12:35 PM): "Remove all restrictions including login check and branch check for logging in
-- Sales. All waiver approvals are checked daily anyway." Staff are reassigned mid-day and time-in sometimes fails, so:
--   1. No time-in needed to add to the Service log (removes the update-0054 / update-0115 check).
--   2. No time-in branch check: Done by and Assisted by may be logged at any branch, whatever branch they timed in at
--      (removes the update-0097 check).
-- Who may log is unchanged: staff with a Service log role (CMAs at every clinic since update-0092); owner/GM sign-off,
-- photos and waiver rules are unchanged. Safe to run more than once. Undo: update-0121-undo.sql.
-- Already run? (read-only):
-- select case when not exists (select 1 from pg_trigger where tgname in ('service_logs_on_duty','service_logs_branch_today')) then 'ALREADY RUN: tick the box on your To-Do' else 'NOT RUN YET: run the rest of this file' end as result;

DROP TRIGGER IF EXISTS service_logs_on_duty ON public.service_logs;
DROP TRIGGER IF EXISTS service_logs_branch_today ON public.service_logs;

-- The Service log page asks this before showing the entry form: now true for everyone who may log somewhere.
CREATE OR REPLACE FUNCTION public.can_log_services_now() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.can_log_somewhere() -- update-0121: no time-in needed
$$;
REVOKE ALL ON FUNCTION public.can_log_services_now() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_log_services_now() TO authenticated;

SELECT 'update-0121 is installed' AS result;
