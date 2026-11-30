-- update-0107 (speed, Nov 29 2026). No change to who can see or do what: only HOW the same rules are checked.
--
-- Why: every table's read rule called private.has_role(...) / private.current_org_id() once for EVERY row. Each call runs
-- its own small queries, so reading 1,400 service log entries took about 0.2-0.5 s inside the database before any page could
-- show them, and it grows with every entry logged. Postgres works out "(SELECT f())" once per query, so the rules below are
-- the same rules written that way:
--   * private.f() with no row value                    ->  (SELECT private.f())
--   * private.has_role(roles, branch_id)               ->  (SELECT private.has_role_global(roles)) OR branch_id = ANY ((SELECT private.role_branch_ids(roles))::uuid[])
--   * private.can_see_bookings(branch_id)               ->  the same, spelled out (can_book() OR has_role(MANAGER/CLINICIAN/CASHIER, branch))
--   * private.can_schedule(employee_id)                 ->  employee_id = ANY ((SELECT private.schedulable_employee_ids())::uuid[])
-- tests/db/rls_speed.test.ts checks the new helpers give exactly has_role's answers for every role, branch and sign-in state.

-- update-0107 (speed): the same access rules as private.has_role, in a form Postgres can work out ONCE per query
-- instead of once for every row it reads. Nothing anyone may see or change is different.
--   has_role(roles, b)  =  has_role_global(roles)  OR  b = ANY (role_branch_ids(roles))

-- Does this person hold one of these roles company-wide (a grant with no branch)? Same checks as has_role(roles, NULL).
CREATE OR REPLACE FUNCTION private.has_role_global(p_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.role_grants g
    JOIN public.app_users u ON u.id = g.user_id
    WHERE u.auth_subject = auth.uid()
      AND u.active
      AND g.revoked_at IS NULL
      AND g.role_code = ANY (p_roles)
      AND g.branch_id IS NULL
      AND (g.role_code NOT IN ('OWNER','FINANCE','HR') OR private.has_mfa())
  ) AND private.pin_ok()
$$;

-- The branches where this person holds one of these roles through a branch grant. A CLINICIAN branch grant covers every
-- open clinic of the same company (update-0092), exactly as in has_role. Empty when the PIN step isn't done.
CREATE OR REPLACE FUNCTION private.role_branch_ids(p_roles text[])
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN NOT private.pin_ok() THEN '{}'::uuid[] ELSE coalesce((
    SELECT array_agg(DISTINCT x.id) FROM (
      SELECT g.branch_id AS id
      FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id
      WHERE u.auth_subject = auth.uid() AND u.active AND g.revoked_at IS NULL
        AND g.role_code = ANY (p_roles) AND g.branch_id IS NOT NULL
        AND (g.role_code NOT IN ('OWNER','FINANCE','HR') OR private.has_mfa())
      UNION
      SELECT b.id
      FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id
      JOIN public.branches b2 ON b2.id = g.branch_id
      JOIN public.branches b ON b.organization_id = b2.organization_id AND b.kind = 'CLINIC' AND b.active
      WHERE u.auth_subject = auth.uid() AND u.active AND g.revoked_at IS NULL
        AND g.role_code = 'CLINICIAN' AND 'CLINICIAN' = ANY (p_roles)
    ) x), '{}'::uuid[]) END
$$;

-- The employees whose schedule / time clock rows this person may manage: the same rule as private.can_schedule(e).
CREATE OR REPLACE FUNCTION private.schedulable_employee_ids()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(array_agg(e.id), '{}'::uuid[]) FROM public.employees e
  WHERE e.organization_id = private.current_org_id()
    AND (private.has_role(ARRAY['OWNER'], NULL) OR private.has_role(ARRAY['OWNER','MANAGER'], e.branch_id))
$$;

REVOKE ALL ON FUNCTION private.has_role_global(text[]), private.role_branch_ids(text[]), private.schedulable_employee_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_role_global(text[]), private.role_branch_ids(text[]), private.schedulable_employee_ids() TO authenticated;

-- Read rules, same conditions written to be worked out once per query.
ALTER POLICY "ad_spend_monthly_read" ON public."ad_spend_monthly"
  USING (((organization_id = (SELECT private.current_org_id())) AND (private.is_management((SELECT private.current_user_id())) OR (SELECT private.has_role(ARRAY['FINANCE'::text, 'AUDITOR'::text], NULL::uuid)))));

