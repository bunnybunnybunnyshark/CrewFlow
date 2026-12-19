import { describe, expect, it } from "vitest";
import { createNotificationTransport, MockNotificationTransport, ResendTwilioTransport, sendScheduleChangeNotifications } from "./index";

describe("schedule notifications", () => {
  it("mocks all technician and customer channels in development", async () => {
    const transport = createNotificationTransport({ NODE_ENV: "development" });
    expect(transport).toBeInstanceOf(MockNotificationTransport);
    const result = await sendScheduleChangeNotifications(transport, {
      updates: [{
        taskTitle: "Panel replacement",
        oldStartAt: "2030-02-04T08:00:00.000Z",
        newStartAt: "2030-02-04T10:00:00.000Z",
        technicians: [{ name: "Avery", email: "avery@example.com", phone: "+12125550123" }],
        customer: { name: "Miller Properties", email: "miller@example.com", phone: "+12125550124" },
      }],
    });
    expect(result).toEqual({ emailsSent: 2, smsSent: 2, mock: true });
    expect((transport as MockNotificationTransport).receipts).toHaveLength(4);
  });

  it("uses Resend and Twilio HTTP interfaces without provider SDK dependencies", async () => {
    const requests: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetcher: typeof fetch = async (input, init) => {
      requests.push({ url: String(input), init });
      return new Response(null, { status: 200 });
    };
    const transport = new ResendTwilioTransport({
      resendApiKey: "test-resend-token", resendFromEmail: "CrewFlow <crew@example.com>",
      twilioAccountSid: "AC123", twilioAuthToken: "test-twilio-token", twilioFromNumber: "+12125550100",
    }, fetcher);
    await transport.sendEmail({ to: "tech@example.com", subject: "Schedule update", text: "New time is 10 am." });
    await transport.sendSms({ to: "+12125550123", body: "Schedule update: 10 am." });
    expect(requests.map((request) => request.url)).toEqual([
      "https://api.resend.com/emails",
      "https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json",
    ]);
    expect(requests[0]?.init?.headers).toMatchObject({ Authorization: "Bearer test-resend-token" });
    expect(requests[1]?.init?.headers).toMatchObject({ "Content-Type": "application/x-www-form-urlencoded" });
  });

  it("requires provider configuration in production", () => {
    expect(() => createNotificationTransport({ NODE_ENV: "production" })).toThrow(/environment settings/);
  });
});
