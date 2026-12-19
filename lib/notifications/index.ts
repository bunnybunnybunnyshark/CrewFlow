import { emailMessageSchema, scheduleNotificationBatchSchema, smsMessageSchema } from "./contracts";
import type { EmailMessage, SmsMessage } from "./contracts";
export type DeliveryReceipt = { channel: "email" | "sms"; recipient: string; mock: boolean };

export interface NotificationTransport {
  readonly mock: boolean;
  sendEmail(message: EmailMessage): Promise<void>;
  sendSms(message: SmsMessage): Promise<void>;
}

export class MockNotificationTransport implements NotificationTransport {
  readonly mock = true;
  readonly receipts: DeliveryReceipt[] = [];

  async sendEmail(rawMessage: EmailMessage): Promise<void> {
    const message = emailMessageSchema.parse(rawMessage);
    this.receipts.push({ channel: "email", recipient: message.to, mock: true });
  }

  async sendSms(rawMessage: SmsMessage): Promise<void> {
    const message = smsMessageSchema.parse(rawMessage);
    this.receipts.push({ channel: "sms", recipient: message.to, mock: true });
  }
}

export class ResendTwilioTransport implements NotificationTransport {
  readonly mock = false;
  constructor(
    private readonly config: { resendApiKey: string; resendFromEmail: string; twilioAccountSid: string; twilioAuthToken: string; twilioFromNumber: string },
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async sendEmail(rawMessage: EmailMessage): Promise<void> {
    const message = emailMessageSchema.parse(rawMessage);
    const response = await this.fetcher("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.config.resendApiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: this.config.resendFromEmail, to: [message.to], subject: message.subject, text: message.text }),
    });
    if (!response.ok) throw new Error(`Resend rejected the email (${response.status}).`);
  }

  async sendSms(rawMessage: SmsMessage): Promise<void> {
    const message = smsMessageSchema.parse(rawMessage);
    const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${this.config.twilioAccountSid}/Messages.json`;
    const authorization = Buffer.from(`${this.config.twilioAccountSid}:${this.config.twilioAuthToken}`).toString("base64");
    const response = await this.fetcher(endpoint, {
      method: "POST",
      headers: { Authorization: `Basic ${authorization}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: message.to, From: this.config.twilioFromNumber, Body: message.body }).toString(),
    });
    if (!response.ok) throw new Error(`Twilio rejected the message (${response.status}).`);
  }
}

export function createNotificationTransport(environment: NodeJS.ProcessEnv = process.env): NotificationTransport {
  if (environment.NODE_ENV !== "production") return new MockNotificationTransport();
  const resendApiKey = environment.RESEND_API_KEY;
  const resendFromEmail = environment.RESEND_FROM_EMAIL;
  const twilioAccountSid = environment.TWILIO_ACCOUNT_SID;
  const twilioAuthToken = environment.TWILIO_AUTH_TOKEN;
  const twilioFromNumber = environment.TWILIO_FROM_NUMBER;
  if (!resendApiKey || !resendFromEmail || !twilioAccountSid || !twilioAuthToken || !twilioFromNumber) {
    throw new Error("Resend and Twilio environment settings are required in production.");
  }
  return new ResendTwilioTransport({ resendApiKey, resendFromEmail, twilioAccountSid, twilioAuthToken, twilioFromNumber });
}

export async function sendScheduleChangeNotifications(
  transport: NotificationTransport,
  rawBatch: unknown,
): Promise<{ emailsSent: number; smsSent: number; mock: boolean }> {
  const batch = scheduleNotificationBatchSchema.parse(rawBatch);
  let emailsSent = 0;
  let smsSent = 0;
  for (const update of batch.updates) {
    const start = update.newStartAt ? `New time: ${formatDateTime(update.newStartAt)}.` : "This task is currently blocked while the team resolves a schedule issue.";
    const previous = update.oldStartAt ? ` Previous time: ${formatDateTime(update.oldStartAt)}.` : "";
    const recipients = [
      ...update.technicians.map((technician) => ({ ...technician, subjectPrefix: "Crew update", kind: "Technician" })),
      ...(update.customer ? [{ ...update.customer, subjectPrefix: "Service update", kind: "Customer" }] : []),
    ];
    for (const recipient of recipients) {
      if (recipient.email) {
        await transport.sendEmail({ to: recipient.email, subject: `CrewFlow ${recipient.subjectPrefix}: ${update.taskTitle}`, text: `Hi ${recipient.name}, ${update.taskTitle} has a schedule update. ${start}${previous}` });
        emailsSent += 1;
      }
      if (recipient.phone) {
        await transport.sendSms({ to: recipient.phone, body: `${recipient.kind} update: ${update.taskTitle}. ${start}${previous}` });
        smsSent += 1;
      }
    }
  }
  return { emailsSent, smsSent, mock: transport.mock };
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(value));
}