ALTER POLICY "users_read" ON public."app_users"
  USING (((id = (SELECT private.current_user_id())) OR ((organization_id = (SELECT private.current_org_id())) AND (SELECT private.has_role(ARRAY['OWNER'::text], NULL::uuid)))));

ALTER POLICY "users_read_gm" ON public."app_users"
  USING (((organization_id = (SELECT private.current_org_id())) AND (SELECT private.is_gm())));

ALTER POLICY "users_read_pending" ON public."app_users"
  USING (((organization_id = (SELECT private.current_org_id())) AND (join_status = 'PENDING'::text) AND (SELECT private.has_role(ARRAY['MANAGER'::text], NULL::uuid))));

ALTER POLICY "approvals_read" ON public."approval_requests"
  USING (((initiator_id = (SELECT private.current_user_id())) OR (approver_id = (SELECT private.current_user_id())) OR (SELECT private.has_role(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text], NULL::uuid)) OR ((branch_id IS NOT NULL) AND ((SELECT private.has_role_global(ARRAY['MANAGER'::text])) OR branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['MANAGER'::text]))::uuid[])))));

ALTER POLICY "audit_read" ON public."audit_events"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((SELECT private.has_role(ARRAY['OWNER'::text, 'AUDITOR'::text], NULL::uuid)) OR ((branch_id IS NOT NULL) AND ((SELECT private.has_role_global(ARRAY['MANAGER'::text])) OR branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['MANAGER'::text]))::uuid[]))))));

ALTER POLICY "backjob_cases_read" ON public."backjob_cases"
  USING (((organization_id = (SELECT private.current_org_id())) AND private.is_management((SELECT private.current_user_id()))));

ALTER POLICY "backjob_tags_read" ON public."backjob_tags"
  USING (((organization_id = (SELECT private.current_org_id())) AND private.is_management((SELECT private.current_user_id()))));

ALTER POLICY "booking_followups_read" ON public."booking_followups"
  USING (((organization_id = (SELECT private.current_org_id())) AND (SELECT private.can_book())));

ALTER POLICY "bookings_read" ON public."bookings"
  USING (((organization_id = (SELECT private.current_org_id())) AND (((SELECT private.can_book()) OR (SELECT private.has_role_global(ARRAY['MANAGER'::text, 'CLINICIAN'::text, 'CASHIER'::text])) OR branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['MANAGER'::text, 'CLINICIAN'::text, 'CASHIER'::text]))::uuid[])) OR (SELECT private.can_view_bookings()))));

ALTER POLICY "branch_read" ON public."branches"
  USING ((organization_id = (SELECT private.current_org_id())));

ALTER POLICY "cola_requests_read" ON public."cola_requests"
  USING (((organization_id = (SELECT private.current_org_id())) AND (SELECT private.can_payroll())));

ALTER POLICY "commission_lines_read" ON public."commission_lines"
  USING (((EXISTS ( SELECT 1
   FROM service_logs l
  WHERE ((l.id = commission_lines.service_log_id) AND (l.organization_id = (SELECT private.current_org_id())) AND ((SELECT private.has_role_global(ARRAY['OWNER'::text, 'FINANCE'::text, 'MANAGER'::text, 'HR'::text, 'AUDITOR'::text])) OR l.branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['OWNER'::text, 'FINANCE'::text, 'MANAGER'::text, 'HR'::text, 'AUDITOR'::text]))::uuid[]))))) OR (EXISTS ( SELECT 1
   FROM employees e
  WHERE ((e.id = commission_lines.employee_id) AND (e.app_user_id = (SELECT private.current_user_id())))))));

ALTER POLICY "commission_paid_read" ON public."commission_paid"
  USING ((SELECT private.can_payroll()));

ALTER POLICY "documents_read" ON public."documents"
  USING (((organization_id = (SELECT private.current_org_id())) AND (removed_at IS NULL)));

ALTER POLICY "detail_submissions_read" ON public."employee_detail_submissions"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((user_id = (SELECT private.current_user_id())) OR (SELECT private.has_role(ARRAY['OWNER'::text], NULL::uuid)) OR (SELECT private.is_gm()))));

