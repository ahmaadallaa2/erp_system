import type { ReactNode } from "react";

interface Props {
  /** Background of the icon tile: neutral (E, F), info (C) or error (G). */
  tone: "neutral" | "info" | "error";
  icon: string;
  title: string;
  children?: ReactNode;
  /** Small text at the card's end corner (frame G reference). */
  corner?: ReactNode;
  className?: string;
}

/** The card used for every outcome that is not a number: clarification, not available, refused, failed. */
export function MessageCard({ tone, icon, title, children, corner, className }: Props) {
  return (
    <section className={"msg-card" + (className ? " " + className : "")} aria-labelledby="msg-card-title">
      <span className={"msg-card__tile msg-card__tile--" + tone}>
        <img src={icon} width={22} height={22} alt="" />
      </span>
      <div className="msg-card__body">
        <h2 className="msg-card__title" id="msg-card-title">{title}</h2>
        {children}
      </div>
      {corner && <p className="msg-card__corner">{corner}</p>}
    </section>
  );
}
