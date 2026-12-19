export type SchedulerErrorCode = "INVALID_INPUT" | "INVALID_DEPENDENCY" | "CYCLIC_DEPENDENCY";

export class SchedulerError extends Error {
  constructor(
    public readonly code: SchedulerErrorCode,
    message: string,
    public readonly details: string[] = [],
  ) {
    super(message);
    this.name = "SchedulerError";
  }
}