ALTER POLICY "employee_details_read" ON public."employee_details"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((SELECT private.has_role(ARRAY['OWNER'::text], NULL::uuid)) OR (SELECT private.is_gm()) OR (EXISTS ( SELECT 1
   FROM employees e
  WHERE ((e.id = employee_details.employee_id) AND (e.app_user_id = (SELECT private.current_user_id()))))))));

ALTER POLICY "employees_read" ON public."employees"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((SELECT private.has_role(ARRAY['OWNER'::text, 'FINANCE'::text, 'HR'::text, 'AUDITOR'::text], NULL::uuid)) OR ((SELECT private.has_role_global(ARRAY['OWNER'::text, 'FINANCE'::text, 'MANAGER'::text, 'CASHIER'::text, 'CLINICIAN'::text, 'HR'::text, 'INVENTORY'::text])) OR branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['OWNER'::text, 'FINANCE'::text, 'MANAGER'::text, 'CASHIER'::text, 'CLINICIAN'::text, 'HR'::text, 'INVENTORY'::text]))::uuid[])) OR (app_user_id = (SELECT private.current_user_id())))));

ALTER POLICY "expense_categories_read" ON public."expense_categories"
  USING (((organization_id = (SELECT private.current_org_id())) AND (SELECT private.can_see_expenses())));

ALTER POLICY "expenses_read" ON public."expenses"
  USING (((organization_id = (SELECT private.current_org_id())) AND (SELECT private.can_see_expenses())));

ALTER POLICY "historical_sales_read" ON public."historical_sales"
  USING (((SELECT private.has_role_global(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text, 'CASHIER'::text])) OR branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text, 'CASHIER'::text]))::uuid[])));

ALTER POLICY "holidays_read" ON public."holidays"
  USING ((organization_id = (SELECT private.current_org_id())));

ALTER POLICY "import_batches_read" ON public."import_batches"
  USING (((SELECT private.has_role_global(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text])) OR branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text]))::uuid[])));

ALTER POLICY "import_rows_read" ON public."import_rows"
  USING ((EXISTS ( SELECT 1
   FROM import_batches b
  WHERE ((b.id = import_rows.batch_id) AND ((SELECT private.has_role_global(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text])) OR b.branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text]))::uuid[]))))));

ALTER POLICY "signoffs_read" ON public."import_signoffs"
  USING ((EXISTS ( SELECT 1
   FROM import_batches b
  WHERE ((b.id = import_signoffs.batch_id) AND ((SELECT private.has_role_global(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text])) OR b.branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text]))::uuid[]))))));

ALTER POLICY "incident_reports_read" ON public."incident_reports"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((employee_id = ANY ((SELECT private.schedulable_employee_ids())::uuid[])) OR ((employee_id = (SELECT private.my_employee_id())) AND (state <> 'DRAFT'::text)))));

ALTER POLICY "irregular_days_read" ON public."irregular_days"
  USING ((organization_id = (SELECT private.current_org_id())));

ALTER POLICY "late_ntes_read" ON public."late_ntes"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((employee_id = ANY ((SELECT private.schedulable_employee_ids())::uuid[])) OR (employee_id = (SELECT private.my_employee_id())))));

ALTER POLICY "leave_requests_read" ON public."leave_requests"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((employee_id = (SELECT private.my_employee_id())) OR (SELECT private.has_role(ARRAY['OWNER'::text], NULL::uuid)) OR (SELECT private.is_gm()) OR (employee_id = ANY ((SELECT private.schedulable_employee_ids())::uuid[])))));

ALTER POLICY "notifications_own" ON public."notifications"
  USING ((user_id = (SELECT private.current_user_id())));

ALTER POLICY "org_read" ON public."organizations"
  USING ((id = (SELECT private.current_org_id())));

ALTER POLICY "pay_settings_read" ON public."pay_settings"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((SELECT private.can_payroll()) OR (employee_id = (SELECT private.my_employee_id())))));

ALTER POLICY "payment_checks_read" ON public."payment_checks"
  USING (((organization_id = (SELECT private.current_org_id())) AND private.can_see_payment_proof(service_log_id)));

ALTER POLICY "payment_proofs_read" ON public."payment_proofs"
  USING (((organization_id = (SELECT private.current_org_id())) AND private.can_see_payment_proof(service_log_id)));

