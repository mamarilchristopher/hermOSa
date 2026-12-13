-- update-0136 (v1.21.0, CHRIS Dec 13 2026): Cash Advance page, cash advance deductions on payslips, SSS loan note.
--   * Staff ask for a cash advance in the app. The usual most is 1 month of basic pay (with what they still owe);
--     more can be asked and management (owners, GM) may still approve it. Management gets a notice; the answer goes
--     back to the person.
--   * Approval is not the money: management records the amount actually handed over or transferred, and the person
--     confirms that is what they received (or says it is different). Deductions start only after they confirm.
--   * Each cash advance is deducted on the 15th payslip, the end-of-month payslip, or both, a set amount each time,
--     until the balance is zero. Staff can ask to skip this cutoff's deduction; management approves (or skips it
--     directly). The payslip shows the deduction, the total and the balance left.
--   * Cash advances from before the app (payroll file) are recorded with what was already paid.
--   * SSS loans: NOT deducted yet (amounts to be confirmed by Accounting). Payslips of staff with one carry a note.
-- CHECK FIRST (changes nothing):
-- select case when to_regclass('public.cash_advances') is null then 'NOT RUN YET: run the rest of this file' else 'ALREADY RUN' end as result;

-- ---------------------------------------------------------------- tables
CREATE TABLE IF NOT EXISTS public.cash_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  employee_id uuid NOT NULL REFERENCES public.employees(id),
  state text NOT NULL DEFAULT 'PENDING'
    CHECK (state IN ('PENDING','APPROVED','DECLINED','CANCELLED','GIVEN','DISPUTED','ACTIVE','PAID')),
  requested_cents bigint NOT NULL CHECK (requested_cents > 0 AND requested_cents <= 100000000),
  reason text CHECK (reason IS NULL OR length(reason) <= 500),
  limit_cents bigint,                      -- 1 month basic pay when asked (the usual most)
  owed_cents bigint NOT NULL DEFAULT 0,    -- what they still owed on other cash advances when asked
  requested_by uuid REFERENCES public.app_users(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  approved_cents bigint CHECK (approved_cents IS NULL OR approved_cents > 0),
  decided_by uuid REFERENCES public.app_users(id),
  decided_at timestamptz,
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 300),
  per_cutoff_cents bigint NOT NULL CHECK (per_cutoff_cents > 0 AND per_cutoff_cents <= 100000000),
  deduct_on text NOT NULL DEFAULT 'BOTH' CHECK (deduct_on IN ('FIRST','SECOND','BOTH')),  -- 15th, end of month, both
  start_period date CHECK (start_period IS NULL OR extract(day FROM start_period) IN (1, 16)),  -- first cutoff to deduct
  given_cents bigint CHECK (given_cents IS NULL OR given_cents > 0),
  given_on date,
  given_method text CHECK (given_method IS NULL OR given_method IN ('CASH','TRANSFER')),
  given_note text CHECK (given_note IS NULL OR length(given_note) <= 300),
  given_by uuid REFERENCES public.app_users(id),
  given_at timestamptz,
  confirmed_at timestamptz,
  dispute_note text CHECK (dispute_note IS NULL OR length(dispute_note) <= 300),
  paid_before_cents bigint NOT NULL DEFAULT 0 CHECK (paid_before_cents >= 0),  -- paid outside the app (payroll file)
  legacy boolean NOT NULL DEFAULT false,
  closed_at timestamptz
);
CREATE INDEX IF NOT EXISTS cash_advances_emp ON public.cash_advances (employee_id, state);

-- Every peso paid back: from a final payslip, or handed back in cash.
CREATE TABLE IF NOT EXISTS public.cash_advance_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  cash_advance_id uuid NOT NULL REFERENCES public.cash_advances(id),
  kind text NOT NULL CHECK (kind IN ('PAYSLIP','CASH')),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  paid_on date NOT NULL,
  payslip_id uuid REFERENCES public.payslips(id),
  note text CHECK (note IS NULL OR length(note) <= 300),
  created_by uuid REFERENCES public.app_users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cash_advance_id, payslip_id)
);
CREATE INDEX IF NOT EXISTS cash_advance_payments_ca ON public.cash_advance_payments (cash_advance_id);

-- No deduction on one cutoff for one person (asked by them and approved, or set by management).
CREATE TABLE IF NOT EXISTS public.cash_advance_skips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  employee_id uuid NOT NULL REFERENCES public.employees(id),
  period_start date NOT NULL CHECK (extract(day FROM period_start) IN (1, 16)),
  state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','APPROVED','DECLINED','CANCELLED')),
  reason text CHECK (reason IS NULL OR length(reason) <= 300),
  requested_by uuid REFERENCES public.app_users(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES public.app_users(id),
  decided_at timestamptz,
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 300),
  UNIQUE (employee_id, period_start)
);

-- SSS loans: only noted for now (Accounting to confirm the amounts). deduct stays false until the rules are set.
CREATE TABLE IF NOT EXISTS public.sss_loans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  employee_id uuid NOT NULL REFERENCES public.employees(id),
  amount_cents bigint CHECK (amount_cents IS NULL OR amount_cents > 0),  -- as given, not confirmed
  schedule text NOT NULL DEFAULT 'FIRST' CHECK (schedule IN ('FIRST','SECOND','BOTH')),
  deduct boolean NOT NULL DEFAULT false,
  note text CHECK (note IS NULL OR length(note) <= 300),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.app_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sss_loans_emp ON public.sss_loans (employee_id) WHERE active;

ALTER TABLE public.payslips ADD COLUMN IF NOT EXISTS notes jsonb NOT NULL DEFAULT '[]';

ALTER TABLE public.cash_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_advance_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_advance_skips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sss_loans ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.cash_advances, public.cash_advance_payments, public.cash_advance_skips, public.sss_loans TO authenticated;

-- Your own, or everyone's for owners and the GM. Changes only through the functions below.
DROP POLICY IF EXISTS cash_advances_read ON public.cash_advances;
CREATE POLICY cash_advances_read ON public.cash_advances FOR SELECT TO authenticated
  USING (organization_id = private.current_org_id() AND (private.can_payroll() OR employee_id = private.my_employee_id()));
DROP POLICY IF EXISTS cash_advance_payments_read ON public.cash_advance_payments;
CREATE POLICY cash_advance_payments_read ON public.cash_advance_payments FOR SELECT TO authenticated
  USING (organization_id = private.current_org_id() AND (private.can_payroll()
         OR EXISTS (SELECT 1 FROM public.cash_advances c WHERE c.id = cash_advance_id AND c.employee_id = private.my_employee_id())));
DROP POLICY IF EXISTS cash_advance_skips_read ON public.cash_advance_skips;
CREATE POLICY cash_advance_skips_read ON public.cash_advance_skips FOR SELECT TO authenticated
  USING (organization_id = private.current_org_id() AND (private.can_payroll() OR employee_id = private.my_employee_id()));
DROP POLICY IF EXISTS sss_loans_read ON public.sss_loans;
CREATE POLICY sss_loans_read ON public.sss_loans FOR SELECT TO authenticated
  USING (organization_id = private.current_org_id() AND (private.can_payroll() OR employee_id = private.my_employee_id()));

