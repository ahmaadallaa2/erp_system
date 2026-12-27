import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";
import { getSession } from "./session";

export interface Notice {
  id: number;
  kind: string;
  actor_name: string | null;
  record_id: string;
  number: string;
  detail: string;
  created_at: string;
  is_read: boolean;
}

const PATH = "/notifications/";
const EVERY = 60_000;

/*
 * The number on the bell. It is kept outside the pages, because each page draws its own top bar: it is asked for once a
 * minute while the tab is on the screen, and not again on every page.
 */
let unread = 0;
let owner = "";
let askedAt = 0;
let timer = 0;
const listeners = new Set<() => void>();

function set(count: number) {
  if (count === unread) return;
  unread = count;
  listeners.forEach((l) => l());
}

async function ask() {
  const user = getSession()?.user?.id ?? "";
  if (user !== owner) [owner, askedAt] = [user, 0]; // another person signed in
  if (!user || document.hidden || Date.now() - askedAt < EVERY - 1000) return;
  askedAt = Date.now();
  // A bell that cannot ask stays as it was: it is never worth an error message.
  await api.get<{ unread: number }>(PATH + "?count=true").then((r) => user === owner && set(r.unread), () => {});
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    timer = window.setInterval(() => void ask(), EVERY);
    document.addEventListener("visibilitychange", ask);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", ask);
  };
}

/** How many messages the signed-in user has not read. */
export function useUnread(): number {
  useEffect(() => void ask(), []);
  return useSyncExternalStore(subscribe, () => unread);
}

/** The newest messages. Reading them is what empties the bell; the ones that were new keep their mark in this answer. */
export async function readNotices(): Promise<Notice[]> {
  const { rows, unread: count } = await api.get<{ rows: Notice[]; unread: number }>(PATH);
  if (count > 0 && rows.length > 0) await api.post(PATH + "read/", { up_to: rows[0].id });
  askedAt = Date.now();
  set(0);
  return rows;
}
