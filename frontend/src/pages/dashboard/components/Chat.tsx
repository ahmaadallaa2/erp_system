import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "../../../lib/i18n";
import { ASK_CHIPS } from "./AskCard";
import { CLOSE_PATH, Glyph, SEND_PATH, SPARKLE_FILLED, SPARKLE_OUTLINE } from "../../../components/Icon";

const CHAT_CHIPS = [...ASK_CHIPS, "ask.q5"];

/** Keeps numbers and codes (5W-30, -26,000.00) as left-to-right runs inside Arabic text. */
const TOKEN = /-?[A-Za-z0-9](?:[A-Za-z0-9.,+%-]*[A-Za-z0-9%])?/g;

function Rich({ text }: { text: string }) {
  const parts: { text: string; num: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const at = match.index ?? 0;
    if (at > last) parts.push({ text: text.slice(last, at), num: false });
    parts.push({ text: match[0], num: true });
    last = at + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), num: false });
  return (
    <>
      {parts.map((p, i) => (p.num ? <span key={i} className="num">{p.text}</span> : <Fragment key={i}>{p.text}</Fragment>))}
    </>
  );
}

interface Message {
  role: "user" | "bot";
  text?: string; // the greeting has no text: it is translated at render time
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** A new object each time something outside the chat (the Ask card) hands it a question. */
  request: { text: string } | null;
  answer: (question: string) => string;
}

export function Chat({ open, onOpenChange, request, answer }: Props) {
  const { t } = useI18n();
  const [msgs, setMsgs] = useState<Message[]>([{ role: "bot" }]);
  const [typing, setTyping] = useState(false);
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  // The timer fires later, so it must read the answer function of that moment, not of the click.
  const answerRef = useRef(answer);
  answerRef.current = answer;
  const typingRef = useRef(false);
  typingRef.current = typing;

  const send = (text: string) => {
    const q = text.trim();
    if (!q || typingRef.current) return;
    setMsgs((m) => [...m, { role: "user", text: q }]);
    setInput("");
    setTyping(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setMsgs((m) => [...m, { role: "bot", text: answerRef.current(q) }]);
      setTyping(false);
    }, 650);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // A question handed over by the Ask card.
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (request) sendRef.current(request.text);
  }, [request]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    const box = boxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [msgs, typing, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onOpenChange(false);
        fabRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(input);
  };

  return (
    <>
      <div className="chat" id="chat" role="dialog" aria-label={t("chat.title")} hidden={!open}>
        <div className="chat__head">
          <span className="icon-chip" aria-hidden="true">
            <Glyph markup={SPARKLE_FILLED} />
          </span>
          <div className="chat__titles">
            <div className="chat__title">{t("chat.title")}</div>
            <div className="chat__sub">{t("chat.subtitle")}</div>
          </div>
          <button
            className="chat__close"
            type="button"
            aria-label={t("chat.close")}
            onClick={() => {
              onOpenChange(false);
              fabRef.current?.focus();
            }}
          >
            <Glyph markup={CLOSE_PATH} size={18} />
          </button>
        </div>
        <div className="chat__msgs" ref={boxRef} aria-live="polite">
          {msgs.map((msg, i) => (
            <div key={i} className={"msg msg--" + msg.role}>
              <Rich text={msg.text ?? t("ans.hello")} />
            </div>
          ))}
          {typing && (
            <div className="msg msg--bot msg--typing" aria-hidden="true">
              <span /><span /><span />
            </div>
          )}
        </div>
        {/* The dots are decorative; this tells screen readers that a reply is on its way. */}
        <p className="sr-only" role="status">{typing ? t("chat.typing") : ""}</p>
        <div className="chat__foot">
          <div className="chips chips--scroll">
            {CHAT_CHIPS.map((k) => (
              <button key={k} className="chip" type="button" onClick={() => send(t(k))}>
                {t(k)}
              </button>
            ))}
          </div>
          <form className="chat__form" onSubmit={submit}>
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t("chat.placeholder")}
              aria-label={t("ask.inputAria")}
              autoComplete="off"
            />
            <button className="ask__button" type="submit" aria-label={t("ask.send")} disabled={typing || !input.trim()}>
              <Glyph markup={SEND_PATH} size={18} />
            </button>
          </form>
        </div>
      </div>
      <button
        ref={fabRef}
        className="chat-fab"
        type="button"
        aria-expanded={open}
        aria-controls="chat"
        aria-label={t(open ? "chat.close" : "chat.open")}
        onClick={() => onOpenChange(!open)}
      >
        {open ? <Glyph markup={CLOSE_PATH} size={20} /> : <Glyph markup={SPARKLE_OUTLINE} size={22} />}
      </button>
    </>
  );
}
