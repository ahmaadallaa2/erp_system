import { useEffect, useRef } from "react";
import { logoRead } from "../../lib/context";

/** The fonts and the logo come first: a sheet that was printed without them cannot be taken back. */
async function ready(): Promise<void> {
  await Promise.all([document.fonts.ready, logoRead()]);
  await new Promise((next) => setTimeout(next, 50)); // the logo is on the sheet once React has drawn it
  await Promise.all([...document.querySelectorAll<HTMLImageElement>(".print-sheet img")].map((img) => img.decode().catch(() => {})));
}

/** Opens the browser's print dialog as soon as the sheet is on the page, and says when it is over. */
export function usePrint(fileName: string, onDone: () => void): void {
  const asked = useRef(false); // once, also when React runs the effect twice in development
  useEffect(() => {
    const title = document.title;
    document.title = fileName; // the suggested file name when it is saved as PDF
    window.addEventListener("afterprint", onDone);
    if (!asked.current) {
      asked.current = true;
      void ready().then(() => window.print());
    }
    return () => {
      document.title = title;
      window.removeEventListener("afterprint", onDone);
    };
  }, [fileName, onDone]);
}