ALTER POLICY "payroll_runs_read" ON public."payroll_runs"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((SELECT private.can_payroll()) OR (state = 'FINAL'::text))));

ALTER POLICY "payslip_adjustments_read" ON public."payslip_adjustments"
  USING (((organization_id = (SELECT private.current_org_id())) AND (SELECT private.can_payroll())));

ALTER POLICY "payslips_read" ON public."payslips"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((SELECT private.can_payroll()) OR ((employee_id = (SELECT private.my_employee_id())) AND (EXISTS ( SELECT 1
   FROM payroll_runs r
  WHERE ((r.id = payslips.run_id) AND (r.state = 'FINAL'::text))))))));

ALTER POLICY "locks_read" ON public."period_locks"
  USING (((SELECT private.has_role_global(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text, 'HR'::text])) OR branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text, 'HR'::text]))::uuid[])));

ALTER POLICY "profile_photos_read" ON public."profile_photos"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((user_id = (SELECT private.current_user_id())) OR (SELECT private.has_role(ARRAY['OWNER'::text], NULL::uuid)) OR (SELECT private.is_gm()))));

ALTER POLICY "promo_clients_read" ON public."promo_clients"
  USING (((organization_id = (SELECT private.current_org_id())) AND private.is_management((SELECT private.current_user_id()))));

ALTER POLICY "promo_posts_read" ON public."promo_posts"
  USING (((organization_id = (SELECT private.current_org_id())) AND private.is_poster((SELECT private.current_user_id()))));

ALTER POLICY "promos_read" ON public."promos"
  USING (((organization_id = (SELECT private.current_org_id())) AND private.is_management((SELECT private.current_user_id()))));

ALTER POLICY "grants_read" ON public."role_grants"
  USING (((user_id = (SELECT private.current_user_id())) OR (SELECT private.has_role(ARRAY['OWNER'::text], NULL::uuid))));

ALTER POLICY "sales_corrections_read" ON public."sales_corrections"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((SELECT private.has_role_global(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text])) OR branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text]))::uuid[]))));

ALTER POLICY "day_status_read" ON public."sales_day_status"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((SELECT private.has_role_global(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text, 'CASHIER'::text])) OR branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['OWNER'::text, 'FINANCE'::text, 'AUDITOR'::text, 'MANAGER'::text, 'CASHIER'::text]))::uuid[]))));

ALTER POLICY "schedule_patterns_read" ON public."schedule_patterns"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((employee_id = ANY ((SELECT private.schedulable_employee_ids())::uuid[])) OR (employee_id = (SELECT private.my_employee_id())))));

ALTER POLICY "schedule_requests_read" ON public."schedule_requests"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((requested_by = (SELECT private.current_user_id())) OR (other_employee_id = (SELECT private.my_employee_id())) OR (employee_id = ANY ((SELECT private.schedulable_employee_ids())::uuid[])))));

ALTER POLICY "service_log_sources_read" ON public."service_log_sources"
  USING (((organization_id = (SELECT private.current_org_id())) AND (private.is_management((SELECT private.current_user_id())) OR (SELECT private.has_role(ARRAY['FINANCE'::text, 'AUDITOR'::text], NULL::uuid)))));

ALTER POLICY "service_logs_read" ON public."service_logs"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((SELECT private.has_role_global(ARRAY['OWNER'::text, 'FINANCE'::text, 'MANAGER'::text, 'CASHIER'::text, 'CLINICIAN'::text, 'HR'::text, 'AUDITOR'::text])) OR branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['OWNER'::text, 'FINANCE'::text, 'MANAGER'::text, 'CASHIER'::text, 'CLINICIAN'::text, 'HR'::text, 'AUDITOR'::text]))::uuid[]))));

ALTER POLICY "services_read" ON public."services"
  USING ((organization_id = (SELECT private.current_org_id())));

ALTER POLICY "shifts_read" ON public."shifts"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((state = 'PUBLISHED'::text) OR (employee_id = ANY ((SELECT private.schedulable_employee_ids())::uuid[])))));

ALTER POLICY "invites_read" ON public."staff_invites"
  USING (((organization_id = (SELECT private.current_org_id())) AND (SELECT private.has_role(ARRAY['OWNER'::text], NULL::uuid))));

