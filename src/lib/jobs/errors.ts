import type { JobStatus } from "./engine";

/** Kastes når et job skal parkeres (ikke en fejl): BLOCKED, WAITING_FOR_FREE_GENERATION, WAITING_FOR_APPROVAL. */
export class ParkError extends Error {
  constructor(
    public status: Extract<JobStatus, "BLOCKED" | "WAITING_FOR_FREE_GENERATION" | "WAITING_FOR_APPROVAL">,
    message: string,
  ) {
    super(message);
  }
}
