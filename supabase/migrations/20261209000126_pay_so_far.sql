-- update-0126 (v1.14.0, CHRIS Dec 10 2026): "I want employees to have a running total of their salaries and
-- commissions on their payslip page now."
-- public.pay_so_far(): the current cutoff up to today, worked out with the same day rules as private.compute_payslip
-- (update-0084): salary earned so far, holiday premiums, and commissions that would go on this cutoff's payslip,
-- plus commissions still waiting for sign-off or held for missing photos. Reads only; changes nothing.
-- Safe to run more than once.

CREATE OR REPLACE FUNCTION public.pay_so_far(p_employee uuid DEFAULT NULL, p_day date DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Manila')::date;
  v_day date := coalesce(p_day, (now() AT TIME ZONE 'Asia/Manila')::date);
  v_emp uuid := coalesce(p_employee, private.my_employee_id());
  v_org uuid;
  c record;
  ps public.pay_settings%ROWTYPE;
  v_grace integer; v_rules jsonb; v_divisor numeric; v_special_premium boolean; v_att_from date;
  v_csr boolean; v_first boolean; v_daily numeric; v_half bigint;
  d record;
  n_worked integer := 0; n_paid_leave integer := 0; n_unpaid_leave integer := 0; n_absent integer := 0;
  v_reg_worked integer := 0; v_spec_worked integer := 0; v_reg_off integer := 0; n_sched integer := 0;
  v_salary bigint; v_hol bigint := 0; v_earn jsonb := '[]';
  v_comm bigint := 0; v_comm_list jsonb := '[]';
  v_pend bigint := 0; v_pend_n integer := 0; v_held bigint := 0; v_held_n integer := 0;
BEGIN
  IF v_emp IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'NO_EMPLOYEE'); END IF;
  -- Your own running total; owners and the GM may look at anyone's.
  IF v_emp IS DISTINCT FROM private.my_employee_id() AND NOT private.can_payroll() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_ALLOWED');
  END IF;
  IF v_day > v_today THEN v_day := v_today; END IF;
  SELECT organization_id, upper(coalesce(position, '')) = 'CSR' INTO v_org, v_csr FROM public.employees WHERE id = v_emp;
  IF v_org IS DISTINCT FROM private.current_org_id() THEN RETURN jsonb_build_object('ok', false, 'error', 'NOT_ALLOWED'); END IF;
  SELECT * INTO c FROM private.cutoff_of(v_day);
  SELECT * INTO ps FROM public.pay_settings WHERE employee_id = v_emp;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', true, 'no_pay', true, 'period_start', c.c_start, 'period_end', c.c_end, 'as_of', v_day);
  END IF;

  SELECT late_grace_minutes, coalesce(payroll_rules, '{}') INTO v_grace, v_rules FROM public.organizations WHERE id = v_org;
  v_special_premium := coalesce((v_rules ->> 'special_worked_premium')::boolean, true);
  v_divisor := coalesce((v_rules ->> 'daily_divisor')::numeric, 26);
  v_att_from := coalesce((v_rules ->> 'attendance_from')::date, date '2026-11-25');
  v_first := extract(day FROM c.c_start) = 1;
  v_daily := CASE ps.basis WHEN 'MONTHLY' THEN ps.rate_cents / v_divisor ELSE ps.rate_cents END;
  v_half := CASE WHEN v_first THEN ps.rate_cents / 2 ELSE ps.rate_cents - ps.rate_cents / 2 END;

  -- Day by day from the published schedule, from the cutoff's first day up to today (same rules as the payslip).
  FOR d IN
    SELECT s.work_date, s.is_off, s.leave_type, h.kind AS hol,
           EXISTS (SELECT 1 FROM public.time_punches t WHERE t.employee_id = s.employee_id AND t.work_date = s.work_date AND t.kind = 'IN') AS tin,
           private.is_irregular(s.employee_id, s.work_date) AS irregular,
           EXISTS (SELECT 1 FROM public.service_logs sl WHERE sl.service_date = s.work_date AND sl.state <> 'REJECTED'
                     AND (sl.performer_id = s.employee_id OR sl.assistant_id = s.employee_id)) AS served,
           EXISTS (SELECT 1 FROM public.leave_requests l WHERE l.employee_id = s.employee_id AND l.state = 'APPROVED' AND l.with_pay
                     AND s.work_date BETWEEN l.start_date AND l.end_date) AS paid_leave
    FROM public.shifts s LEFT JOIN public.holidays h ON h.organization_id = s.organization_id AND h.holiday_date = s.work_date
    WHERE s.employee_id = v_emp AND s.state = 'PUBLISHED' AND s.work_date BETWEEN c.c_start AND least(c.c_end, v_day)
    ORDER BY s.work_date
  LOOP
    IF NOT d.is_off THEN n_sched := n_sched + 1; END IF;
    IF d.is_off THEN
      IF d.leave_type IN ('VL','SL') THEN
        IF d.paid_leave THEN n_paid_leave := n_paid_leave + 1; ELSE n_unpaid_leave := n_unpaid_leave + 1; END IF;
      ELSIF d.leave_type = 'ABSENT' AND d.hol IS DISTINCT FROM 'REGULAR' THEN n_absent := n_absent + 1;
      ELSIF d.hol = 'REGULAR' THEN v_reg_off := v_reg_off + 1;
      END IF;
    ELSIF d.tin OR d.served OR d.work_date < v_att_from THEN
      n_worked := n_worked + 1;
      IF d.hol = 'REGULAR' THEN v_reg_worked := v_reg_worked + 1; ELSIF d.hol = 'SPECIAL' THEN v_spec_worked := v_spec_worked + 1; END IF;
    ELSIF d.work_date < v_today AND NOT d.irregular THEN
      IF d.hol = 'REGULAR' THEN v_reg_off := v_reg_off + 1; ELSE n_absent := n_absent + 1; END IF;
    END IF;
  END LOOP;

  -- Salary earned so far: a day's pay for every paid day so far (worked, paid leave, regular holiday off).
  -- Monthly-paid staff never pass half of the monthly salary, which is what the payslip pays for the cutoff.
  v_salary := round(v_daily * (n_worked + n_paid_leave + v_reg_off));
  IF ps.basis = 'MONTHLY' THEN v_salary := least(v_salary, v_half); END IF;
  v_earn := v_earn || jsonb_build_object('label', 'Salary so far (' || (n_worked + n_paid_leave + v_reg_off) || ' paid day'
              || CASE WHEN n_worked + n_paid_leave + v_reg_off = 1 THEN '' ELSE 's' END || ')', 'amount', v_salary);
  IF v_reg_worked > 0 AND NOT v_csr THEN
    v_hol := v_hol + round(v_daily * v_reg_worked);
    v_earn := v_earn || jsonb_build_object('label', 'Regular holiday worked (+100%, ' || v_reg_worked || ' day' || CASE WHEN v_reg_worked > 1 THEN 's' ELSE '' END || ')', 'amount', round(v_daily * v_reg_worked));
  END IF;
  IF v_spec_worked > 0 AND v_special_premium AND NOT v_csr THEN
    v_hol := v_hol + round(v_daily * 0.3 * v_spec_worked);
    v_earn := v_earn || jsonb_build_object('label', 'Special day worked (+30%, ' || v_spec_worked || ' day' || CASE WHEN v_spec_worked > 1 THEN 's' ELSE '' END || ')', 'amount', round(v_daily * 0.3 * v_spec_worked));
  END IF;

  -- Commissions that would go on this cutoff's payslip today: signed off, dated up to today, photos complete,
  -- not paid on an earlier final payslip (same rule as the payslip).
  SELECT coalesce(sum(cl.amount_cents), 0),
         coalesce(jsonb_agg(jsonb_build_object('id', cl.id, 'date', l.service_date, 'service', sv.name, 'role', cl.role,
                    'paid', l.amount_paid_cents, 'amount', cl.amount_cents) ORDER BY l.service_date, sv.name), '[]')
    INTO v_comm, v_comm_list
  FROM public.commission_lines cl JOIN public.service_logs l ON l.id = cl.service_log_id JOIN public.services sv ON sv.id = l.service_id
  WHERE cl.employee_id = v_emp AND l.state = 'APPROVED' AND l.service_date <= least(c.c_end, v_day) AND NOT l.photos_due
    AND NOT EXISTS (SELECT 1 FROM public.commission_paid cp WHERE cp.commission_line_id = cl.id);
  IF v_comm > 0 THEN v_earn := v_earn || jsonb_build_object('label', 'Commission (' || jsonb_array_length(v_comm_list) || ')', 'amount', v_comm); END IF;

  -- Not counted yet: waiting for a manager's sign-off, or signed off but held until the photos and waiver are added.
  SELECT coalesce(sum(cl.amount_cents) FILTER (WHERE l.state = 'PENDING'), 0), count(*) FILTER (WHERE l.state = 'PENDING' AND cl.amount_cents > 0),
         coalesce(sum(cl.amount_cents) FILTER (WHERE l.state = 'APPROVED' AND l.photos_due), 0), count(*) FILTER (WHERE l.state = 'APPROVED' AND l.photos_due AND cl.amount_cents > 0)
    INTO v_pend, v_pend_n, v_held, v_held_n
  FROM public.commission_lines cl JOIN public.service_logs l ON l.id = cl.service_log_id
  WHERE cl.employee_id = v_emp AND l.service_date <= least(c.c_end, v_day)
    AND NOT EXISTS (SELECT 1 FROM public.commission_paid cp WHERE cp.commission_line_id = cl.id);

  RETURN jsonb_build_object('ok', true, 'period_start', c.c_start, 'period_end', c.c_end, 'as_of', least(c.c_end, v_day),
    'basis', ps.basis, 'rate_cents', ps.rate_cents, 'daily_rate', round(v_daily), 'half_cents', v_half,
    'earnings', v_earn, 'salary_cents', v_salary + v_hol, 'commission_cents', v_comm, 'total_cents', v_salary + v_hol + v_comm,
    'commissions', v_comm_list,
    'pending', jsonb_build_object('count', v_pend_n, 'cents', v_pend), 'held', jsonb_build_object('count', v_held_n, 'cents', v_held),
    'allowance_cents', ps.allowance_cents, 'cola_cents', CASE WHEN v_first THEN ps.cola_cents ELSE 0 END,
    'attendance', jsonb_build_object('worked', n_worked, 'paid_leave', n_paid_leave, 'unpaid_leave', n_unpaid_leave,
                                     'absent', n_absent, 'scheduled', n_sched));
END $$;
REVOKE ALL ON FUNCTION public.pay_so_far(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_so_far(uuid, date) TO authenticated;

SELECT 'update-0126 is installed' AS result;