ALTER POLICY "time_punches_read" ON public."time_punches"
  USING (((organization_id = (SELECT private.current_org_id())) AND ((user_id = (SELECT private.current_user_id())) OR (employee_id = ANY ((SELECT private.schedulable_employee_ids())::uuid[])))));

-- daily_sales_status: the branch check ran once per service entry (planner pushed it into the list); now once per call.
CREATE OR REPLACE FUNCTION public.daily_sales_status(p_start date, p_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_org uuid := private.current_org_id();
BEGIN
  IF v_org IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start OR p_end - p_start > 800 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BAD_REQUEST');
  END IF;
  RETURN jsonb_build_object('ok', true,
    'second_signoff', coalesce((SELECT require_second_signoff FROM public.organizations WHERE id = v_org), true),
    'branches', coalesce((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name,
        'can_enter', private.has_role(ARRAY['OWNER','FINANCE','MANAGER'], b.id),
        'self_publish', private.daily_self_publish(b.id),
        'can_approve', private.has_role(ARRAY['OWNER','FINANCE'], b.id)) ORDER BY b.name)
      FROM public.branches b WHERE b.organization_id = v_org AND b.kind = 'CLINIC' AND b.active
        AND private.has_role(ARRAY['OWNER','FINANCE','AUDITOR','MANAGER'], b.id)), '[]'::jsonb),
    'days', coalesce((
      SELECT jsonb_agg(jsonb_build_array(x.branch_id, x.d, x.recorded, x.mark, x.staged, x.service) ORDER BY x.d, x.branch_id)
      FROM (
        SELECT k.branch_id, k.d,
          (SELECT sum(s.gross_cents) FROM public.historical_sales s WHERE s.branch_id = k.branch_id AND s.posting_date = k.d AND s.reversed_at IS NULL) AS recorded,
          (SELECT m.status FROM public.sales_day_status m WHERE m.branch_id = k.branch_id AND m.business_date = k.d AND m.state <> 'REJECTED' LIMIT 1) AS mark,
          EXISTS (SELECT 1 FROM public.import_rows r JOIN public.import_batches bt ON bt.id = r.batch_id
                  WHERE bt.branch_id = k.branch_id AND bt.state = 'STAGED' AND r.posting_date = k.d) AS staged,
          (SELECT sum(l.amount_paid_cents) FROM public.service_logs l WHERE l.branch_id = k.branch_id AND l.service_date = k.d AND l.state <> 'REJECTED') AS service
        FROM (
          SELECT DISTINCT branch_id, posting_date AS d FROM public.historical_sales
            WHERE reversed_at IS NULL AND posting_date BETWEEN p_start AND p_end
          UNION SELECT DISTINCT branch_id, business_date FROM public.sales_day_status WHERE state <> 'REJECTED' AND business_date BETWEEN p_start AND p_end
          UNION SELECT DISTINCT bt.branch_id, r.posting_date FROM public.import_rows r JOIN public.import_batches bt ON bt.id = r.batch_id
            WHERE bt.state = 'STAGED' AND r.posting_date BETWEEN p_start AND p_end
          UNION SELECT DISTINCT branch_id, service_date FROM public.service_logs WHERE state <> 'REJECTED' AND service_date BETWEEN p_start AND p_end
        ) k
        JOIN public.branches b ON b.id = k.branch_id AND b.organization_id = v_org
        -- update-0107 (speed): the same check, worked out once for the whole list instead of once per service entry.
        WHERE ((SELECT private.has_role_global(ARRAY['OWNER','FINANCE','AUDITOR','MANAGER'])) OR k.branch_id = ANY ((SELECT private.role_branch_ids(ARRAY['OWNER','FINANCE','AUDITOR','MANAGER']))::uuid[]))
      ) x), '[]'::jsonb),
    'corrections', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'branch_id', c.branch_id, 'date', c.business_date,
        'old_cents', c.old_cents, 'new_cents', c.new_cents, 'reason', c.reason, 'requested_by', u.display_name,
        'mine', c.requested_by = private.current_user_id()) ORDER BY c.requested_at)
      FROM public.sales_corrections c JOIN public.app_users u ON u.id = c.requested_by
      WHERE c.organization_id = v_org AND c.state = 'PENDING'
        AND private.has_role(ARRAY['OWNER','FINANCE','AUDITOR','MANAGER'], c.branch_id)), '[]'::jsonb));
END $function$;
