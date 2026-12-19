import { redirect } from "next/navigation";
import { demoJobs, demoTasks, demoTechnicians } from "@/lib/demo-schedule";
import { demoSchedulerInput } from "@/lib/demo-replanning";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getAuthenticatedProfile } from "@/lib/supabase/auth";
import { loadLiveDispatcherData } from "@/lib/supabase/schedule";
import DispatcherBoard from "./dispatcher-board";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (!isSupabaseConfigured()) {
    if (process.env.NODE_ENV === "production") throw new Error("Supabase environment settings are required to run CrewFlow in production.");
    return <DispatcherBoard initialJobs={demoJobs} initialTasks={demoTasks} initialTechnicians={demoTechnicians} workspaceName="Northstar Mechanical" profileName="Avery Chen" schedulerInput={demoSchedulerInput} liveMode={false} canDispatch />;
  }
  const profile = await getAuthenticatedProfile();
  if (!profile) redirect("/login");
  const data = await loadLiveDispatcherData(profile);
  return <DispatcherBoard initialJobs={data.jobs} initialTasks={data.tasks} initialTechnicians={data.technicians} workspaceName={data.workspaceName} profileName={data.profileName} schedulerInput={data.schedulerInput} liveMode canDispatch={profile.role === "OWNER" || profile.role === "DISPATCHER"} />;
}
