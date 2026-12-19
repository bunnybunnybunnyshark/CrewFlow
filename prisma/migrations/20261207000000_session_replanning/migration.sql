ALTER TABLE "technicians" ADD COLUMN "phone" TEXT;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS "UserRole"
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT role FROM public.users WHERE id = auth.uid() $$;
REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

-- Keep reads organization-scoped, and limit ordinary writes to owners and dispatchers.
DROP POLICY IF EXISTS organization_member_access ON organizations;
CREATE POLICY organization_member_read ON organizations FOR SELECT TO authenticated
  USING (id = public.current_organization_id());
CREATE POLICY organization_owner_update ON organizations FOR UPDATE TO authenticated
  USING (id = public.current_organization_id() AND public.current_user_role() = 'OWNER')
  WITH CHECK (id = public.current_organization_id() AND public.current_user_role() = 'OWNER');

DROP POLICY IF EXISTS organization_technician_access ON technicians;
CREATE POLICY organization_technician_read ON technicians FOR SELECT TO authenticated
  USING (organization_id = public.current_organization_id());
CREATE POLICY organization_technician_write ON technicians FOR ALL TO authenticated
  USING (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'))
  WITH CHECK (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'));

DROP POLICY IF EXISTS organization_customer_access ON customers;
CREATE POLICY organization_customer_read ON customers FOR SELECT TO authenticated
  USING (organization_id = public.current_organization_id());
CREATE POLICY organization_customer_write ON customers FOR ALL TO authenticated
  USING (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'))
  WITH CHECK (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'));

DROP POLICY IF EXISTS organization_job_access ON jobs;
CREATE POLICY organization_job_read ON jobs FOR SELECT TO authenticated
  USING (organization_id = public.current_organization_id());
CREATE POLICY organization_job_write ON jobs FOR ALL TO authenticated
  USING (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'))
  WITH CHECK (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'));

DROP POLICY IF EXISTS organization_task_access ON tasks;
CREATE POLICY organization_task_read ON tasks FOR SELECT TO authenticated
  USING (organization_id = public.current_organization_id());
CREATE POLICY organization_task_write ON tasks FOR ALL TO authenticated
  USING (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'))
  WITH CHECK (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'));

DROP POLICY IF EXISTS organization_part_access ON parts;
CREATE POLICY organization_part_read ON parts FOR SELECT TO authenticated
  USING (organization_id = public.current_organization_id());
CREATE POLICY organization_part_write ON parts FOR ALL TO authenticated
  USING (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'))
  WITH CHECK (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'));

DROP POLICY IF EXISTS organization_permit_access ON permits;
CREATE POLICY organization_permit_read ON permits FOR SELECT TO authenticated
  USING (organization_id = public.current_organization_id());
CREATE POLICY organization_permit_write ON permits FOR ALL TO authenticated
  USING (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'))
  WITH CHECK (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'));

DROP POLICY IF EXISTS organization_assignment_access ON assignments;
CREATE POLICY organization_assignment_read ON assignments FOR SELECT TO authenticated
  USING (organization_id = public.current_organization_id());
CREATE POLICY organization_assignment_write ON assignments FOR ALL TO authenticated
  USING (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'))
  WITH CHECK (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'));

DROP POLICY IF EXISTS organization_audit_access ON audit_log;
CREATE POLICY organization_audit_read ON audit_log FOR SELECT TO authenticated
  USING (organization_id = public.current_organization_id());
CREATE POLICY organization_audit_insert ON audit_log FOR INSERT TO authenticated
  WITH CHECK (organization_id = public.current_organization_id() AND public.current_user_role() IN ('OWNER', 'DISPATCHER'));

DROP POLICY IF EXISTS task_dependency_access ON task_dependencies;
CREATE POLICY task_dependency_read ON task_dependencies FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id));
CREATE POLICY task_dependency_write ON task_dependencies FOR ALL TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'DISPATCHER') AND EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id))
  WITH CHECK (public.current_user_role() IN ('OWNER', 'DISPATCHER') AND EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id) AND EXISTS (SELECT 1 FROM tasks WHERE tasks.id = depends_on_task_id));

DROP POLICY IF EXISTS task_requirement_access ON task_requirements;
CREATE POLICY task_requirement_read ON task_requirements FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id));
CREATE POLICY task_requirement_write ON task_requirements FOR ALL TO authenticated
  USING (public.current_user_role() IN ('OWNER', 'DISPATCHER') AND EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id))
  WITH CHECK (public.current_user_role() IN ('OWNER', 'DISPATCHER') AND EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id)
    AND (part_id IS NULL OR EXISTS (SELECT 1 FROM parts WHERE parts.id = part_id))
    AND (permit_id IS NULL OR EXISTS (SELECT 1 FROM permits WHERE permits.id = permit_id)));

CREATE OR REPLACE FUNCTION public.approve_schedule_replan(p_changes jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $$
DECLARE
  v_org_id uuid := public.current_organization_id();
  v_actor_id uuid := auth.uid();
  v_role "UserRole" := public.current_user_role();
  v_change jsonb;
  v_task_id uuid;
  v_task tasks%ROWTYPE;
  v_new_start timestamptz;
  v_new_end timestamptz;
  v_technician_ids uuid[];
  v_old_assignments jsonb;
  v_new_assignments jsonb;
  v_old jsonb;
  v_new jsonb;
  v_result jsonb := '[]'::jsonb;
  v_action text;
BEGIN
  IF v_org_id IS NULL OR v_actor_id IS NULL THEN
    RAISE EXCEPTION 'A signed-in organization member is required.' USING ERRCODE = '42501';
  END IF;
  IF v_role NOT IN ('OWNER', 'DISPATCHER') THEN
    RAISE EXCEPTION 'Only owners and dispatchers may approve schedule changes.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_changes) <> 'array' OR jsonb_array_length(p_changes) < 1 OR jsonb_array_length(p_changes) > 500 THEN
    RAISE EXCEPTION 'A re-plan must contain between one and 500 task changes.' USING ERRCODE = '22023';
  END IF;

  FOR v_change IN SELECT value FROM jsonb_array_elements(p_changes) AS item(value) LOOP
    v_task_id := (v_change->>'taskId')::uuid;
    SELECT * INTO v_task FROM tasks WHERE id = v_task_id AND organization_id = v_org_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Task % is outside this organization.', v_task_id USING ERRCODE = '42501'; END IF;

    SELECT coalesce(jsonb_agg(jsonb_build_object('technicianId', technician_id, 'startAt', start_at, 'endAt', end_at)), '[]'::jsonb)
      INTO v_old_assignments FROM assignments WHERE task_id = v_task_id AND organization_id = v_org_id;
    v_old := jsonb_build_object('startAt', v_task.scheduled_start, 'endAt', v_task.scheduled_end, 'technicians', v_old_assignments);

    DELETE FROM assignments WHERE task_id = v_task_id AND organization_id = v_org_id;
    IF v_change->>'newStartAt' IS NULL OR v_change->>'newEndAt' IS NULL THEN
      UPDATE tasks SET status = 'BLOCKED', scheduled_start = NULL, scheduled_end = NULL WHERE id = v_task_id;
      v_new_assignments := '[]'::jsonb;
      v_new := jsonb_build_object('startAt', NULL, 'endAt', NULL, 'technicians', v_new_assignments, 'status', 'BLOCKED');
    ELSE
      v_new_start := (v_change->>'newStartAt')::timestamptz;
      v_new_end := (v_change->>'newEndAt')::timestamptz;
      IF v_new_end <= v_new_start OR v_new_end - v_new_start <> v_task.duration_min * interval '1 minute' THEN
        RAISE EXCEPTION 'Task % has an invalid duration.', v_task_id USING ERRCODE = '22023';
      END IF;
      SELECT coalesce(array_agg(value::uuid), ARRAY[]::uuid[]) INTO v_technician_ids
        FROM jsonb_array_elements_text(coalesce(v_change->'technicianIds', '[]'::jsonb)) AS requested(value);
      IF cardinality(v_technician_ids) <> (SELECT count(DISTINCT id) FROM unnest(v_technician_ids) AS chosen(id)) THEN
        RAISE EXCEPTION 'A technician can only be assigned once per task.' USING ERRCODE = '22023';
      END IF;
      IF EXISTS (SELECT 1 FROM unnest(v_technician_ids) AS chosen(id) WHERE NOT EXISTS (SELECT 1 FROM technicians WHERE id = chosen.id AND organization_id = v_org_id AND active)) THEN
        RAISE EXCEPTION 'Every assigned technician must be active and belong to this organization.' USING ERRCODE = '42501';
      END IF;
      IF EXISTS (
        SELECT 1 FROM task_requirements requirement
        WHERE requirement.task_id = v_task_id AND (
          SELECT count(*) FROM unnest(v_technician_ids) AS chosen(id)
          JOIN technicians technician ON technician.id = chosen.id AND technician.organization_id = v_org_id
          WHERE requirement.skill IS NULL OR EXISTS (SELECT 1 FROM unnest(technician.skills) AS skill(value) WHERE lower(skill.value) = lower(requirement.skill))
        ) < requirement.headcount
      ) THEN RAISE EXCEPTION 'Assigned crew does not meet a task skill or headcount requirement.' USING ERRCODE = '23514'; END IF;
      IF EXISTS (
        SELECT 1 FROM task_requirements requirement JOIN permits permit ON permit.id = requirement.permit_id
        WHERE requirement.task_id = v_task_id AND requirement.permit_id IS NOT NULL
          AND (permit.organization_id <> v_org_id OR permit.status <> 'APPROVED' OR permit.approval_date IS NULL OR permit.approval_date > v_new_start)
      ) THEN RAISE EXCEPTION 'A required permit is not approved by the scheduled start.' USING ERRCODE = '23514'; END IF;

      UPDATE tasks SET status = 'SCHEDULED', scheduled_start = v_new_start, scheduled_end = v_new_end WHERE id = v_task_id;
      INSERT INTO assignments (organization_id, task_id, technician_id, start_at, end_at)
        SELECT v_org_id, v_task_id, technician_id, v_new_start, v_new_end FROM unnest(v_technician_ids) AS selected(technician_id);
      SELECT coalesce(jsonb_agg(jsonb_build_object('technicianId', technician_id, 'startAt', v_new_start, 'endAt', v_new_end)), '[]'::jsonb)
        INTO v_new_assignments FROM unnest(v_technician_ids) AS selected(technician_id);
      v_new := jsonb_build_object('startAt', v_new_start, 'endAt', v_new_end, 'technicians', v_new_assignments, 'status', 'SCHEDULED');
    END IF;

    v_action := coalesce(v_change->>'action', 'REPLAN_APPROVED');
    IF v_action NOT IN ('REPLAN_APPROVED', 'TASK_RESCHEDULED') THEN RAISE EXCEPTION 'Unsupported audit action.' USING ERRCODE = '22023'; END IF;
    INSERT INTO audit_log (organization_id, actor_user_id, action, entity_type, entity_id, changes)
      VALUES (v_org_id, v_actor_id, v_action, 'task', v_task_id,
        jsonb_build_object('old', v_old, 'new', v_new, 'reason', coalesce(v_change->>'reason', 'Dispatcher approved schedule update')));
    v_result := v_result || jsonb_build_array(jsonb_build_object('taskId', v_task_id, 'old', v_old, 'new', v_new));
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM task_dependencies dependency
    JOIN tasks task ON task.id = dependency.task_id AND task.organization_id = v_org_id
    JOIN tasks predecessor ON predecessor.id = dependency.depends_on_task_id AND predecessor.organization_id = v_org_id
    WHERE task.scheduled_start IS NOT NULL AND predecessor.scheduled_end IS NOT NULL
      AND predecessor.scheduled_end > task.scheduled_start
  ) THEN RAISE EXCEPTION 'The approved changes violate a task dependency.' USING ERRCODE = '23514'; END IF;

  IF EXISTS (
    SELECT 1 FROM assignments first_assignment
    JOIN assignments second_assignment ON second_assignment.organization_id = first_assignment.organization_id
      AND second_assignment.technician_id = first_assignment.technician_id
      AND second_assignment.task_id > first_assignment.task_id
      AND first_assignment.start_at < second_assignment.end_at
      AND second_assignment.start_at < first_assignment.end_at
    WHERE first_assignment.organization_id = v_org_id
  ) THEN RAISE EXCEPTION 'An assigned technician has overlapping tasks.' USING ERRCODE = '23514'; END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_schedule_replan(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.approve_schedule_replan(jsonb) TO authenticated;
