import { api, ApiError } from "../../lib/api";
import type { Decide, Decision, LineQuantity, NewDecision, Outcome } from "./contract";

export const DECISIONS_PATH = "/purchases/decisions/";

/** The service is not on this server: a 404 without the JSON message that a missing record has. */
export const isUnavailable = (e: unknown): boolean => e instanceof ApiError && e.status === 404 && e.detail === null;

/** The decision changed since it was read: someone decided it, or the proposal was made again. */
export const isChanged = (e: unknown): boolean => e instanceof ApiError && e.status === 409;

export const decisions = {
  /** Rejects when the service is not there, before anyone fills in a form. */
  probe: () => api.get<unknown>(DECISIONS_PATH + "?page=1&page_size=1"),
  create: (body: NewDecision) => api.post<Decision>(DECISIONS_PATH, body),
  get: (id: string) => api.get<Decision>(`${DECISIONS_PATH}${id}/`),
  ownPlan: (id: string, lines: LineQuantity[]) => api.post<Decision>(`${DECISIONS_PATH}${id}/own-plan/`, { lines }),
  recalculate: (id: string, revision: number, forecasts: { line: string; value: string }[]) => api.post<Decision>(`${DECISIONS_PATH}${id}/recalculate/`, { revision, forecasts }),
  decide: (id: string, body: Decide) => api.post<Decision>(`${DECISIONS_PATH}${id}/decide/`, body),
  outcome: (id: string) => api.get<Outcome>(`${DECISIONS_PATH}${id}/outcome/`),
};
