-- update-0117 (audit finding AUD-01, CHRIS Dec 3): the database's "management" check and the "any staff" checks now
-- ask for the same things the app screens already ask for before letting anyone in:
--   * the PIN, when the person has one and has not entered it in this session;
--   * the 2-step sign-in, when the person is an owner, Finance or HR.
-- Before this, private.has_role() enforced both, but private.is_management() and the three "any active role" checks
-- did not. A session with only an owner's password (no authenticator code), or a GM session that skipped the PIN, could
-- call the database directly and read bookings and expenses, void an expense or delete a client visit.
-- Nothing changes for anyone who signs in the normal way: the app already sends them to the 2-step or PIN screen first.
-- Asking "is THAT OTHER person management?" (who gets a notice, whose change saves at once) is unchanged.
-- Run update-0116 first. Safe to run again.
-- SQL Editor: https://supabase.com/dashboard/project/bnopatuopnenbdhrecdt/sql/new
--
-- Already run? Paste this line alone first (changes nothing):
--   SELECT CASE WHEN to_regprocedure('private.session_ok()') IS NOT NULL THEN 'ALREADY RUN: tick the box on your To-Do' ELSE 'NOT RUN YET: run the whole file' END AS result;
-- Undo: update-0117-undo.sql puts every check back exactly as it was.

BEGIN;

DO $$
BEGIN
  IF to_regprocedure('private.booking_branch_ids()') IS NULL THEN
    RAISE EXCEPTION 'STOP: run update-0116 first. Nothing was changed.';
  END IF;
END $$;

-- True when this session has done everything the app screens require: PIN entered (if the person has a PIN) and
-- 2-step sign-in done (if the person is an owner, Finance or HR). Same rule as requireAccess() in the app.
CREATE OR REPLACE FUNCTION private.session_ok() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.pin_ok() AND (private.has_mfa() OR NOT EXISTS (
    SELECT 1 FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id
    WHERE u.auth_subject = auth.uid() AND u.active AND g.revoked_at IS NULL AND g.role_code IN ('OWNER','FINANCE','HR')))
$$;
REVOKE ALL ON FUNCTION private.session_ok() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.session_ok() TO authenticated;

-- "Does this person hold an owner or GM role?" The plain question, whoever is asking and whatever their session.
-- Used where the answer is a fact about the person, not a permission (which chat groups they belong to).
CREATE OR REPLACE FUNCTION private.has_management_grant(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.role_grants g WHERE g.user_id = p_user AND g.revoked_at IS NULL
                 AND g.branch_id IS NULL AND g.role_code IN ('OWNER','MANAGER'))
$$;
REVOKE ALL ON FUNCTION private.has_management_grant(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.has_management_grant(uuid) TO authenticated;

-- Chat groups: owners and the GM belong to every branch group because of their role, not because of this session.
-- Without this, opening Chat before the PIN or 2-step would take them out of the branch groups and lose their place.
-- Only that one question inside chat_sync is changed; the rest of the function is kept exactly as it is.
DO $u$
DECLARE d text; hits int;
BEGIN
  d := pg_get_functiondef('private.chat_sync(uuid)'::regprocedure);
  IF position('private.has_management_grant(p_user)' in d) > 0 THEN RETURN; END IF;
  SELECT count(*) INTO hits FROM regexp_matches(d, 'private\.is_management\(p_user\)', 'g');
  IF hits <> 1 THEN
    RAISE EXCEPTION 'STOP: the chat group line was found % times (expected 1). Nothing was changed. Send this message to Claude.', hits;
  END IF;
  EXECUTE replace(d, 'private.is_management(p_user)', 'private.has_management_grant(p_user)');
END $u$;

-- Owners and the GM. When the question is about the signed-in person, the session must also be complete.
CREATE OR REPLACE FUNCTION private.is_management(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.has_management_grant(p_user)
     AND (p_user IS DISTINCT FROM private.current_user_id() OR private.session_ok())
$$;

-- "Anyone with an active role": the live bookings board, the Client archive and the Social media folders.
CREATE OR REPLACE FUNCTION private.can_view_bookings() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.session_ok() AND EXISTS (SELECT 1 FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id
                 WHERE g.user_id = private.current_user_id() AND g.revoked_at IS NULL AND u.organization_id = private.current_org_id())
$$;

CREATE OR REPLACE FUNCTION private.can_see_archive(p_branch uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.session_ok() AND EXISTS (SELECT 1 FROM public.role_grants g WHERE g.user_id = private.current_user_id() AND g.revoked_at IS NULL)
$$;

CREATE OR REPLACE FUNCTION private.can_see_social() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.session_ok() AND EXISTS (SELECT 1 FROM public.role_grants g WHERE g.user_id = private.current_user_id() AND g.revoked_at IS NULL)
$$;

-- update-0116's list of branches whose bookings a person may see: nothing until the session is complete.
CREATE OR REPLACE FUNCTION private.booking_branch_ids() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN NOT private.session_ok() THEN '{}'::uuid[]
    WHEN private.can_book() OR private.is_management(private.current_user_id()) THEN NULL
    ELSE ARRAY(SELECT DISTINCT x FROM unnest(
           coalesce(private.time_in_branches(private.my_employee_id(), (now() AT TIME ZONE 'Asia/Manila')::date), '{}'::uuid[])
           || coalesce(private.role_branch_ids(ARRAY['MANAGER'])::uuid[], '{}'::uuid[])) x WHERE x IS NOT NULL) END
$$;

COMMIT;

SELECT CASE WHEN to_regprocedure('private.session_ok()') IS NOT NULL THEN 'update-0117 is installed'
            ELSE 'NOT installed: nothing was changed. Send the red message to Claude.' END AS result;
