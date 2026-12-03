-- update-0116 (CHRIS Dec 3): CMAs (and other clinic staff) see only the bookings of the branch they timed in at today,
-- not every branch's. CSRs, owners and the GM still see and book for all branches. A branch manager still sees their
-- own branch. Staff who haven't timed in today see no bookings until they do.
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regprocedure('public.my_booking_branches()') IS NOT NULL THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
--
-- Running it twice is harmless.

-- The branches whose bookings the current user may see. NULL = every branch (CSRs, owners, the GM, management).
CREATE OR REPLACE FUNCTION private.booking_branch_ids() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN private.can_book() OR private.is_management(private.current_user_id()) THEN NULL
    ELSE ARRAY(SELECT DISTINCT x FROM unnest(
           coalesce(private.time_in_branches(private.my_employee_id(), (now() AT TIME ZONE 'Asia/Manila')::date), '{}'::uuid[])
           || coalesce(private.role_branch_ids(ARRAY['MANAGER'])::uuid[], '{}'::uuid[])) x WHERE x IS NOT NULL) END
$$;
REVOKE ALL ON FUNCTION private.booking_branch_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.booking_branch_ids() TO authenticated;

-- For the Bookings page: {"all": true} or {"all": false, "branches": [...]} (empty = not timed in yet today).
CREATE OR REPLACE FUNCTION public.my_booking_branches() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN private.current_user_id() IS NULL THEN jsonb_build_object('all', false, 'branches', '[]'::jsonb)
    WHEN private.booking_branch_ids() IS NULL THEN jsonb_build_object('all', true)
    ELSE jsonb_build_object('all', false, 'branches', to_jsonb(private.booking_branch_ids())) END
$$;
REVOKE ALL ON FUNCTION public.my_booking_branches() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_booking_branches() TO authenticated;

-- Seeing a booking: every branch for bookers and management, else only today's time-in branch (and a manager's branch).
DROP POLICY IF EXISTS bookings_read ON public.bookings;
CREATE POLICY bookings_read ON public.bookings FOR SELECT TO authenticated
  USING (organization_id = (SELECT private.current_org_id())
    AND ((SELECT private.booking_branch_ids()) IS NULL OR branch_id = ANY ((SELECT private.booking_branch_ids())::uuid[])));

-- Marking a booking (Arriving, Arrived, Log the sale, link an entry) follows the same rule.
CREATE OR REPLACE FUNCTION private.can_see_bookings(p_branch uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.booking_branch_ids() IS NULL OR p_branch = ANY (private.booking_branch_ids())
$$;
REVOKE ALL ON FUNCTION private.can_see_bookings(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_see_bookings(uuid) TO authenticated;

SELECT 'update-0116 is installed' AS result;
