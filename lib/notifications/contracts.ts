import { z } from "zod";

export const emailMessageSchema = z.object({ to: z.email(), subject: z.string().min(1), text: z.string().min(1) }).strict();
export const smsMessageSchema = z.object({ to: z.string().trim().min(7).max(24), body: z.string().min(1).max(1600) }).strict();
export const scheduleNotificationBatchSchema = z.object({
  updates: z.array(z.object({
    taskTitle: z.string().min(1),
    oldStartAt: z.string().datetime({ offset: true }).nullable(),
    newStartAt: z.string().datetime({ offset: true }).nullable(),
    technicians: z.array(z.object({ name: z.string().min(1), email: z.email().optional(), phone: z.string().min(7).max(24).optional() }).strict()),
    customer: z.object({ name: z.string().min(1), email: z.email().optional(), phone: z.string().min(7).max(24).optional() }).strict().optional(),
  }).strict()),
}).strict();
export const notificationSendResultSchema = z.object({ emailsSent: z.number().int().nonnegative(), smsSent: z.number().int().nonnegative(), mock: z.boolean() }).strict();

export type EmailMessage = z.infer<typeof emailMessageSchema>;
export type SmsMessage = z.infer<typeof smsMessageSchema>;
export type ScheduleNotificationBatch = z.infer<typeof scheduleNotificationBatchSchema>;
