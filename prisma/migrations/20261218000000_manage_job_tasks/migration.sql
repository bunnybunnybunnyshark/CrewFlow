CREATE OR REPLACE FUNCTION public.manage_job_tasks(p_job_id uuid, p_change jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $$
DECLARE
  v_org uuid := public.current_organization_id();
  v_actor uuid := auth.uid();
  v_role "UserRole" := public.current_user_role();
  v_type text := p_change->>'type';
  v_id uuid;
  v_after uuid;
  v_tech uuid;
  v_title text;
  v_duration integer;
  v_start timestamp;
  v_end timestamp;
  v_previous uuid;
  v_previous_end timestamp;
  v_external_end timestamp;
  v_next_free timestamp;
  v_ids uuid[];
  v_changed uuid[] := ARRAY[]::uuid[];
  v_count integer;
  v_task tasks%ROWTYPE;
  v_cycle boolean;
BEGIN
  IF v_org IS NULL OR v_actor IS NULL OR v_role IS NULL OR v_role NOT IN ('OWNER', 'DISPATCHER') THEN
    RAISE EXCEPTION 'Only owners and dispatchers may manage tasks.' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM jobs WHERE id = p_job_id AND organization_id = v_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Job not found.'; END IF;
  PERFORM 1 FROM tasks WHERE job_id = p_job_id AND organization_id = v_org FOR UPDATE;

  IF v_type = 'add' THEN
    v_title := btrim(p_change->>'title');
    v_duration := (p_change->>'durationMinutes')::integer;
    v_start := (p_change->>'startAt')::timestamptz AT TIME ZONE 'UTC';
    v_after := (p_change->>'afterTaskId')::uuid;
    v_tech := (p_change->>'technicianId')::uuid;
    IF v_title IS NULL OR length(v_title) NOT BETWEEN 1 AND 120 OR v_duration IS NULL OR v_duration NOT BETWEEN 1 AND 1440 OR v_start IS NULL THEN
      RAISE EXCEPTION 'Invalid task details.';
    END IF;
    v_end := v_start + v_duration * interval '1 minute';
    IF v_after IS NOT NULL THEN
      SELECT * INTO v_task FROM tasks WHERE id = v_after AND job_id = p_job_id AND organization_id = v_org;
      IF NOT FOUND THEN RAISE EXCEPTION 'Preceding task not found.'; END IF;
      IF v_task.scheduled_end IS NOT NULL AND v_start < v_task.scheduled_end THEN
        RAISE EXCEPTION 'Start the new task after its preceding task finishes.';
      END IF;
    END IF;
    IF v_tech IS NOT NULL THEN
      PERFORM 1 FROM technicians WHERE id = v_tech AND organization_id = v_org AND active;
      IF NOT FOUND THEN RAISE EXCEPTION 'Technician not found.'; END IF;
      IF EXISTS (SELECT 1 FROM assignments WHERE organization_id = v_org AND technician_id = v_tech AND start_at < v_end AND end_at > v_start) THEN
        RAISE EXCEPTION 'A technician is already assigned at that time.';
      END IF;
    END IF;
    v_id := gen_random_uuid();
    INSERT INTO tasks (id, organization_id, job_id, title, duration_min, status, scheduled_start, scheduled_end)
      VALUES (v_id, v_org, p_job_id, v_title, v_duration, CASE WHEN v_tech IS NULL THEN 'READY'::"TaskStatus" ELSE 'SCHEDULED'::"TaskStatus" END, v_start, v_end);
    IF v_after IS NOT NULL THEN INSERT INTO task_dependencies (task_id, depends_on_task_id) VALUES (v_id, v_after); END IF;
    IF v_tech IS NOT NULL THEN
      INSERT INTO assignments (id, organization_id, task_id, technician_id, start_at, end_at)
        VALUES (gen_random_uuid(), v_org, v_id, v_tech, v_start, v_end);
    END IF;
  ELSIF v_type = 'remove' THEN
    v_id := (p_change->>'taskId')::uuid;
    SELECT * INTO v_task FROM tasks WHERE id = v_id AND job_id = p_job_id AND organization_id = v_org;
    IF NOT FOUND OR v_task.status IN ('IN_PROGRESS', 'COMPLETED') THEN RAISE EXCEPTION 'Only tasks that have not started can be removed.'; END IF;
    INSERT INTO task_dependencies (task_id, depends_on_task_id)
      SELECT successor.task_id, predecessor.depends_on_task_id
      FROM task_dependencies successor JOIN task_dependencies predecessor ON predecessor.task_id = v_id
      WHERE successor.depends_on_task_id = v_id AND successor.task_id <> predecessor.depends_on_task_id
      ON CONFLICT DO NOTHING;
    DELETE FROM tasks WHERE id = v_id AND organization_id = v_org;
  ELSIF v_type = 'reorder' THEN
    IF jsonb_typeof(p_change->'taskIds') <> 'array' THEN RAISE EXCEPTION 'Invalid task order.'; END IF;
    SELECT array_agg(value::uuid ORDER BY ordinality) INTO v_ids
      FROM jsonb_array_elements_text(p_change->'taskIds') WITH ORDINALITY AS items(value, ordinality);
    SELECT count(*) INTO v_count FROM tasks WHERE job_id = p_job_id AND organization_id = v_org;
    IF v_count < 1 OR cardinality(v_ids) <> v_count OR (SELECT count(DISTINCT id) FROM unnest(v_ids) AS ids(id)) <> v_count
      OR EXISTS (SELECT 1 FROM unnest(v_ids) AS ids(id) LEFT JOIN tasks t ON t.id = ids.id AND t.job_id = p_job_id AND t.organization_id = v_org WHERE t.id IS NULL) THEN
      RAISE EXCEPTION 'The task list changed. Refresh and try again.';
    END IF;
    IF EXISTS (SELECT 1 FROM tasks WHERE job_id = p_job_id AND organization_id = v_org AND status IN ('IN_PROGRESS', 'COMPLETED')) THEN
      RAISE EXCEPTION 'Tasks cannot be reordered once work has started.';
    END IF;
    DELETE FROM task_dependencies d USING tasks child, tasks parent
      WHERE d.task_id = child.id AND d.depends_on_task_id = parent.id AND child.job_id = p_job_id AND parent.job_id = p_job_id
        AND child.organization_id = v_org AND parent.organization_id = v_org;
    FOREACH v_id IN ARRAY v_ids LOOP
      SELECT * INTO v_task FROM tasks WHERE id = v_id AND organization_id = v_org;
      SELECT max(parent.scheduled_end) INTO v_external_end FROM task_dependencies d JOIN tasks parent ON parent.id = d.depends_on_task_id
        WHERE d.task_id = v_id AND parent.job_id <> p_job_id;
      v_start := greatest(coalesce(v_task.scheduled_start, now() AT TIME ZONE 'UTC'), v_previous_end, v_external_end);
      v_end := v_start + v_task.duration_min * interval '1 minute';
      LOOP
        SELECT max(other.end_at) INTO v_next_free
          FROM assignments crew JOIN assignments other ON other.technician_id = crew.technician_id
          JOIN tasks other_task ON other_task.id = other.task_id
          WHERE crew.task_id = v_id AND crew.organization_id = v_org AND other.organization_id = v_org
            AND other_task.job_id <> p_job_id AND other.start_at < v_end AND other.end_at > v_start;
        EXIT WHEN v_next_free IS NULL;
        v_start := v_next_free;
        v_end := v_start + v_task.duration_min * interval '1 minute';
      END LOOP;
      IF v_start IS DISTINCT FROM v_task.scheduled_start THEN
        v_changed := array_append(v_changed, v_id);
        UPDATE tasks SET scheduled_start = v_start, scheduled_end = v_end WHERE id = v_id;
        UPDATE assignments SET start_at = v_start, end_at = v_end WHERE task_id = v_id AND organization_id = v_org;
      END IF;
      IF v_previous IS NOT NULL THEN INSERT INTO task_dependencies (task_id, depends_on_task_id) VALUES (v_id, v_previous); END IF;
      v_previous := v_id;
      v_previous_end := v_end;
    END LOOP;
    IF EXISTS (
      SELECT 1 FROM assignments a JOIN assignments b ON a.technician_id = b.technician_id AND a.id <> b.id
      WHERE a.organization_id = v_org AND b.organization_id = v_org AND a.task_id = ANY(v_changed)
        AND a.start_at < b.end_at AND a.end_at > b.start_at
    ) THEN RAISE EXCEPTION 'A technician is already assigned at that time.'; END IF;
    IF EXISTS (
      SELECT 1 FROM task_dependencies d JOIN tasks child ON child.id = d.task_id JOIN tasks parent ON parent.id = d.depends_on_task_id
      WHERE (child.id = ANY(v_changed) OR parent.id = ANY(v_changed)) AND child.scheduled_start < parent.scheduled_end
    ) THEN RAISE EXCEPTION 'This order overlaps a dependent task.'; END IF;
    WITH RECURSIVE walk(root, node) AS (
      SELECT task_id, depends_on_task_id FROM task_dependencies WHERE task_id = ANY(v_ids)
      UNION
      SELECT w.root, d.depends_on_task_id FROM walk w JOIN task_dependencies d ON d.task_id = w.node
    ) SELECT EXISTS (SELECT 1 FROM walk WHERE root = node) INTO v_cycle;
    IF v_cycle THEN RAISE EXCEPTION 'This order would create a dependency cycle.'; END IF;
    v_id := NULL;
  ELSE
    RAISE EXCEPTION 'Unsupported task change.';
  END IF;

  INSERT INTO audit_log (id, organization_id, actor_user_id, action, entity_type, entity_id, changes)
    VALUES (gen_random_uuid(), v_org, v_actor, 'JOB_TASKS_UPDATED', 'job', p_job_id, p_change);
  RETURN jsonb_build_object('taskId', CASE WHEN v_type = 'add' THEN v_id ELSE NULL END);
END;
$$;

REVOKE ALL ON FUNCTION public.manage_job_tasks(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.manage_job_tasks(uuid, jsonb) TO authenticated;
