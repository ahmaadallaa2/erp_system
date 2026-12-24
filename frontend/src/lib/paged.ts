import { useEffect, useState } from "react";
import { ApiError, apiRequest } from "./api";

/** Rows per page, in the request and in the pager. */
export const PAGE_SIZE = 25;

/** One page of a list endpoint that was asked for a `page`. */
export interface ApiPage<T> {
  count: number;
  results: T[];
}

/** "?a=1&b=2" from the values that are set. */
export function queryString(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== "") q.set(key, String(value));
  const s = q.toString();
  return s && "?" + s;
}

/**
 * One page of a list. A page past the end answers 404 (the last row of the last page may just have left the list),
 * so the page before it is read instead.
 */
export async function apiPage<T>(path: string, access: string, params: Record<string, string | number | undefined>, page: number): Promise<ApiPage<T>> {
  try {
    return await apiRequest<ApiPage<T>>(path + queryString({ ...params, page, page_size: PAGE_SIZE }), access);
  } catch (e) {
    if (page > 1 && e instanceof ApiError && e.status === 404) return apiPage(path, access, params, page - 1);
    throw e;
  }
}

/** `value` once it has stopped changing for a moment, so typing does not send one request per letter. Clearing is immediate. */
export function useSettled(value: string, ms = 300): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return value === "" ? "" : settled;
}
