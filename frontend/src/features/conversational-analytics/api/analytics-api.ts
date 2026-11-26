import { api } from "../../../lib/api/axios";
import type { AnalyticsAskResponse, AnalyticsTool } from "../types/analytics";

export async function listAnalyticsTools(includeStretch = true) {
  const response = await api.get<AnalyticsTool[]>("/analytics/tools/", {
    params: { include_stretch: includeStretch },
  });
  return response.data;
}

export async function askAnalytics(question: string) {
  const response = await api.post<AnalyticsAskResponse>(
    "/analytics/ask/",
    { question },
    {
      headers: {
        "Content-Type": "application/json",
      },
    }
  );
  return response.data;
}
