import { z } from "zod";

export const rescheduleProposalSchema = z.object({
  taskId: z.string().min(1),
  startAt: z.string().datetime({ offset: true }),
}).strict();

export type RescheduleProposal = z.infer<typeof rescheduleProposalSchema>;
