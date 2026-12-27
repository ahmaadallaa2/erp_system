import type { ReactNode } from "react";
import { useI18n } from "../../../lib/i18n";
import { SearchIcon } from "./icons";

export function StateCard({ icon, title, body, action, tone }: { icon: ReactNode; title: string; body: string; action: ReactNode; tone?: "danger" }) {
  return (
    <div className="state-card">
      <span className={"state-card__icon" + (tone ? " state-card__icon--" + tone : "")}>{icon}</span>
      <h2 className="state-card__title">{title}</h2>
      <p className="state-card__body">{body}</p>
      {action}
    </div>
  );
}

/** The filters leave nothing. */
export function NoResultsCard({ onClear }: { onClear: () => void }) {
  const { t } = useI18n();
  return (
    <StateCard
      icon={<SearchIcon />}
      title={t("sales.none.title")}
      body={t("sales.none.body")}
      action={<button type="button" className="btn btn--outline" onClick={onClear}>{t("sales.none.clear")}</button>}
    />
  );
}
