import { ApiError, apiRequest } from "../../lib/api";
import type { AskRequest, AskResponse } from "./contract";
import { toReply } from "./mapper";
import type { FailCause, Reply, TurnResult } from "./types";

/** The longest question the server takes (FR-01). */
export const MAX_QUESTION = 1000;
/** The server answers within 120 s (NFR-07); after a little more than that nobody is going to. */
const TIMEOUT_MS = 130_000;

export interface AskOptions {
  conversationId?: string;
  candidateId?: string;
  /** Stop: ends the request. */
  signal: AbortSignal;
}

const CAUSES: Record<number, FailCause> = { 400: "question", 404: "unavailable", 408: "timeout", 429: "busy", 504: "timeout" };

function failure(e: unknown, timedOut: boolean): TurnResult {
  if (timedOut) return { outcome: "failed", cause: "timeout" };
  if (!(e instanceof ApiError)) return { outcome: "failed", cause: e instanceof TypeError ? "network" : "server" };
  if (e.status === 403) return { outcome: "refused", reason: "no_role" };
  const cause = CAUSES[e.status] ?? "server";
  return { outcome: "failed", cause, detail: cause === "question" ? (e.detail ?? undefined) : undefined };
}

/**
 * Asks one question (POST /api/analytics/ask/). Every way it can end is a reply, also a failure, so the page never shows
 * a number that did not come from the server. It rejects only when `signal` stopped it, or when the session ended and
 * the sign-in page is on its way.
 */
export async function askWethaq(question: string, { conversationId, candidateId, signal }: AskOptions): Promise<Reply> {
  const body: AskRequest = { question, conversation_id: conversationId, candidate_id: candidateId };
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  try {
    return toReply(await apiRequest<AskResponse>("/analytics/ask/", "", { method: "POST", body, signal: AbortSignal.any([signal, timeout]) }));
  } catch (e) {
    if (signal.aborted || (e instanceof ApiError && e.status === 401)) throw e;
    // A conversation the server no longer accepts is dropped, so the next try starts a new one.
    const lost = e instanceof ApiError && "conversation_id" in e.fields;
    return { result: failure(e, timeout.aborted), conversationId: lost ? undefined : conversationId };
  }
}
