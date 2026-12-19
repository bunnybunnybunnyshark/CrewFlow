-- Repeatable demo dataset: three organizations, twelve technicians, forty jobs,
-- three ordered tasks per job (80 dependency edges).
DO $$
DECLARE
  org_id uuid;
  customer_id uuid;
  part_id uuid;
  permit_id uuid;
  job_id uuid;
  task_ids uuid[];
  task_id uuid;
  tech_id uuid;
  org_no integer;
  job_no integer;
  tech_no integer;
  task_no integer;
  all_skills text[] := ARRAY['HVAC', 'Electrical', 'Plumbing', 'Refrigeration'];
  task_titles text[][] := ARRAY[
    ARRAY['Inspect existing system', 'Prepare work area', 'Install replacement unit'],
    ARRAY['Trace circuit fault', 'Secure electrical permit', 'Replace service panel'],
    ARRAY['Assess water heater', 'Isolate supply lines', 'Install new heater']
  ];
BEGIN
  FOR org_no IN 1..3 LOOP
    org_id := md5('crewflow-org-' || org_no)::uuid;
    customer_id := md5('crewflow-customer-' || org_no)::uuid;
    part_id := md5('crewflow-part-' || org_no)::uuid;
    permit_id := md5('crewflow-permit-' || org_no)::uuid;

    INSERT INTO organizations (id, name, timezone) VALUES
      (org_id, (ARRAY['Northstar Mechanical', 'BrightLine Electric', 'Harbor Build Co.'])[org_no], 'America/New_York')
      ON CONFLICT (id) DO NOTHING;
    INSERT INTO customers (id, organization_id, name, email, phone, address, latitude, longitude) VALUES
      (customer_id, org_id, (ARRAY['Miller Properties', 'Cedar Grove School', 'Riverside Market'])[org_no],
       'dispatch+' || org_no || '@example.com', '(212) 555-01' || org_no, '10' || org_no || ' Main Street, New York, NY',
       40.712800 + org_no * 0.01, -74.006000 - org_no * 0.01)
      ON CONFLICT (id) DO NOTHING;
    INSERT INTO parts (id, organization_id, sku, name, stock_level) VALUES
      (part_id, org_id, 'DEMO-' || org_no || '-UNIT', 'Replacement service unit', 8)
      ON CONFLICT (id) DO NOTHING;
    INSERT INTO permits (id, organization_id, name, status, approval_date) VALUES
      (permit_id, org_id, 'Trade work permit ' || org_no,
       CASE WHEN org_no = 2 THEN 'PENDING'::"PermitStatus" ELSE 'APPROVED'::"PermitStatus" END,
       CASE WHEN org_no = 2 THEN NULL ELSE now() - interval '2 days' END)
      ON CONFLICT (id) DO NOTHING;

    FOR tech_no IN 1..4 LOOP
      tech_id := md5('crewflow-tech-' || org_no || '-' || tech_no)::uuid;
      INSERT INTO technicians (id, organization_id, name, phone, skills, working_hours, home_base_lat, home_base_lng)
      VALUES (tech_id, org_id,
        (ARRAY['Avery Chen', 'Jordan Rivera', 'Morgan Patel', 'Casey Brooks'])[tech_no],
        '(212) 555-02' || org_no || tech_no,
        ARRAY[all_skills[((org_no + tech_no - 2) % 4) + 1], all_skills[((org_no + tech_no - 1) % 4) + 1]],
        '{"monday":{"start":"08:00","end":"17:00"},"tuesday":{"start":"08:00","end":"17:00"},"wednesday":{"start":"08:00","end":"17:00"},"thursday":{"start":"08:00","end":"17:00"},"friday":{"start":"08:00","end":"17:00"}}'::jsonb,
        40.70 + org_no * 0.01, -74.00 - tech_no * 0.01)
      ON CONFLICT (id) DO NOTHING;
    END LOOP;
  END LOOP;

  FOR job_no IN 1..40 LOOP
    org_no := ((job_no - 1) % 3) + 1;
    org_id := md5('crewflow-org-' || org_no)::uuid;
    customer_id := md5('crewflow-customer-' || org_no)::uuid;
    part_id := md5('crewflow-part-' || org_no)::uuid;
    permit_id := md5('crewflow-permit-' || org_no)::uuid;
    job_id := md5('crewflow-job-' || job_no)::uuid;

    INSERT INTO jobs (id, organization_id, customer_id, title, description, status, priority, due_at)
    VALUES (job_id, org_id, customer_id,
      (ARRAY['HVAC replacement', 'Electrical panel upgrade', 'Water heater installation'])[((job_no - 1) % 3) + 1] || ' #' || lpad(job_no::text, 2, '0'),
      'Demo field service job with ordered site work.', 'SCHEDULED', ((job_no - 1) % 5) + 1,
      date_trunc('day', now()) + ((job_no % 14) + 1) * interval '1 day')
    ON CONFLICT (id) DO NOTHING;

    task_ids := ARRAY[]::uuid[];
    FOR task_no IN 1..3 LOOP
      task_id := md5('crewflow-task-' || job_no || '-' || task_no)::uuid;
      task_ids := array_append(task_ids, task_id);
      INSERT INTO tasks (id, organization_id, job_id, title, duration_min, status)
      VALUES (task_id, org_id, job_id, task_titles[((job_no - 1) % 3) + 1][task_no],
        CASE WHEN task_no = 2 THEN 120 ELSE 180 END, 'BLOCKED')
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO task_requirements (id, task_id, skill, headcount, part_id, part_qty, permit_id)
      VALUES (md5('crewflow-req-' || job_no || '-' || task_no)::uuid, task_id,
        all_skills[((org_no + job_no - 2) % 4) + 1], CASE WHEN task_no = 2 THEN 2 ELSE 1 END,
        CASE WHEN task_no = 3 THEN part_id ELSE NULL END,
        CASE WHEN task_no = 3 THEN 1 ELSE NULL END,
        CASE WHEN task_no = 2 THEN permit_id ELSE NULL END)
      ON CONFLICT (id) DO NOTHING;
    END LOOP;
    INSERT INTO task_dependencies (task_id, depends_on_task_id) VALUES
      (task_ids[2], task_ids[1]), (task_ids[3], task_ids[2])
    ON CONFLICT DO NOTHING;
  END LOOP;
END $$;
