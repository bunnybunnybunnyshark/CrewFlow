import { NextResponse } from "next/server";
import { createNotificationTransport, sendScheduleChangeNotifications } from "@/lib/notifications";

export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Live notification delivery requires an authenticated application session." }, { status: 401 });
  }
  try {
    const body: unknown = await request.json();
    const result = await sendScheduleChangeNotifications(createNotificationTransport(), body);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid notification request.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
