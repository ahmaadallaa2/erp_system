import { useState } from "react";
import type { AnswerView } from "../types";
import { AnswerCard } from "./AnswerCard";
import { AnswerMeta } from "./AnswerMeta";
import { SourcesPanel } from "./SourcesPanel";

/** An answer with its tools: the card, the row under it, and the sources on request. */
export function Answer({ answer, question, rtl }: { answer: AnswerView; question: string; rtl: boolean }) {
  const [sourcesOpen, setSourcesOpen] = useState(false);
  return (
    <>
      <AnswerCard answer={answer} question={question} rtl={rtl} />
      <AnswerMeta answer={answer} sourcesOpen={sourcesOpen} onToggleSources={() => setSourcesOpen((o) => !o)} />
      {sourcesOpen && <SourcesPanel answer={answer} />}
    </>
  );
}
