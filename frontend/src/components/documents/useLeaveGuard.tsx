import { useEffect, useRef } from "react";
import { useBlocker } from "react-router";
import { LeaveDialog } from "../ui/RecordDialog";

/**
 * Asks before a page with unsaved changes is left, by a link, by Back or by closing the tab. Call `allow` right
 * before going on after a save, and render `dialog`.
 */
export function useLeaveGuard(dirty: boolean) {
  const allowed = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !allowed.current && currentLocation.pathname !== nextLocation.pathname);

  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => {
      if (!allowed.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);

  return {
    allow: () => {
      allowed.current = true;
    },
    dialog: blocker.state === "blocked" ? <LeaveDialog onStay={() => blocker.state === "blocked" && blocker.reset()} onLeave={() => blocker.proceed()} /> : null,
  };
}
