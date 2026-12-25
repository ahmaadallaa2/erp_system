import { useLayoutEffect, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import { useI18n } from "../../../lib/i18n";
import { MAX_QUESTION } from "../api";
import iconArrowLeft from "../assets/icon-arrowleft.svg";
import iconArrowLeftSm from "../assets/icon-arrowleft-sm.svg";
import iconLock from "../assets/icon-lock.svg";
import iconLockSm from "../assets/icon-lock-sm.svg";
import sendButton from "../assets/send-button.svg";
import sendButtonSm from "../assets/send-button-sm.svg";
import stopButton from "../assets/stop-button.svg";
import sendButtonHover from "../assets/send-button-hover.svg";
import sendButtonPressed from "../assets/send-button-pressed.svg";
import sendFocusRing from "../assets/send-focus-ring.svg";

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  /** "large" on the empty state (frame A), "compact" above an answer (frame B). */
  variant?: "large" | "compact";
  /** While an answer is being prepared, the send button becomes a stop button (frame D). */
  busy?: boolean;
  onStop?: () => void;
  /** The box still holds the question of the answer on screen: select it on focus, so typing starts a new one. */
  selectOnFocus?: boolean;
}

/** The read-only note under the compact box. The page places it after the pinned area, so it scrolls away. */
export function ReadOnlyNote() {
  const { t } = useI18n();
  return (
    <p className="ask-box__note ask-box__note--outside">
      <img src={iconLockSm} width={14} height={14} alt="" />
      <span>{t("askpage.readonly")}</span>
    </p>
  );
}

/** The question box. Enter sends, Shift+Enter adds a line. It only reads: nothing here writes data. */
export function QuestionBox({ value, onChange, onSubmit, inputRef, variant = "large", busy = false, onStop, selectOnFocus = false }: Props) {
  const { t } = useI18n();
  const compact = variant === "compact";
  const maxHeight = 72; // grows up to 3 lines, then scrolls (frame N)

  // Grow with the text up to a limit, then scroll.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.blockSize = "auto";
    el.style.blockSize = Math.min(el.scrollHeight, maxHeight) + "px";
  }, [value, inputRef, maxHeight]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSubmit();
    }
  };

  // The keys keep stop and send two elements: one that turned from stop into send during the click would send the question again.
  const stop = (
    <button key="stop" type="button" className="ask-box__send ask-box__send--sm ask-box__stop" aria-label={t("askpage.stop")} aria-keyshortcuts="Escape" onClick={onStop}>
      <img src={stopButton} width={40} height={40} alt="" />
      <span className="ask-box__stop-icon" aria-hidden="true" />
      <span className="ask-box__tip" aria-hidden="true">{t("askpage.stop")}</span>
    </button>
  );

  const empty = !value.trim();
  /* The compact button keeps the look of the screens (green, also with an empty box) and takes hover, pressed
     and the focus ring from frame M. An empty box does not send. The large button keeps the look of frame A. */
  const send = (
    <button
      key="send"
      type="submit"
      className={"ask-box__send" + (compact ? " ask-box__send--sm" : "")}
      aria-label={t("askpage.send")}
      aria-disabled={empty}
    >
      {compact ? (
        <>
          <img className="send-face send-face--rest" src={sendButtonSm} width={40} height={40} alt="" />
          <img className="send-face send-face--hover" src={sendButtonHover} width={40} height={40} alt="" />
          <img className="send-face send-face--pressed" src={sendButtonPressed} width={40} height={40} alt="" />
          <img className="ask-box__arrow" src={iconArrowLeftSm} width={18} height={18} alt="" />
          <img className="send-ring" src={sendFocusRing} width={48} height={48} alt="" />
        </>
      ) : (
        <>
          <img src={sendButton} width={44} height={44} alt="" />
          <img className="ask-box__arrow" src={iconArrowLeft} width={20} height={20} alt="" />
        </>
      )}
    </button>
  );

  const note = (
    <p className={"ask-box__note" + (compact ? " ask-box__note--outside" : "")}>
      {compact ? <img src={iconLockSm} width={14} height={14} alt="" /> : <img src={iconLock} width={16} height={16} alt="" />}
      <span>{t("askpage.readonly")}</span>
    </p>
  );

  return (
    <>
      <form className={"ask-box" + (compact ? " ask-box--compact" : "") + (busy ? " ask-box--busy" : "")} onSubmit={submit}>
        <textarea
          ref={inputRef}
          className="ask-box__input"
          dir="auto"
          rows={1}
          value={value}
          placeholder={t("askpage.placeholder")}
          maxLength={MAX_QUESTION}
          aria-label={t("ask.inputAria")}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          readOnly={busy}
          onFocus={(e) => {
            if (selectOnFocus) e.currentTarget.select();
          }}
        />
        {compact ? (
          busy ? stop : send
        ) : (
          <div className="ask-box__foot">
            {note}
            {send}
          </div>
        )}
      </form>
      {value.length >= MAX_QUESTION && <p className="ask-notice" role="status">{t("askpage.maxLength", { n: MAX_QUESTION })}</p>}
    </>
  );
}
