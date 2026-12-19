import Link from "next/link";
import { redirect } from "next/navigation";
import { demoJobs, demoTasks, demoTechnicians } from "@/lib/demo-schedule";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAuthenticatedProfile } from "@/lib/supabase/auth";
import { loadLiveDispatcherData } from "@/lib/supabase/schedule";
import JobTaskManager from "@/app/job-task-manager";

export default async function JobDetailPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  let jobs = demoJobs;
  let tasks = demoTasks;
  let technicians = demoTechnicians;
  const liveMode = isSupabaseConfigured();
  let canDispatch = true;
  if (liveMode) {
    const profile = await getAuthenticatedProfile();
    if (!profile) redirect("/login");
    canDispatch = profile.role === "OWNER" || profile.role === "DISPATCHER";
    const data = await loadLiveDispatcherData(profile);
    jobs = data.jobs;
    tasks = data.tasks;
    technicians = data.technicians;
  } else if (process.env.NODE_ENV === "production") {
    throw new Error("Supabase environment settings are required to run CrewFlow in production.");
  }
  const job = jobs.find((entry) => entry.id === jobId);
  if (!job) return <main className="mx-auto max-w-4xl px-6 py-20"><h1 className="text-2xl font-semibold">Job not found</h1><Link className="mt-4 inline-block text-blue-700" href="/">Back to schedule</Link></main>;

  return <main className="min-h-screen bg-[#f5f6f8] text-slate-900">
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link href="/" className="flex items-center gap-3 font-semibold"><span className="grid size-9 place-items-center rounded-xl bg-blue-700 text-white">C</span>CrewFlow</Link>
        <Link href="/" className="text-sm font-medium text-slate-600 hover:text-blue-700">← Schedule board</Link>
      </div>
    </header>
    <div className="mx-auto max-w-6xl px-6 py-9">
      <p className="text-sm font-medium text-blue-700">Job detail · {job.priority} priority</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">{job.title}</h1>
      <p className="mt-2 text-sm text-slate-500">{job.customer} · {job.address}</p>
      <JobTaskManager key={job.id} jobId={job.id} initialTasks={tasks} technicians={technicians} liveMode={liveMode} canDispatch={canDispatch} />
      <div className="mt-5 flex justify-end"><Link href="/" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700">Return to schedule</Link></div>
    </div>
  </main>;
}