-- ---------------------------------------------------------------- helpers
-- What is still owed on one cash advance.
CREATE OR REPLACE FUNCTION private.ca_balance(p_id uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT greatest(0, coalesce(c.given_cents, 0) - c.paid_before_cents
         - coalesce((SELECT sum(p.amount_cents) FROM public.cash_advance_payments p WHERE p.cash_advance_id = c.id), 0))::bigint
  FROM public.cash_advances c WHERE c.id = p_id
$$;

-- 1 month of basic pay (the usual most for a cash advance). NULL when no pay rate is saved.
CREATE OR REPLACE FUNCTION private.ca_limit(p_employee uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE basis WHEN 'MONTHLY' THEN rate_cents ELSE rate_cents * 26 END FROM public.pay_settings WHERE employee_id = p_employee
$$;

-- What a person still owes on all their cash advances that were handed over.
CREATE OR REPLACE FUNCTION private.ca_owed(p_employee uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(sum(private.ca_balance(id)), 0)::bigint FROM public.cash_advances
  WHERE employee_id = p_employee AND state IN ('GIVEN','DISPUTED','ACTIVE')
$$;

-- First cutoff (its start day) after p_day that is a deduction payday for p_on.
CREATE OR REPLACE FUNCTION private.ca_first_period(p_day date, p_on text) RETURNS date
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE v date := CASE WHEN extract(day FROM p_day) <= 15 THEN date_trunc('month', p_day)::date + 15
                       ELSE (date_trunc('month', p_day) + interval '1 month')::date END;
BEGIN
  IF p_on = 'FIRST' AND extract(day FROM v) <> 1 THEN v := (date_trunc('month', v) + interval '1 month')::date; END IF;
  IF p_on = 'SECOND' AND extract(day FROM v) <> 16 THEN v := v + 15; END IF;
  RETURN v;
END $$;

-- Recompute this person's draft payslips (after any cash advance change).
CREATE OR REPLACE FUNCTION private.ca_recompute(p_employee uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p record;
BEGIN
  FOR p IN SELECT s.run_id FROM public.payslips s JOIN public.payroll_runs r ON r.id = s.run_id
           WHERE s.employee_id = p_employee AND r.state = 'DRAFT' LOOP
    PERFORM private.compute_payslip(p.run_id, p_employee);
  END LOOP;
END $$;

-- A notice to every owner and the GM (not to the person who did it).
CREATE OR REPLACE FUNCTION private.ca_notify_mgmt(p_org uuid, p_kind text, p_title text, p_body text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.notifications (organization_id, user_id, kind, title, body, link, created_by)
  SELECT DISTINCT p_org, g.user_id, p_kind, p_title, left(p_body, 1000), '/cash-advance', private.current_user_id()
  FROM public.role_grants g JOIN public.app_users u ON u.id = g.user_id AND u.active
  WHERE g.revoked_at IS NULL AND u.organization_id = p_org AND g.user_id IS DISTINCT FROM private.current_user_id()
    AND (g.role_code = 'OWNER' OR (g.role_code = 'MANAGER' AND g.branch_id IS NULL))
$$;

-- A notice to the person the cash advance is for.
CREATE OR REPLACE FUNCTION private.ca_notify_emp(p_employee uuid, p_kind text, p_title text, p_body text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.notifications (organization_id, user_id, kind, title, body, link, created_by)
  SELECT e.organization_id, e.app_user_id, p_kind, p_title, left(p_body, 1000), '/cash-advance', private.current_user_id()
  FROM public.employees e WHERE e.id = p_employee AND e.app_user_id IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION private.php(p_cents bigint) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT '₱' || to_char(coalesce(p_cents, 0) / 100.0, 'FM999,999,990.00') $$;

REVOKE ALL ON FUNCTION private.ca_balance(uuid), private.ca_limit(uuid), private.ca_owed(uuid), private.ca_first_period(date, text),
  private.ca_recompute(uuid), private.ca_notify_mgmt(uuid, text, text, text), private.ca_notify_emp(uuid, text, text, text), private.php(bigint)
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- staff
-- Ask for a cash advance (for yourself).
CREATE OR REPLACE FUNCTION public.request_cash_advance(p_amount_cents bigint, p_reason text, p_deduct_on text, p_per_cutoff_cents bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := private.current_user_id(); v_org uuid := private.current_org_id(); v_emp uuid := private.my_employee_id();
        v_name text; v_limit bigint; v_owed bigint; v_id uuid; v_over boolean;
BEGIN
  IF v_user IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHENTICATED'); END IF;
  IF v_emp IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_EMPLOYEE_RECORD'); END IF;
  IF coalesce(p_amount_cents, 0) <= 0 OR p_amount_cents > 100000000 THEN RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT'); END IF;
  IF coalesce(p_deduct_on, '') NOT IN ('FIRST','SECOND','BOTH') THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_DEDUCT_ON'); END IF;
  IF coalesce(p_per_cutoff_cents, 0) <= 0 OR p_per_cutoff_cents > p_amount_cents THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_PER_CUTOFF'); END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN RETURN jsonb_build_object('ok', false, 'error', 'NOTE_REQUIRED'); END IF;
  IF EXISTS (SELECT 1 FROM public.cash_advances WHERE employee_id = v_emp AND state = 'PENDING') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'CA_ALREADY_ASKED'); END IF;
  SELECT full_name INTO v_name FROM public.employees WHERE id = v_emp;
  v_limit := private.ca_limit(v_emp);
  v_owed := private.ca_owed(v_emp);
  v_over := v_limit IS NULL OR p_amount_cents + v_owed > v_limit;
  INSERT INTO public.cash_advances (organization_id, employee_id, requested_cents, reason, limit_cents, owed_cents, requested_by, per_cutoff_cents, deduct_on)
  VALUES (v_org, v_emp, p_amount_cents, left(btrim(p_reason), 500), v_limit, v_owed, v_user, p_per_cutoff_cents, p_deduct_on) RETURNING id INTO v_id;
  PERFORM private.ca_notify_mgmt(v_org, 'CA_REQUESTED', 'Cash advance to approve',
    v_name || ' asked for a ' || private.php(p_amount_cents) || ' cash advance' || CASE WHEN v_over THEN ' (over the usual 1 month basic pay)' ELSE '' END
    || ': ' || btrim(p_reason));
  PERFORM private.audit(NULL, 'CA_REQUESTED', 'cash_advance', v_id::text, NULL, jsonb_build_object('amount_cents', p_amount_cents, 'over_limit', v_over));
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'over_limit', v_over);
END $$;

-- The person confirms the amount handed to them (p_ok), or says it is different (p_ok false + note).
CREATE OR REPLACE FUNCTION public.confirm_cash_advance(p_id uuid, p_ok boolean, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.cash_advances%ROWTYPE; v_name text;
BEGIN
  SELECT * INTO c FROM public.cash_advances WHERE id = p_id AND organization_id = private.current_org_id() FOR UPDATE;
  IF NOT FOUND OR c.employee_id IS DISTINCT FROM private.my_employee_id() THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF c.state <> 'GIVEN' THEN RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED'); END IF;
  SELECT full_name INTO v_name FROM public.employees WHERE id = c.employee_id;
  IF coalesce(p_ok, false) THEN
    UPDATE public.cash_advances SET state = 'ACTIVE', confirmed_at = now(), dispute_note = NULL WHERE id = p_id;
    PERFORM private.ca_notify_mgmt(c.organization_id, 'CA_CONFIRMED', 'Cash advance received',
      v_name || ' confirmed receiving ' || private.php(c.given_cents) || '. Deductions start on the payslip of '
      || to_char(c.start_period, 'Mon FMDD') || '–' || to_char((private.cutoff_of(c.start_period)).c_end, 'FMDD, YYYY') || '.');
  ELSE
    IF length(btrim(coalesce(p_note, ''))) < 3 THEN RETURN jsonb_build_object('ok', false, 'error', 'NOTE_REQUIRED'); END IF;
    UPDATE public.cash_advances SET state = 'DISPUTED', dispute_note = left(btrim(p_note), 300) WHERE id = p_id;
    PERFORM private.ca_notify_mgmt(c.organization_id, 'CA_DISPUTED', 'Cash advance amount not confirmed',
      v_name || ' says the amount is not ' || private.php(c.given_cents) || ': ' || btrim(p_note));
  END IF;
  PERFORM private.ca_recompute(c.employee_id);
  PERFORM private.audit(NULL, CASE WHEN p_ok THEN 'CA_CONFIRMED' ELSE 'CA_DISPUTED' END, 'cash_advance', p_id::text, NULL, jsonb_build_object('note', p_note));
  RETURN jsonb_build_object('ok', true);
END $$;

-- Ask to skip the cash advance deduction on one cutoff (this one or the next).
CREATE OR REPLACE FUNCTION public.request_ca_skip(p_period_start date, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := private.current_user_id(); v_org uuid := private.current_org_id(); v_emp uuid := private.my_employee_id();
        v_today date := (now() AT TIME ZONE 'Asia/Manila')::date; v_now date; v_next date; v_name text; v_id uuid; s public.cash_advance_skips%ROWTYPE;
BEGIN
  IF v_emp IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_EMPLOYEE_RECORD'); END IF;
  v_now := (private.cutoff_of(v_today)).c_start;
  v_next := (private.cutoff_of((private.cutoff_of(v_today)).c_end + 1)).c_start;
  IF p_period_start IS NULL OR p_period_start NOT IN (v_now, v_next) THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_BAD_DATE'); END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_runs WHERE organization_id = v_org AND period_start = p_period_start AND state = 'FINAL') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PAYROLL_IS_FINAL'); END IF;
  IF length(btrim(coalesce(p_reason, ''))) < 3 THEN RETURN jsonb_build_object('ok', false, 'error', 'NOTE_REQUIRED'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.cash_advances c WHERE c.employee_id = v_emp AND c.state = 'ACTIVE' AND private.ca_balance(c.id) > 0) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'CA_NOTHING_TO_SKIP'); END IF;
  SELECT * INTO s FROM public.cash_advance_skips WHERE employee_id = v_emp AND period_start = p_period_start;
  IF FOUND AND s.state IN ('PENDING','APPROVED') THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_SKIP_ASKED'); END IF;
  INSERT INTO public.cash_advance_skips (organization_id, employee_id, period_start, reason, requested_by)
  VALUES (v_org, v_emp, p_period_start, left(btrim(p_reason), 300), v_user)
  ON CONFLICT (employee_id, period_start) DO UPDATE SET state = 'PENDING', reason = EXCLUDED.reason, requested_by = EXCLUDED.requested_by,
    requested_at = now(), decided_by = NULL, decided_at = NULL, decision_note = NULL
  RETURNING id INTO v_id;
  SELECT full_name INTO v_name FROM public.employees WHERE id = v_emp;
  PERFORM private.ca_notify_mgmt(v_org, 'CA_SKIP_REQUESTED', 'Skip a cash advance deduction?',
    v_name || ' asks to skip the cash advance deduction on the ' || to_char(p_period_start, 'Mon FMDD') || '–'
    || to_char((private.cutoff_of(p_period_start)).c_end, 'FMDD') || ' payslip: ' || btrim(p_reason));
  PERFORM private.audit(NULL, 'CA_SKIP_REQUESTED', 'cash_advance_skip', v_id::text, NULL, jsonb_build_object('period_start', p_period_start));
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END $$;

-- Withdraw your own request (cash advance or skip) while it is still waiting. Management may also cancel a cash
-- advance that was approved but not handed over yet.
CREATE OR REPLACE FUNCTION public.cancel_cash_advance(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.cash_advances%ROWTYPE; s public.cash_advance_skips%ROWTYPE; v_mine boolean;
BEGIN
  SELECT * INTO c FROM public.cash_advances WHERE id = p_id AND organization_id = private.current_org_id() FOR UPDATE;
  IF FOUND THEN
    v_mine := c.employee_id = private.my_employee_id();
    IF NOT ((v_mine AND c.state = 'PENDING') OR (private.can_payroll() AND c.state IN ('PENDING','APPROVED'))) THEN
      RETURN jsonb_build_object('ok', false, 'error', CASE WHEN v_mine OR private.can_payroll() THEN 'ALREADY_DECIDED' ELSE 'NOT_FOUND' END);
    END IF;
    UPDATE public.cash_advances SET state = 'CANCELLED', closed_at = now() WHERE id = p_id;
    IF NOT v_mine THEN PERFORM private.ca_notify_emp(c.employee_id, 'CA_CANCELLED', 'Cash advance cancelled',
      'Your ' || private.php(coalesce(c.approved_cents, c.requested_cents)) || ' cash advance was cancelled by management.'); END IF;
    PERFORM private.audit(NULL, 'CA_CANCELLED', 'cash_advance', p_id::text, NULL, NULL);
    RETURN jsonb_build_object('ok', true);
  END IF;
  SELECT * INTO s FROM public.cash_advance_skips WHERE id = p_id AND organization_id = private.current_org_id() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF NOT ((s.employee_id = private.my_employee_id() AND s.state = 'PENDING') OR (private.can_payroll() AND s.state IN ('PENDING','APPROVED'))) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED'); END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_runs WHERE organization_id = s.organization_id AND period_start = s.period_start AND state = 'FINAL') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PAYROLL_IS_FINAL'); END IF;
  UPDATE public.cash_advance_skips SET state = 'CANCELLED' WHERE id = p_id;
  PERFORM private.ca_recompute(s.employee_id);
  PERFORM private.audit(NULL, 'CA_SKIP_CANCELLED', 'cash_advance_skip', p_id::text, NULL, NULL);
  RETURN jsonb_build_object('ok', true);
END $$;

-- ---------------------------------------------------------------- management (owners and the GM)
-- Approve (with the amount and how it is paid back) or decline a request. Not your own.
CREATE OR REPLACE FUNCTION public.decide_cash_advance(p_id uuid, p_approve boolean, p_amount_cents bigint, p_per_cutoff_cents bigint, p_deduct_on text, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.cash_advances%ROWTYPE; v_amt bigint;
BEGIN
  IF NOT private.can_payroll() THEN RETURN private.deny(NULL, 'cash_advance'); END IF;
  SELECT * INTO c FROM public.cash_advances WHERE id = p_id AND organization_id = private.current_org_id() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF c.state <> 'PENDING' THEN RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED'); END IF;
  IF c.employee_id = private.my_employee_id() THEN RETURN jsonb_build_object('ok', false, 'error', 'SELF_APPROVAL_DENIED'); END IF;
  IF coalesce(p_approve, false) THEN
    v_amt := coalesce(p_amount_cents, c.requested_cents);
    IF v_amt <= 0 OR v_amt > 100000000 THEN RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT'); END IF;
    IF coalesce(p_deduct_on, c.deduct_on) NOT IN ('FIRST','SECOND','BOTH') THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_DEDUCT_ON'); END IF;
    IF coalesce(p_per_cutoff_cents, c.per_cutoff_cents) <= 0 OR coalesce(p_per_cutoff_cents, c.per_cutoff_cents) > v_amt THEN
      RETURN jsonb_build_object('ok', false, 'error', 'CA_PER_CUTOFF'); END IF;
    UPDATE public.cash_advances SET state = 'APPROVED', approved_cents = v_amt, per_cutoff_cents = coalesce(p_per_cutoff_cents, per_cutoff_cents),
      deduct_on = coalesce(p_deduct_on, deduct_on), decided_by = private.current_user_id(), decided_at = now(),
      decision_note = nullif(left(btrim(coalesce(p_note, '')), 300), '') WHERE id = p_id;
    PERFORM private.ca_notify_emp(c.employee_id, 'CA_APPROVED', 'Cash advance approved',
      'Your cash advance of ' || private.php(v_amt) || ' is approved'
      || CASE WHEN v_amt <> c.requested_cents THEN ' (you asked for ' || private.php(c.requested_cents) || ')' ELSE '' END
      || '. Management will hand it over; confirm the amount in the app when you get it.'
      || CASE WHEN nullif(btrim(coalesce(p_note, '')), '') IS NOT NULL THEN ' Note: ' || btrim(p_note) ELSE '' END);
  ELSE
    IF length(btrim(coalesce(p_note, ''))) < 3 THEN RETURN jsonb_build_object('ok', false, 'error', 'NOTE_REQUIRED'); END IF;
    UPDATE public.cash_advances SET state = 'DECLINED', decided_by = private.current_user_id(), decided_at = now(),
      decision_note = left(btrim(p_note), 300), closed_at = now() WHERE id = p_id;
    PERFORM private.ca_notify_emp(c.employee_id, 'CA_DECLINED', 'Cash advance not approved',
      'Your ' || private.php(c.requested_cents) || ' cash advance was not approved: ' || btrim(p_note));
  END IF;
  PERFORM private.audit(NULL, CASE WHEN p_approve THEN 'CA_APPROVED' ELSE 'CA_DECLINED' END, 'cash_advance', p_id::text, NULL,
    jsonb_build_object('amount_cents', p_amount_cents, 'note', p_note));
  RETURN jsonb_build_object('ok', true);
END $$;

-- Management adds a cash advance for someone (already approved; hand it over next).
CREATE OR REPLACE FUNCTION public.add_cash_advance(p_employee uuid, p_amount_cents bigint, p_per_cutoff_cents bigint, p_deduct_on text, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_org uuid := private.current_org_id(); v_id uuid;
BEGIN
  IF NOT private.can_payroll() THEN RETURN private.deny(NULL, 'cash_advance'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees WHERE id = p_employee AND organization_id = v_org AND active) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'UNKNOWN_EMPLOYEE'); END IF;
  IF p_employee = private.my_employee_id() THEN RETURN jsonb_build_object('ok', false, 'error', 'SELF_APPROVAL_DENIED'); END IF;
  IF coalesce(p_amount_cents, 0) <= 0 OR p_amount_cents > 100000000 THEN RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT'); END IF;
  IF coalesce(p_deduct_on, '') NOT IN ('FIRST','SECOND','BOTH') THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_DEDUCT_ON'); END IF;
  IF coalesce(p_per_cutoff_cents, 0) <= 0 OR p_per_cutoff_cents > p_amount_cents THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_PER_CUTOFF'); END IF;
  INSERT INTO public.cash_advances (organization_id, employee_id, state, requested_cents, reason, limit_cents, owed_cents, requested_by,
                                    approved_cents, decided_by, decided_at, decision_note, per_cutoff_cents, deduct_on)
  VALUES (v_org, p_employee, 'APPROVED', p_amount_cents, nullif(left(btrim(coalesce(p_note, '')), 500), ''), private.ca_limit(p_employee), private.ca_owed(p_employee),
          private.current_user_id(), p_amount_cents, private.current_user_id(), now(), 'Added by management', p_per_cutoff_cents, p_deduct_on)
  RETURNING id INTO v_id;
  PERFORM private.audit(NULL, 'CA_ADDED', 'cash_advance', v_id::text, NULL, jsonb_build_object('employee_id', p_employee, 'amount_cents', p_amount_cents));
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END $$;

-- Record the money actually handed over or transferred. The person then confirms it in the app.
CREATE OR REPLACE FUNCTION public.give_cash_advance(p_id uuid, p_amount_cents bigint, p_given_on date, p_method text, p_note text, p_first_period date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.cash_advances%ROWTYPE; v_today date := (now() AT TIME ZONE 'Asia/Manila')::date; v_start date;
BEGIN
  IF NOT private.can_payroll() THEN RETURN private.deny(NULL, 'cash_advance'); END IF;
  SELECT * INTO c FROM public.cash_advances WHERE id = p_id AND organization_id = private.current_org_id() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF c.state NOT IN ('APPROVED','DISPUTED','GIVEN') THEN RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED'); END IF;
  IF c.employee_id = private.my_employee_id() THEN RETURN jsonb_build_object('ok', false, 'error', 'SELF_APPROVAL_DENIED'); END IF;
  IF coalesce(p_amount_cents, 0) <= 0 OR p_amount_cents > 100000000 THEN RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT'); END IF;
  IF p_given_on IS NULL OR p_given_on > v_today OR p_given_on < v_today - 60 THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_BAD_DATE'); END IF;
  IF coalesce(p_method, '') NOT IN ('CASH','TRANSFER') THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_METHOD'); END IF;
  v_start := coalesce(p_first_period, private.ca_first_period(p_given_on, c.deduct_on));
  IF extract(day FROM v_start) NOT IN (1, 16) OR v_start < (private.cutoff_of(p_given_on)).c_start
     OR EXISTS (SELECT 1 FROM public.payroll_runs WHERE organization_id = c.organization_id AND period_start = v_start AND state = 'FINAL') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'CA_FIRST_PERIOD'); END IF;
  UPDATE public.cash_advances SET state = 'GIVEN', given_cents = p_amount_cents, given_on = p_given_on, given_method = p_method,
    given_note = nullif(left(btrim(coalesce(p_note, '')), 300), ''), given_by = private.current_user_id(), given_at = now(),
    start_period = v_start, confirmed_at = NULL WHERE id = p_id;
  PERFORM private.ca_notify_emp(c.employee_id, 'CA_GIVEN', 'Confirm your cash advance',
    'Management recorded ' || private.php(p_amount_cents) || CASE p_method WHEN 'CASH' THEN ' handed to you in cash' ELSE ' transferred to you' END
    || ' on ' || to_char(p_given_on, 'Mon FMDD') || '. Open Cash advance and confirm it is the amount you received.');
  PERFORM private.audit(NULL, 'CA_GIVEN', 'cash_advance', p_id::text, NULL,
    jsonb_build_object('amount_cents', p_amount_cents, 'given_on', p_given_on, 'method', p_method, 'start_period', v_start));
  RETURN jsonb_build_object('ok', true, 'start_period', v_start);
END $$;

-- Change how it is paid back: amount per payslip, which paydays, first payslip.
CREATE OR REPLACE FUNCTION public.set_cash_advance_terms(p_id uuid, p_per_cutoff_cents bigint, p_deduct_on text, p_first_period date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.cash_advances%ROWTYPE;
BEGIN
  IF NOT private.can_payroll() THEN RETURN private.deny(NULL, 'cash_advance'); END IF;
  SELECT * INTO c FROM public.cash_advances WHERE id = p_id AND organization_id = private.current_org_id() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF c.state NOT IN ('APPROVED','GIVEN','DISPUTED','ACTIVE') THEN RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED'); END IF;
  IF coalesce(p_per_cutoff_cents, 0) <= 0 OR p_per_cutoff_cents > 100000000 THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_PER_CUTOFF'); END IF;
  IF coalesce(p_deduct_on, '') NOT IN ('FIRST','SECOND','BOTH') THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_DEDUCT_ON'); END IF;
  IF p_first_period IS NOT NULL AND (extract(day FROM p_first_period) NOT IN (1, 16)
     OR EXISTS (SELECT 1 FROM public.payroll_runs WHERE organization_id = c.organization_id AND period_start = p_first_period AND state = 'FINAL')) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'CA_FIRST_PERIOD'); END IF;
  UPDATE public.cash_advances SET per_cutoff_cents = p_per_cutoff_cents, deduct_on = p_deduct_on,
    start_period = coalesce(p_first_period, start_period) WHERE id = p_id;
  PERFORM private.ca_recompute(c.employee_id);
  IF c.state IN ('GIVEN','DISPUTED','ACTIVE') THEN
    PERFORM private.ca_notify_emp(c.employee_id, 'CA_TERMS', 'Cash advance deduction changed',
      'Your cash advance deduction is now ' || private.php(p_per_cutoff_cents) || ' on '
      || CASE p_deduct_on WHEN 'FIRST' THEN 'the 15th payslip' WHEN 'SECOND' THEN 'the end-of-month payslip' ELSE 'both payslips (15th and end of month)' END || '.');
  END IF;
  PERFORM private.audit(NULL, 'CA_TERMS', 'cash_advance', p_id::text,
    jsonb_build_object('per_cutoff_cents', c.per_cutoff_cents, 'deduct_on', c.deduct_on, 'start_period', c.start_period),
    jsonb_build_object('per_cutoff_cents', p_per_cutoff_cents, 'deduct_on', p_deduct_on, 'start_period', coalesce(p_first_period, c.start_period)));
  RETURN jsonb_build_object('ok', true);
END $$;

-- Money paid back outside payroll (handed back in cash).
CREATE OR REPLACE FUNCTION public.record_cash_advance_payment(p_id uuid, p_amount_cents bigint, p_paid_on date, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.cash_advances%ROWTYPE; v_bal bigint; v_pid uuid;
BEGIN
  IF NOT private.can_payroll() THEN RETURN private.deny(NULL, 'cash_advance'); END IF;
  SELECT * INTO c FROM public.cash_advances WHERE id = p_id AND organization_id = private.current_org_id() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF c.state <> 'ACTIVE' THEN RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED'); END IF;
  v_bal := private.ca_balance(p_id);
  IF coalesce(p_amount_cents, 0) <= 0 OR p_amount_cents > v_bal THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_OVER_BALANCE'); END IF;
  IF p_paid_on IS NULL OR p_paid_on > (now() AT TIME ZONE 'Asia/Manila')::date THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_BAD_DATE'); END IF;
  INSERT INTO public.cash_advance_payments (organization_id, cash_advance_id, kind, amount_cents, paid_on, note, created_by)
  VALUES (c.organization_id, p_id, 'CASH', p_amount_cents, p_paid_on, nullif(left(btrim(coalesce(p_note, '')), 300), ''), private.current_user_id())
  RETURNING id INTO v_pid;
  IF v_bal - p_amount_cents = 0 THEN UPDATE public.cash_advances SET state = 'PAID', closed_at = now() WHERE id = p_id; END IF;
  PERFORM private.ca_recompute(c.employee_id);
  PERFORM private.ca_notify_emp(c.employee_id, 'CA_PAYMENT', 'Cash advance payment recorded',
    private.php(p_amount_cents) || ' paid on ' || to_char(p_paid_on, 'Mon FMDD') || '. Balance left: ' || private.php(v_bal - p_amount_cents) || '.');
  PERFORM private.audit(NULL, 'CA_PAYMENT', 'cash_advance', p_id::text, NULL, jsonb_build_object('amount_cents', p_amount_cents, 'paid_on', p_paid_on));
  RETURN jsonb_build_object('ok', true, 'balance_cents', v_bal - p_amount_cents);
END $$;

-- Approve or decline a skip request.
CREATE OR REPLACE FUNCTION public.decide_ca_skip(p_id uuid, p_approve boolean, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.cash_advance_skips%ROWTYPE; v_lbl text;
BEGIN
  IF NOT private.can_payroll() THEN RETURN private.deny(NULL, 'cash_advance'); END IF;
  SELECT * INTO s FROM public.cash_advance_skips WHERE id = p_id AND organization_id = private.current_org_id() FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF s.state <> 'PENDING' THEN RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED'); END IF;
  IF s.employee_id = private.my_employee_id() THEN RETURN jsonb_build_object('ok', false, 'error', 'SELF_APPROVAL_DENIED'); END IF;
  IF NOT coalesce(p_approve, false) AND length(btrim(coalesce(p_note, ''))) < 3 THEN RETURN jsonb_build_object('ok', false, 'error', 'NOTE_REQUIRED'); END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_runs WHERE organization_id = s.organization_id AND period_start = s.period_start AND state = 'FINAL') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PAYROLL_IS_FINAL'); END IF;
  UPDATE public.cash_advance_skips SET state = CASE WHEN p_approve THEN 'APPROVED' ELSE 'DECLINED' END, decided_by = private.current_user_id(),
    decided_at = now(), decision_note = nullif(left(btrim(coalesce(p_note, '')), 300), '') WHERE id = p_id;
  PERFORM private.ca_recompute(s.employee_id);
  v_lbl := to_char(s.period_start, 'Mon FMDD') || '–' || to_char((private.cutoff_of(s.period_start)).c_end, 'FMDD');
  PERFORM private.ca_notify_emp(s.employee_id, 'CA_SKIP_DECIDED',
    CASE WHEN p_approve THEN 'Cash advance deduction skipped' ELSE 'Skip not approved' END,
    CASE WHEN p_approve THEN 'No cash advance deduction on your ' || v_lbl || ' payslip. Your balance stays the same and is paid back on the next ones.'
         ELSE 'Your cash advance deduction on the ' || v_lbl || ' payslip stays: ' || btrim(p_note) END);
  PERFORM private.audit(NULL, CASE WHEN p_approve THEN 'CA_SKIP_APPROVED' ELSE 'CA_SKIP_DECLINED' END, 'cash_advance_skip', p_id::text, NULL, jsonb_build_object('note', p_note));
  RETURN jsonb_build_object('ok', true);
END $$;

-- Management skips one cutoff's deduction for someone directly (when they asked in person).
CREATE OR REPLACE FUNCTION public.skip_ca_cutoff(p_employee uuid, p_period_start date, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_org uuid := private.current_org_id(); v_id uuid; v_lbl text;
BEGIN
  IF NOT private.can_payroll() THEN RETURN private.deny(NULL, 'cash_advance'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees WHERE id = p_employee AND organization_id = v_org) THEN RETURN jsonb_build_object('ok', false, 'error', 'UNKNOWN_EMPLOYEE'); END IF;
  IF p_employee = private.my_employee_id() THEN RETURN jsonb_build_object('ok', false, 'error', 'SELF_APPROVAL_DENIED'); END IF;
  IF p_period_start IS NULL OR extract(day FROM p_period_start) NOT IN (1, 16) THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_BAD_DATE'); END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_runs WHERE organization_id = v_org AND period_start = p_period_start AND state = 'FINAL') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PAYROLL_IS_FINAL'); END IF;
  INSERT INTO public.cash_advance_skips (organization_id, employee_id, period_start, state, reason, requested_by, decided_by, decided_at, decision_note)
  VALUES (v_org, p_employee, p_period_start, 'APPROVED', nullif(left(btrim(coalesce(p_note, '')), 300), ''), private.current_user_id(),
          private.current_user_id(), now(), 'Skipped by management')
  ON CONFLICT (employee_id, period_start) DO UPDATE SET state = 'APPROVED', decided_by = EXCLUDED.decided_by, decided_at = now(),
    decision_note = coalesce(nullif(left(btrim(coalesce(p_note, '')), 300), ''), 'Skipped by management')
  RETURNING id INTO v_id;
  PERFORM private.ca_recompute(p_employee);
  v_lbl := to_char(p_period_start, 'Mon FMDD') || '–' || to_char((private.cutoff_of(p_period_start)).c_end, 'FMDD');
  PERFORM private.ca_notify_emp(p_employee, 'CA_SKIP_DECIDED', 'Cash advance deduction skipped',
    'No cash advance deduction on your ' || v_lbl || ' payslip. Your balance stays the same and is paid back on the next ones.');
  PERFORM private.audit(NULL, 'CA_SKIP_SET', 'cash_advance_skip', v_id::text, NULL, jsonb_build_object('employee_id', p_employee, 'period_start', p_period_start));
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END $$;

-- SSS loan note on (or off) for someone. Deduction stays off until Accounting confirms the rules.
CREATE OR REPLACE FUNCTION public.save_sss_loan(p_employee uuid, p_amount_cents bigint, p_schedule text, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_org uuid := private.current_org_id(); v_id uuid;
BEGIN
  IF NOT private.can_payroll() THEN RETURN private.deny(NULL, 'sss_loan'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees WHERE id = p_employee AND organization_id = v_org) THEN RETURN jsonb_build_object('ok', false, 'error', 'UNKNOWN_EMPLOYEE'); END IF;
  IF coalesce(p_schedule, '') NOT IN ('FIRST','SECOND','BOTH') THEN RETURN jsonb_build_object('ok', false, 'error', 'CA_DEDUCT_ON'); END IF;
  IF p_amount_cents IS NOT NULL AND (p_amount_cents <= 0 OR p_amount_cents > 100000000) THEN RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT'); END IF;
  UPDATE public.sss_loans SET active = false WHERE employee_id = p_employee AND active;
  INSERT INTO public.sss_loans (organization_id, employee_id, amount_cents, schedule, note, created_by)
  VALUES (v_org, p_employee, p_amount_cents, p_schedule, nullif(left(btrim(coalesce(p_note, '')), 300), ''), private.current_user_id()) RETURNING id INTO v_id;
  PERFORM private.ca_recompute(p_employee);
  PERFORM private.audit(NULL, 'SSS_LOAN_SAVED', 'sss_loan', v_id::text, NULL, jsonb_build_object('employee_id', p_employee, 'amount_cents', p_amount_cents));
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END $$;

CREATE OR REPLACE FUNCTION public.end_sss_loan(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE l public.sss_loans%ROWTYPE;
BEGIN
  IF NOT private.can_payroll() THEN RETURN private.deny(NULL, 'sss_loan'); END IF;
  SELECT * INTO l FROM public.sss_loans WHERE id = p_id AND organization_id = private.current_org_id();
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  UPDATE public.sss_loans SET active = false WHERE id = p_id;
  PERFORM private.ca_recompute(l.employee_id);
  PERFORM private.audit(NULL, 'SSS_LOAN_ENDED', 'sss_loan', p_id::text, NULL, NULL);
  RETURN jsonb_build_object('ok', true);
END $$;

REVOKE ALL ON FUNCTION public.request_cash_advance(bigint, text, text, bigint), public.confirm_cash_advance(uuid, boolean, text),
  public.request_ca_skip(date, text), public.cancel_cash_advance(uuid), public.decide_cash_advance(uuid, boolean, bigint, bigint, text, text),
  public.add_cash_advance(uuid, bigint, bigint, text, text), public.give_cash_advance(uuid, bigint, date, text, text, date),
  public.set_cash_advance_terms(uuid, bigint, text, date), public.record_cash_advance_payment(uuid, bigint, date, text),
  public.decide_ca_skip(uuid, boolean, text), public.skip_ca_cutoff(uuid, date, text), public.save_sss_loan(uuid, bigint, text, text),
  public.end_sss_loan(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_cash_advance(bigint, text, text, bigint), public.confirm_cash_advance(uuid, boolean, text),
  public.request_ca_skip(date, text), public.cancel_cash_advance(uuid), public.decide_cash_advance(uuid, boolean, bigint, bigint, text, text),
  public.add_cash_advance(uuid, bigint, bigint, text, text), public.give_cash_advance(uuid, bigint, date, text, text, date),
  public.set_cash_advance_terms(uuid, bigint, text, date), public.record_cash_advance_payment(uuid, bigint, date, text),
  public.decide_ca_skip(uuid, boolean, text), public.skip_ca_cutoff(uuid, date, text), public.save_sss_loan(uuid, bigint, text, text),
  public.end_sss_loan(uuid) TO authenticated;

-- ---------------------------------------------------------------- payslip
-- Same as update-0132, plus: cash advance deductions (with total and balance) and payslip notes (SSS loan on hold,
-- cash advance skipped this cutoff). A cash advance never takes the net pay below zero; what doesn't fit carries over.
CREATE OR REPLACE FUNCTION private.compute_payslip(p_run uuid, p_employee uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r public.payroll_runs%ROWTYPE;
  ps public.pay_settings%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Manila')::date;
  v_grace integer;
  v_daily numeric; v_monthly_base bigint;
  d record;
  n_worked integer := 0; n_paid_leave integer := 0; n_unpaid_leave integer := 0; n_absent integer := 0;
  v_late_min integer := 0; v_reg_worked integer := 0; v_spec_worked integer := 0; v_reg_off integer := 0;
  absent_dates text[] := '{}'; unpaid_dates text[] := '{}';
  v_basic bigint; v_abs bigint := 0; v_late bigint := 0; v_hol bigint := 0; v_comm bigint := 0;
  v_comm_list jsonb := '[]'; v_earn jsonb := '[]'; v_ded jsonb := '[]'; v_notes jsonb := '[]';
  v_sss bigint := 0; v_ph bigint := 0; v_pi bigint := 0; v_tax bigint := 0;
  v_gross bigint; v_dtotal bigint; v_taxable bigint; v_nontax bigint := 0;
  a record; v_first boolean;
  v_csr boolean; v_rules jsonb; v_stat_when text; v_special_premium boolean; v_divisor numeric; v_tax_basic bigint;
  v_att_from date;
  ca record; v_skip boolean; v_room bigint; v_bal bigint; v_take bigint; v_ca_lbl text;
BEGIN
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run;
  SELECT * INTO ps FROM public.pay_settings WHERE employee_id = p_employee;
  IF NOT FOUND THEN DELETE FROM public.payslips WHERE run_id = p_run AND employee_id = p_employee; RETURN; END IF;
  SELECT late_grace_minutes, coalesce(payroll_rules, '{}') INTO v_grace, v_rules FROM public.organizations WHERE id = r.organization_id;
  v_stat_when := coalesce(v_rules ->> 'statutory_cutoff', 'FIRST');
  v_special_premium := coalesce((v_rules ->> 'special_worked_premium')::boolean, true);
  v_divisor := coalesce((v_rules ->> 'daily_divisor')::numeric, 26);
  -- update-0084: the in-app time clock counts from this day; earlier scheduled days are not absences.
  v_att_from := coalesce((v_rules ->> 'attendance_from')::date, date '2026-11-25');
  SELECT upper(coalesce(position, '')) = 'CSR' INTO v_csr FROM public.employees WHERE id = p_employee;
  v_first := extract(day FROM r.period_start) = 1;
  v_daily := CASE ps.basis WHEN 'MONTHLY' THEN ps.rate_cents / v_divisor ELSE ps.rate_cents END;
  -- Government shares (and tax on basic) use the declared salary when one is set.
  v_monthly_base := coalesce(ps.declared_cents, CASE ps.basis WHEN 'MONTHLY' THEN ps.rate_cents ELSE ps.rate_cents * 26 END);

  -- Day by day from the published schedule.
  FOR d IN
    SELECT s.work_date, s.is_off, s.leave_type, s.start_time, h.kind AS hol,
           (SELECT min(t.punched_at) FROM public.time_punches t WHERE t.employee_id = s.employee_id AND t.work_date = s.work_date AND t.kind = 'IN') AS tin,
           private.is_irregular(s.employee_id, s.work_date) AS irregular,
           -- update-0084: did a service that day (Done by or Assisted by), so present even without a Time In.
           EXISTS (SELECT 1 FROM public.service_logs sl WHERE sl.service_date = s.work_date AND sl.state <> 'REJECTED'
                     AND (sl.performer_id = s.employee_id OR sl.assistant_id = s.employee_id)) AS served,
           EXISTS (SELECT 1 FROM public.leave_requests l WHERE l.employee_id = s.employee_id AND l.state = 'APPROVED' AND l.with_pay
                     AND s.work_date BETWEEN l.start_date AND l.end_date) AS paid_leave
    FROM public.shifts s LEFT JOIN public.holidays h ON h.organization_id = s.organization_id AND h.holiday_date = s.work_date
    WHERE s.employee_id = p_employee AND s.state = 'PUBLISHED' AND s.work_date BETWEEN r.period_start AND r.period_end
    ORDER BY s.work_date
  LOOP
    IF d.is_off THEN
      IF d.leave_type IN ('VL','SL') THEN
        IF d.paid_leave THEN n_paid_leave := n_paid_leave + 1;
        ELSE n_unpaid_leave := n_unpaid_leave + 1; unpaid_dates := unpaid_dates || to_char(d.work_date, 'Mon FMDD'); END IF;
      ELSIF d.leave_type = 'ABSENT' AND d.hol IS DISTINCT FROM 'REGULAR' THEN
        n_absent := n_absent + 1; absent_dates := absent_dates || to_char(d.work_date, 'Mon FMDD');
      ELSIF d.hol = 'REGULAR' THEN v_reg_off := v_reg_off + 1;
      END IF;
    ELSIF d.tin IS NOT NULL OR d.served OR d.work_date < v_att_from THEN
      n_worked := n_worked + 1;
      IF d.hol = 'REGULAR' THEN v_reg_worked := v_reg_worked + 1; ELSIF d.hol = 'SPECIAL' THEN v_spec_worked := v_spec_worked + 1; END IF;
      IF d.tin IS NOT NULL AND NOT d.irregular THEN
        v_late_min := v_late_min + greatest(0, floor(extract(epoch FROM ((d.tin AT TIME ZONE 'Asia/Manila') - (d.work_date + d.start_time))) / 60)::int - v_grace);
      END IF;
    ELSIF d.work_date < v_today AND NOT d.irregular THEN
      IF d.hol = 'REGULAR' THEN v_reg_off := v_reg_off + 1;   -- regular holiday not worked: paid, not an absence
      ELSE n_absent := n_absent + 1; absent_dates := absent_dates || to_char(d.work_date, 'Mon FMDD'); END IF;
    END IF;
  END LOOP;

  -- Basic pay.
  IF ps.basis = 'MONTHLY' THEN
    v_basic := CASE WHEN v_first THEN ps.rate_cents / 2 ELSE ps.rate_cents - ps.rate_cents / 2 END;
    v_abs := round(v_daily * (n_absent + n_unpaid_leave));
  ELSE
    v_basic := round(v_daily * (n_worked + n_paid_leave + v_reg_off));
  END IF;
  v_earn := v_earn || jsonb_build_object('label', CASE ps.basis WHEN 'MONTHLY' THEN 'Basic pay (half of monthly salary)'
              ELSE 'Basic pay (' || (n_worked + n_paid_leave + v_reg_off) || ' days)' END, 'amount', v_basic);
  IF v_reg_worked > 0 AND NOT v_csr THEN
    v_hol := v_hol + round(v_daily * v_reg_worked);
    v_earn := v_earn || jsonb_build_object('label', 'Regular holiday worked (+100%, ' || v_reg_worked || ' day' || CASE WHEN v_reg_worked > 1 THEN 's' ELSE '' END || ')', 'amount', round(v_daily * v_reg_worked));
  END IF;
  IF v_spec_worked > 0 AND v_special_premium AND NOT v_csr THEN
    v_hol := v_hol + round(v_daily * 0.3 * v_spec_worked);
    v_earn := v_earn || jsonb_build_object('label', 'Special day worked (+30%, ' || v_spec_worked || ' day' || CASE WHEN v_spec_worked > 1 THEN 's' ELSE '' END || ')', 'amount', round(v_daily * 0.3 * v_spec_worked));
  END IF;

  -- Commissions: signed off, dated up to the cutoff's last day, not paid on an earlier final payslip.
  SELECT coalesce(sum(c.amount_cents), 0),
         coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'date', l.service_date, 'service', sv.name, 'role', c.role,
                    'paid', l.amount_paid_cents, 'amount', c.amount_cents) ORDER BY l.service_date, sv.name), '[]')
    INTO v_comm, v_comm_list
  FROM public.commission_lines c JOIN public.service_logs l ON l.id = c.service_log_id JOIN public.services sv ON sv.id = l.service_id
  WHERE c.employee_id = p_employee AND l.state = 'APPROVED' AND l.service_date <= r.period_end
    AND l.service_date >= coalesce((v_rules ->> 'commission_from')::date, date '2026-12-01')  -- update-0132: November was paid outside the app
    AND NOT l.photos_due  -- update-0054: held until the client photos and waiver are added
    AND NOT EXISTS (SELECT 1 FROM public.commission_paid cp WHERE cp.commission_line_id = c.id);
  IF v_comm > 0 THEN v_earn := v_earn || jsonb_build_object('label', 'Commission (' || jsonb_array_length(v_comm_list) || ')', 'amount', v_comm); END IF;
  v_nontax := v_nontax + v_comm;   -- commissions are not taxed (CHRIS Nov 25)
  IF ps.allowance_cents > 0 THEN
    v_earn := v_earn || jsonb_build_object('label', 'Allowance', 'amount', ps.allowance_cents);
    v_nontax := v_nontax + ps.allowance_cents;
  END IF;
  IF ps.cola_cents > 0 AND v_first THEN
    v_earn := v_earn || jsonb_build_object('label', 'COLA', 'amount', ps.cola_cents);
    v_nontax := v_nontax + ps.cola_cents;
  END IF;
  FOR a IN SELECT * FROM public.payslip_adjustments WHERE run_id = p_run AND employee_id = p_employee AND kind = 'EARNING' ORDER BY created_at LOOP
    v_earn := v_earn || jsonb_build_object('label', a.label, 'amount', a.amount_cents, 'adjustment', a.id);
    IF NOT a.taxable THEN v_nontax := v_nontax + a.amount_cents; END IF;
  END LOOP;
  SELECT coalesce(sum((x ->> 'amount')::bigint), 0) INTO v_gross FROM jsonb_array_elements(v_earn) x;

  -- Deductions.
  IF v_abs > 0 THEN
    v_ded := v_ded || jsonb_build_object('label', 'Absences (' || array_to_string(absent_dates || unpaid_dates, ', ') || ')', 'amount', v_abs);
  END IF;
  IF ps.deduct_lates AND v_late_min > 0 THEN
    v_late := round(v_daily / 480.0 * v_late_min);
    IF v_late > 0 THEN v_ded := v_ded || jsonb_build_object('label', 'Lates (' || v_late_min || ' min)', 'amount', v_late); END IF;
  END IF;
  IF ps.statutory AND (v_stat_when = 'SPLIT' OR (v_stat_when = 'FIRST') = v_first) THEN
    v_sss := CASE WHEN v_stat_when <> 'SPLIT' THEN private.sss_ee(v_monthly_base) WHEN v_first THEN private.sss_ee(v_monthly_base) / 2 ELSE private.sss_ee(v_monthly_base) - private.sss_ee(v_monthly_base) / 2 END;
    v_ph := CASE WHEN v_stat_when <> 'SPLIT' THEN private.philhealth_ee(v_monthly_base) WHEN v_first THEN private.philhealth_ee(v_monthly_base) / 2 ELSE private.philhealth_ee(v_monthly_base) - private.philhealth_ee(v_monthly_base) / 2 END;
    v_pi := CASE WHEN v_stat_when <> 'SPLIT' THEN private.pagibig_ee(v_monthly_base) WHEN v_first THEN private.pagibig_ee(v_monthly_base) / 2 ELSE private.pagibig_ee(v_monthly_base) - private.pagibig_ee(v_monthly_base) / 2 END;
    v_ded := v_ded || jsonb_build_object('label', 'SSS premium', 'amount', v_sss)
                   || jsonb_build_object('label', 'PhilHealth', 'amount', v_ph)
                   || jsonb_build_object('label', 'Pag-IBIG fund', 'amount', v_pi);
  END IF;
  IF ps.tax THEN
    -- With a declared salary, tax is on half of it (instead of the actual basic) plus the other taxable pay.
    v_tax_basic := CASE WHEN ps.declared_cents IS NOT NULL THEN ps.declared_cents / 2 ELSE v_basic END;
    v_taxable := greatest(0, v_gross - v_basic + v_tax_basic - v_nontax - v_abs - v_late - v_sss - v_ph - v_pi);
    v_tax := private.wtax_semi(v_taxable);
    IF v_tax > 0 THEN v_ded := v_ded || jsonb_build_object('label', 'Withholding tax', 'amount', v_tax); END IF;
  END IF;
  FOR a IN SELECT * FROM public.payslip_adjustments WHERE run_id = p_run AND employee_id = p_employee AND kind = 'DEDUCTION' ORDER BY created_at LOOP
    v_ded := v_ded || jsonb_build_object('label', a.label, 'amount', a.amount_cents, 'adjustment', a.id);
  END LOOP;

  -- update-0136: cash advances (confirmed by the person, balance left, this payday is one of theirs, first payslip reached).
  SELECT coalesce(sum((x ->> 'amount')::bigint), 0) INTO v_dtotal FROM jsonb_array_elements(v_ded) x;
  v_room := greatest(0, v_gross - v_dtotal);
  v_skip := EXISTS (SELECT 1 FROM public.cash_advance_skips k WHERE k.employee_id = p_employee AND k.period_start = r.period_start AND k.state = 'APPROVED');
  FOR ca IN SELECT c.* FROM public.cash_advances c
            WHERE c.employee_id = p_employee AND c.state = 'ACTIVE' AND c.start_period <= r.period_start
              AND (c.deduct_on = 'BOTH' OR (c.deduct_on = 'FIRST') = v_first)
            ORDER BY c.given_on, c.requested_at LOOP
    -- Balance before this payslip: payments from other (final) payslips and cash, never this one.
    v_bal := greatest(0, ca.given_cents - ca.paid_before_cents
             - coalesce((SELECT sum(p.amount_cents) FROM public.cash_advance_payments p JOIN public.payslips s ON s.id = p.payslip_id
                         WHERE p.cash_advance_id = ca.id AND s.run_id <> p_run), 0)
             - coalesce((SELECT sum(p.amount_cents) FROM public.cash_advance_payments p WHERE p.cash_advance_id = ca.id AND p.payslip_id IS NULL), 0));
    CONTINUE WHEN v_bal <= 0;
    v_ca_lbl := 'Cash advance (' || to_char(ca.given_on, 'Mon FMDD, YYYY') || ')';
    IF v_skip THEN
      v_notes := v_notes || jsonb_build_object('kind', 'CA', 'cash_advance', ca.id, 'date', ca.given_on, 'total', ca.given_cents,
                   'deducted', 0, 'balance', v_bal, 'skipped', true);
      CONTINUE;
    END IF;
    v_take := least(ca.per_cutoff_cents, v_bal, v_room);
    IF v_take > 0 THEN
      v_ded := v_ded || jsonb_build_object('label', v_ca_lbl, 'amount', v_take, 'cash_advance', ca.id, 'balance_after', v_bal - v_take, 'total', ca.given_cents);
      v_room := v_room - v_take;
    END IF;
    v_notes := v_notes || jsonb_build_object('kind', 'CA', 'cash_advance', ca.id, 'date', ca.given_on, 'total', ca.given_cents,
                 'deducted', v_take, 'balance', v_bal - v_take, 'skipped', false, 'short', v_take < least(ca.per_cutoff_cents, v_bal));
  END LOOP;
  -- update-0136 (CHRIS Dec 13): SSS loans are not deducted until Accounting confirms the amounts; say so on the payslip.
  IF EXISTS (SELECT 1 FROM public.sss_loans l WHERE l.employee_id = p_employee AND l.active AND NOT l.deduct
             AND (l.schedule = 'BOTH' OR (l.schedule = 'FIRST') = v_first)) THEN
    v_notes := v_notes || jsonb_build_object('kind', 'SSS', 'text',
      'SSS loan: not deducted on this payslip. The amount to deduct still needs confirmation from Accounting.');
  END IF;
  SELECT coalesce(sum((x ->> 'amount')::bigint), 0) INTO v_dtotal FROM jsonb_array_elements(v_ded) x;

  INSERT INTO public.payslips (run_id, organization_id, employee_id, basis, rate_cents, earnings, deductions, commissions, attendance,
                               gross_cents, deductions_cents, net_cents, notes, computed_at)
  VALUES (p_run, r.organization_id, p_employee, ps.basis, ps.rate_cents, v_earn, v_ded, v_comm_list,
          jsonb_build_object('worked', n_worked, 'paid_leave', n_paid_leave, 'unpaid_leave', n_unpaid_leave, 'absent', n_absent,
                             'late_min', v_late_min, 'daily_rate', round(v_daily)),
          v_gross, v_dtotal, v_gross - v_dtotal, v_notes, now())
  ON CONFLICT (run_id, employee_id) DO UPDATE SET basis = EXCLUDED.basis, rate_cents = EXCLUDED.rate_cents, earnings = EXCLUDED.earnings,
    deductions = EXCLUDED.deductions, commissions = EXCLUDED.commissions, attendance = EXCLUDED.attendance, gross_cents = EXCLUDED.gross_cents,
    deductions_cents = EXCLUDED.deductions_cents, net_cents = EXCLUDED.net_cents, notes = EXCLUDED.notes, computed_at = now();
END $$;
REVOKE ALL ON FUNCTION private.compute_payslip(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Final: as before (update-0046), plus each cash advance deduction is saved as a payment and paid-off ones close.
CREATE OR REPLACE FUNCTION public.finalize_payroll(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_org uuid := private.current_org_id(); v_me uuid := private.current_user_id(); r public.payroll_runs%ROWTYPE; v_n integer;
BEGIN
  IF NOT private.can_payroll() THEN RETURN private.deny(NULL, 'payroll'); END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = p_run AND organization_id = v_org FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND'); END IF;
  IF r.state = 'FINAL' THEN RETURN jsonb_build_object('ok', false, 'error', 'PAYROLL_IS_FINAL'); END IF;
  IF (now() AT TIME ZONE 'Asia/Manila')::date < r.period_end THEN RETURN jsonb_build_object('ok', false, 'error', 'CUTOFF_NOT_OVER'); END IF;
  PERFORM private.compute_run(p_run);
  INSERT INTO public.commission_paid (commission_line_id, payslip_id)
  SELECT (c ->> 'id')::uuid, p.id FROM public.payslips p, jsonb_array_elements(p.commissions) c WHERE p.run_id = p_run
  ON CONFLICT DO NOTHING;
  -- update-0136: cash advance deductions on these payslips are now paid.
  INSERT INTO public.cash_advance_payments (organization_id, cash_advance_id, kind, amount_cents, paid_on, payslip_id, created_by)
  SELECT v_org, (x ->> 'cash_advance')::uuid, 'PAYSLIP', (x ->> 'amount')::bigint, r.period_end, p.id, v_me
  FROM public.payslips p, jsonb_array_elements(p.deductions) x WHERE p.run_id = p_run AND x ? 'cash_advance'
  ON CONFLICT DO NOTHING;
  UPDATE public.cash_advances c SET state = 'PAID', closed_at = now()
  WHERE c.organization_id = v_org AND c.state = 'ACTIVE' AND private.ca_balance(c.id) = 0;
  SELECT count(*) INTO v_n FROM public.payslips WHERE run_id = p_run;
  UPDATE public.payroll_runs SET state = 'FINAL', finalized_by = v_me, finalized_at = now() WHERE id = p_run;
  INSERT INTO public.notifications (organization_id, user_id, kind, title, body, link, created_by)
  SELECT v_org, e.app_user_id, 'PAYSLIP_READY', 'Your payslip is ready',
         'Payslip ' || p.slip_no || ' for ' || to_char(r.period_start, 'Mon FMDD') || ' to ' || to_char(r.period_end, 'Mon FMDD, YYYY') || '. Tap to view or save it.',
         '/payslips/' || p.id, v_me
  FROM public.payslips p JOIN public.employees e ON e.id = p.employee_id WHERE p.run_id = p_run AND e.app_user_id IS NOT NULL;
  PERFORM private.audit(NULL, 'PAYROLL_FINALIZED', 'payroll_run', p_run::text, NULL, jsonb_build_object('payslips', v_n));
  RETURN jsonb_build_object('ok', true, 'payslips', v_n);
END $$;

-- Recompute every draft payslip (final payslips are never touched).
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT s.run_id, s.employee_id FROM public.payslips s JOIN public.payroll_runs r ON r.id = s.run_id WHERE r.state = 'DRAFT' LOOP
    PERFORM private.compute_payslip(p.run_id, p.employee_id);
  END LOOP;
END $$;
