-- update-0138: reversible check-ins. Never return raw audit payloads or allow a caller to pick a destination.
CREATE INDEX IF NOT EXISTS booking_audit_lookup ON public.audit_events (organization_id, resource_id, id DESC)
  WHERE resource_type = 'booking';

CREATE OR REPLACE FUNCTION private.visit_review(b public.bookings) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  latest public.audit_events%ROWTYPE;
  step public.audit_events%ROWTYPE;
  target text;
  reason text;
  events jsonb;
BEGIN
  SELECT * INTO latest FROM public.audit_events
    WHERE organization_id=b.organization_id AND resource_type='booking' AND resource_id=b.id::text
    ORDER BY id DESC LIMIT 1;
  SELECT * INTO step FROM public.audit_events
    WHERE organization_id=b.organization_id AND resource_type='booking' AND resource_id=b.id::text
      AND action <> 'BOOKING_NOTE' ORDER BY id DESC LIMIT 1;
  target := step.prior_value->>'status';
  IF b.status NOT IN ('ARRIVING','ARRIVED') OR step.action='BOOKING_VISIT_UNDO' THEN
    reason := 'NO_UPDATE';
  ELSIF EXISTS (SELECT 1 FROM public.service_logs WHERE booking_id=b.id AND state<>'REJECTED') THEN
    reason := 'LINKED';
  ELSIF latest.id IS NULL OR latest.branch_id IS DISTINCT FROM b.branch_id
      OR latest.occurred_at IS DISTINCT FROM b.status_at OR latest.actor_id IS DISTINCT FROM b.status_by
      OR step.branch_id IS DISTINCT FROM b.branch_id OR step.action IS DISTINCT FROM 'BOOKING_' || b.status
      OR (step.prior_value->>'date') IS DISTINCT FROM b.appointment_date::text
      OR target IS NULL OR NOT (target IN ('BOOKED','CONFIRMED') OR (target='ARRIVING' AND b.status='ARRIVED')) THEN
    reason := 'UNKNOWN';
  ELSIF (private.can_book() OR (target='ARRIVING' AND private.has_role(ARRAY['MANAGER','CLINICIAN','CASHIER'], b.branch_id))) IS NOT TRUE THEN
    reason := 'FORBIDDEN';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('actor',actor_id,'at',occurred_at,'undo',action='BOOKING_VISIT_UNDO',
           'from', prior_value->>'status','to',CASE WHEN action='BOOKING_VISIT_UNDO' THEN next_value->>'status' ELSE substr(action,9) END)
           ORDER BY id DESC) INTO events
    FROM (SELECT * FROM public.audit_events WHERE organization_id=b.organization_id
      AND resource_type='booking' AND resource_id=b.id::text AND branch_id=b.branch_id
      AND action IN ('BOOKING_ARRIVED','BOOKING_ARRIVING','BOOKING_VISIT_UNDO','BOOKING_CONFIRMED','BOOKING_BOOKED')
      AND prior_value->>'date'=b.appointment_date::text ORDER BY id DESC LIMIT 10) recent;
  RETURN jsonb_build_object('status',b.status,'updated',b.updated_at,'reason',reason,'history',coalesce(events,'[]'::jsonb),
    'event',CASE WHEN reason IS NULL THEN step.id::text END,'target',CASE WHEN reason IS NULL THEN target END);
END $$;
REVOKE ALL ON FUNCTION private.visit_review(public.bookings) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.visit_updates(p_ids uuid[]) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_object_agg(b.id, private.visit_review(b)), '{}'::jsonb)
  FROM public.bookings b
  WHERE b.id=ANY(p_ids) AND cardinality(p_ids)<=500 AND private.current_user_id() IS NOT NULL
    AND b.organization_id=private.current_org_id() AND private.can_see_bookings(b.branch_id)
$$;
REVOKE ALL ON FUNCTION public.visit_updates(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.visit_updates(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.undo_visit_update(p_id uuid, p_event bigint, p_updated timestamptz, p_date date, p_branch uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  b public.bookings%ROWTYPE;
  actor uuid := private.current_user_id();
  review jsonb;
  target text;
BEGIN
  IF actor IS NULL THEN RETURN jsonb_build_object('ok',false,'error','NOT_AUTHENTICATED'); END IF;
  SELECT * INTO b FROM public.bookings WHERE id=p_id AND organization_id=private.current_org_id() FOR UPDATE;
  IF NOT FOUND OR private.can_see_bookings(b.branch_id) IS NOT TRUE THEN
    RETURN jsonb_build_object('ok',false,'error','NOT_FOUND');
  END IF;
  IF b.updated_at IS DISTINCT FROM p_updated OR b.appointment_date IS DISTINCT FROM p_date OR b.branch_id IS DISTINCT FROM p_branch THEN
    RETURN jsonb_build_object('ok',false,'error','STALE');
  END IF;
  review := private.visit_review(b);
  target := review->>'target';
  IF target IS NULL OR p_event IS NULL OR (review->>'event') IS DISTINCT FROM p_event::text THEN
    RETURN jsonb_build_object('ok',false,'error',coalesce(review->>'reason','STALE'));
  END IF;
  UPDATE public.bookings SET status=target, status_by=actor, status_at=now(), updated_at=now() WHERE id=b.id;
  PERFORM private.audit(b.branch_id,'BOOKING_VISIT_UNDO','booking',b.id::text,
    jsonb_build_object('status',b.status,'date',b.appointment_date,'event',p_event),
    jsonb_build_object('status',target,'date',b.appointment_date));
  RETURN jsonb_build_object('ok',true,'status',target);
END $$;
REVOKE ALL ON FUNCTION public.undo_visit_update(uuid,bigint,timestamptz,date,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.undo_visit_update(uuid,bigint,timestamptz,date,uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
