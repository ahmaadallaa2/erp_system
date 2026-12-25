import { useState, type FormEvent } from "react";
import { useI18n } from "../../../lib/i18n";
import { MAX_QUESTION } from "../../ask-wethaq/api";
import { Glyph, SEND_PATH, SPARKLE_FILLED } from "../../../components/Icon";

export const ASK_CHIPS = ["ask.q1", "ask.q2", "ask.q3", "ask.q4"];

/** The inline "Ask Wethaq" card hands its question to the side chat. */
export function AskCard({ onAsk }: { onAsk: (question: string) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    onAsk(text);
    setText("");
  };

  return (
    <section className="card ask" id="ask">
      <div className="ask__head">
        <span className="icon-chip" aria-hidden="true">
          <Glyph markup={SPARKLE_FILLED} />
        </span>
        <div>
          <h2 className="section-title">{t("ask.title")}</h2>
          <p className="section-subtitle">{t("ask.subtitle")}</p>
        </div>
      </div>
      <div className="ask__body">
        <form className="ask__form" onSubmit={submit}>
          <input
            type="text"
            value={text}
            maxLength={MAX_QUESTION}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("ask.placeholder")}
            aria-label={t("ask.inputAria")}
            autoComplete="off"
          />
          <button className="ask__button" type="submit" aria-label={t("ask.send")}>
            <Glyph markup={SEND_PATH} size={18} />
          </button>
        </form>
        <div className="chips">
          {ASK_CHIPS.map((k) => (
            <button key={k} className="chip" type="button" onClick={() => onAsk(t(k))}>
              {t(k)}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
