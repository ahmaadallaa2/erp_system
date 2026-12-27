import { useState, type FormEvent } from "react";
import { Glyph, SEND_PATH, SPARKLE_FILLED } from "../../../components/Icon";
import { useI18n } from "../../../lib/i18n";
import { MAX_QUESTION } from "../../ask-wethaq/api";

const EXAMPLES = ["ask.q1", "ask.q2", "ask.q3", "ask.q4"];

/** One line under the figures: a question about them goes to the Ask Wethaq page. */
export function AskBar({ onAsk }: { onAsk: (question: string) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) onAsk(text);
  };
  return (
    <section className="ask-bar" aria-label={t("ask.title")}>
      <form className="ask-bar__form" onSubmit={submit}>
        <span className="ask-bar__mark" aria-hidden="true"><Glyph markup={SPARKLE_FILLED} size={22} /></span>
        <input type="text" value={text} maxLength={MAX_QUESTION} onChange={(e) => setText(e.target.value)} placeholder={t("ask.placeholder")} aria-label={t("ask.inputAria")} autoComplete="off" />
        <button className="ask-bar__send" type="submit" aria-label={t("ask.send")} disabled={!text.trim()}><Glyph markup={SEND_PATH} size={18} /></button>
      </form>
      <div className="ask-bar__examples">
        {EXAMPLES.map((k) => <button key={k} className="chip" type="button" onClick={() => onAsk(t(k))}>{t(k)}</button>)}
      </div>
    </section>
  );
}
