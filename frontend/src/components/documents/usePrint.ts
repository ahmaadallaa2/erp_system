import { useEffect, useRef } from "react";

/** Opens the browser's print dialog as soon as the sheet is on the page, and says when it is over. */
export function usePrint(fileName: string, onDone: () => void): void {
  const asked = useRef(false); // once, also when React runs the effect twice in development
  useEffect(() => {
    const title = document.title;
    document.title = fileName; // the suggested file name when it is saved as PDF
    window.addEventListener("afterprint", onDone);
    if (!asked.current) {
      asked.current = true;
      void document.fonts.ready.then(() => window.print());
    }
    return () => {
      document.title = title;
      window.removeEventListener("afterprint", onDone);
    };
  }, [fileName, onDone]);
}
