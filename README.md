# CrewFlow

CrewFlow coordinates field service jobs made of ordered tasks. It is built with Next.js App Router, TypeScript, Tailwind CSS, PostgreSQL on Supabase, and Prisma.

## Phase 1 setup

1. Create a Supabase project and copy `.env.example` to `.env` (Next.js reads `.env`; the file is git-ignored).
2. Set `DATABASE_URL` to the pooled Postgres connection string and `DIRECT_URL` to the direct connection string. Keep both private.
3. Install packages with `npm install`.
4. Generate the client with `npm run db:generate`.
5. Apply the Prisma migrations with `npx prisma migrate deploy`.
6. Load demo data with `npm run db:seed`.
7. Start the app with `npm run dev`.

The seed creates three organizations, twelve technicians, forty jobs and eighty task dependency edges. It also creates per-organization customers, parts and permits. The demo accounts are not login accounts. Create Supabase Auth users through a trusted admin/invitation flow and attach their organization UUID and role to the database profile; the profile ID must equal the Auth user's UUID. Authenticated users can read their own organization's user directory, but profile and role writes are restricted to trusted administration. Never accept organization membership or roles directly from untrusted signup metadata.

## Architecture

- `app/` is the Next.js App Router entry point.
- `prisma/schema.prisma` is the typed relational model. Tenant-owned records carry an organization ID; task requirements link skill, headcount, inventory and permit constraints.
- `prisma/migrations/` creates the schema and enables organization-scoped PostgreSQL row-level security. Policies resolve the signed-in Supabase Auth user's organization from the `users` profile using a restricted `SECURITY DEFINER` helper.
- `prisma/seed.sql` contains deterministic, repeatable demo records.
- `/lib/scheduler` is framework-free TypeScript. It validates input with Zod, rejects cyclic dependencies, calculates a dependency critical path and earliest starts, and schedules qualified crews against availability, inventory, permits and existing commitments. Travel estimates use straight-line distance adjusted by a 1.3 road factor and a 35 km/h average urban speed; callers should treat these as planning estimates.
- When Supabase URL and anon key are configured, the dispatcher board and job details load through the signed-in user's session and organization-scoped RLS policies. Without Supabase configured, local development uses the demo workspace. Production fails closed if Supabase settings are missing.
- `/lib/replanning` prepares schedule diffs. Owners and dispatchers can submit approved changes through the authenticated API; a transaction-safe Postgres RPC rechecks permissions, dependencies, skills, permits and technician conflicts before writing tasks, assignments and audit records.
- `/lib/notifications` defines Resend and Twilio HTTP adapters plus a development mock. Persistent live schedule changes use those providers after the database transaction commits. Configure provider settings in `.env.example` to enable production delivery.
- `/lib/reporting` validates and calculates on-time rate, technician utilization and average delay by cause. `/reports` currently shows deterministic demo records.

## Security notes

RLS is enforced for Supabase requests using the authenticated role and `auth.uid()`. Use a trusted server-side provisioning flow to create organizations and attach initial owner profiles; a Supabase service role key must never be exposed in browser code. Prisma admin connections bypass RLS, so application queries using them must always include the authenticated organization ID.

No Supabase project credentials are configured in this workspace, so the authenticated database flow and migrations have not been exercised against a live project. Apply migrations, seed data, create an Auth user and matching `users` profile, then set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env` to enable login. Schedule mutations additionally require the database migration containing `approve_schedule_replan`. Reports still use deterministic demo records.

## Managing tasks

Open a job from the schedule board to add or remove tasks and move them up or down. Reordering makes the job's tasks run in the listed order and can move later tasks to avoid overlapping crew assignments. Tasks that have started or finished cannot be reordered or removed.

The demo stores changes in the current browser's local storage. For a connected Supabase workspace, apply the latest migration with `npx prisma migrate deploy` to enable task management and audit entries.
