-- Supabase Auth supplies auth.uid(); the SECURITY DEFINER helper avoids recursive
-- policies when a user's organization membership is looked up.
CREATE OR REPLACE FUNCTION public.current_organization_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT organization_id FROM public.users WHERE id = auth.uid() $$;

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE technicians ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_dependencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE permits ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY organization_member_access ON organizations
  USING (id = public.current_organization_id()) WITH CHECK (id = public.current_organization_id());
-- Membership and role changes must go through trusted Supabase administration.
-- Authenticated clients can read their organization's user directory only.
CREATE POLICY organization_user_read ON users FOR SELECT
  USING (organization_id = public.current_organization_id());
CREATE POLICY organization_technician_access ON technicians
  USING (organization_id = public.current_organization_id()) WITH CHECK (organization_id = public.current_organization_id());
CREATE POLICY organization_customer_access ON customers
  USING (organization_id = public.current_organization_id()) WITH CHECK (organization_id = public.current_organization_id());
CREATE POLICY organization_job_access ON jobs
  USING (organization_id = public.current_organization_id()) WITH CHECK (organization_id = public.current_organization_id());
CREATE POLICY organization_task_access ON tasks
  USING (organization_id = public.current_organization_id()) WITH CHECK (organization_id = public.current_organization_id());
CREATE POLICY organization_part_access ON parts
  USING (organization_id = public.current_organization_id()) WITH CHECK (organization_id = public.current_organization_id());
CREATE POLICY organization_permit_access ON permits
  USING (organization_id = public.current_organization_id()) WITH CHECK (organization_id = public.current_organization_id());
CREATE POLICY organization_assignment_access ON assignments
  USING (organization_id = public.current_organization_id()) WITH CHECK (organization_id = public.current_organization_id());
CREATE POLICY organization_audit_access ON audit_log
  USING (organization_id = public.current_organization_id()) WITH CHECK (organization_id = public.current_organization_id());

CREATE POLICY task_dependency_access ON task_dependencies
  USING (
    EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id)
    AND EXISTS (SELECT 1 FROM tasks WHERE tasks.id = depends_on_task_id)
  )
  WITH CHECK (
    EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id)
    AND EXISTS (SELECT 1 FROM tasks WHERE tasks.id = depends_on_task_id)
  );
CREATE POLICY task_requirement_access ON task_requirements
  USING (EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id))
  WITH CHECK (
    EXISTS (SELECT 1 FROM tasks WHERE tasks.id = task_id)
    AND (part_id IS NULL OR EXISTS (SELECT 1 FROM parts WHERE parts.id = part_id))
    AND (permit_id IS NULL OR EXISTS (SELECT 1 FROM permits WHERE permits.id = permit_id))
  );
