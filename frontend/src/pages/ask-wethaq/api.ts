import type { TurnResult } from "./types";

export interface AskOptions {
  signal?: AbortSignal;
  /** The candidate chosen after a clarification (frame C). */
  candidateId?: string;
}

/* Client for the analytics agent (POST /api/analytics/ask/, architecture.md §8). The backend app
   (backend/apps/analytics_agent) does not exist in the repo yet, so this is not wired: it always fails,
   and the page shows the failed state. Nothing here returns made-up numbers. */
export async function askWethaq(_question: string, _accessToken: string, _options: AskOptions = {}): Promise<TurnResult> {
  throw new Error("Ask Wethaq API is not implemented yet");
}
