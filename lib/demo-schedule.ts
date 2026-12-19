export type DemoJob = {
  id: string;
  title: string;
  customer: string;
  address: string;
  email: string | undefined;
  phone: string | undefined;
  latitude?: number;
  longitude?: number;
  priority: "Urgent" | "High" | "Normal";
  color: "blue" | "violet" | "amber";
};

export type DemoTechnician = { id: string; name: string; initials: string; role: string; color: string; email?: string; phone?: string };

export type DemoTask = {
  id: string;
  jobId: string;
  title: string;
  startAt: string;
  endAt: string;
  technicianIds: string[];
  dependsOn: string[];
  status: "Ready" | "Scheduled" | "In progress" | "Permit hold" | "Blocked" | "Completed" | "Late";
};

export const demoJobs: DemoJob[] = [
  { id: "job-hvac", title: "Furnace replacement", customer: "Miller Properties", email: "miller@example.com", phone: "+12125550110", address: "101 Main Street", latitude: 40.7128, longitude: -74.006, priority: "Urgent", color: "blue" },
  { id: "job-panel", title: "Service panel upgrade", customer: "Cedar Grove School", email: "facilities@example.com", phone: "+12125550111", address: "240 West 18th Street", latitude: 40.721, longitude: -74.012, priority: "High", color: "violet" },
  { id: "job-heater", title: "Water heater install", customer: "Riverside Market", email: "service@example.com", phone: "+12125550112", address: "85 Hudson Avenue", latitude: 40.704, longitude: -73.997, priority: "Normal", color: "amber" },
];

export const demoTechnicians: DemoTechnician[] = [
  { id: "tech-avery", name: "Avery Chen", initials: "AC", role: "HVAC · Refrigeration", color: "#2563eb", email: "avery@example.com", phone: "+12125550210" },
  { id: "tech-jordan", name: "Jordan Rivera", initials: "JR", role: "Electrical · Controls", color: "#7c3aed", email: "jordan@example.com", phone: "+12125550211" },
  { id: "tech-morgan", name: "Morgan Patel", initials: "MP", role: "Plumbing · Gas", color: "#0891b2", email: "morgan@example.com", phone: "+12125550212" },
  { id: "tech-casey", name: "Casey Brooks", initials: "CB", role: "HVAC · Electrical", color: "#ea580c", email: "casey@example.com", phone: "+12125550213" },
];

const monday = "2026-12-07";
const tuesday = "2026-12-08";
const at = (date: string, time: string): string => `${date}T${time}:00-05:00`;

export const demoTasks: DemoTask[] = [
  { id: "hvac-inspect", jobId: "job-hvac", title: "Inspect existing furnace", startAt: at(monday, "08:00"), endAt: at(monday, "09:00"), technicianIds: ["tech-avery"], dependsOn: [], status: "Scheduled" },
  { id: "hvac-stage", jobId: "job-hvac", title: "Stage replacement unit", startAt: at(monday, "09:30"), endAt: at(monday, "10:30"), technicianIds: ["tech-casey"], dependsOn: ["hvac-inspect"], status: "Scheduled" },
  { id: "hvac-install", jobId: "job-hvac", title: "Install and commission", startAt: at(monday, "11:00"), endAt: at(monday, "14:00"), technicianIds: ["tech-avery", "tech-casey"], dependsOn: ["hvac-stage"], status: "Ready" },
  { id: "panel-trace", jobId: "job-panel", title: "Trace existing circuits", startAt: at(monday, "08:30"), endAt: at(monday, "10:00"), technicianIds: ["tech-jordan"], dependsOn: [], status: "Scheduled" },
  { id: "panel-permit", jobId: "job-panel", title: "Permit approval", startAt: at(monday, "10:30"), endAt: at(monday, "11:00"), technicianIds: ["tech-jordan"], dependsOn: ["panel-trace"], status: "Permit hold" },
  { id: "panel-upgrade", jobId: "job-panel", title: "Replace service panel", startAt: at(monday, "12:00"), endAt: at(monday, "15:00"), technicianIds: ["tech-jordan", "tech-casey"], dependsOn: ["panel-permit"], status: "Ready" },
  { id: "heater-isolate", jobId: "job-heater", title: "Isolate water and gas", startAt: at(monday, "13:00"), endAt: at(monday, "14:00"), technicianIds: ["tech-morgan"], dependsOn: [], status: "Scheduled" },
  { id: "heater-install", jobId: "job-heater", title: "Install new water heater", startAt: at(monday, "14:30"), endAt: at(monday, "16:30"), technicianIds: ["tech-morgan"], dependsOn: ["heater-isolate"], status: "Ready" },
  { id: "heater-inspect", jobId: "job-heater", title: "Final safety check", startAt: at(tuesday, "10:00"), endAt: at(tuesday, "11:00"), technicianIds: ["tech-jordan"], dependsOn: ["heater-install"], status: "Scheduled" },
];

export const weekDays = [
  { date: monday, label: "Mon", day: "07" },
  { date: tuesday, label: "Tue", day: "08" },
  { date: "2026-12-09", label: "Wed", day: "09" },
  { date: "2026-12-10", label: "Thu", day: "10" },
  { date: "2026-12-11", label: "Fri", day: "11" },
];
