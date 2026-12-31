import { useCallback } from "react";
import { can } from "../../lib/access";
import { useI18n } from "../../lib/i18n";
import { refList, type Rep } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { SelectField } from "../ui/form";

const NONE: Rep[] = [];

/** The sales reps of the company. Empty for a company without reps: its forms stay as they were. */
export function useReps(session: Session, wanted = true): Rep[] {
  const reads = wanted && can(session.user, "sales.rep.view");
  return useRemote<Rep[]>(useCallback(() => (reads ? refList("reps") : Promise.resolve(NONE)), [reads]), NONE).data;
}

/** The rep a document may have: open, and of this branch or of every branch. */
export const sellsFor = (rep: Rep, branch: string): boolean => rep.is_active && (rep.branch === null || rep.branch === branch);

/** The rep of a document while it is being written. */
export interface RepChoice {
  /** Null: nobody has chosen one, so the document takes the rep of the customer. "": none. */
  sales_rep: string | null;
  /** The rep of the customer. Undefined: not known here, and the server takes it. */
  usual_rep?: string | null;
  /** The rep of the invoice or the return that this document is for. They come before the one of the customer. */
  document_rep?: string | null;
}

/** What a form sends: the chosen rep, or none when it does not fit the branch. Nothing when the server has to take the rep of the customer, and for a company without reps. */
export function repBody(reps: Rep[], choice: RepChoice, branch: string, before?: string | null): { sales_rep?: string | null } {
  const start = startRep(reps, choice, branch);
  if (reps.length === 0 || (choice.sales_rep === null && !start && choice.usual_rep === undefined)) return {};
  const chosen = choice.sales_rep ?? start;
  const rep = reps.find((r) => r.id === chosen);
  return { sales_rep: chosen !== "" && (chosen === before || (rep && sellsFor(rep, branch))) ? chosen : null };
}

/** The rep of the customer, when the document can have them. */
export const usualRep = (reps: Rep[], rep: string | null | undefined, branch: string): string => (reps.some((r) => r.id === rep && sellsFor(r, branch)) ? (rep ?? "") : "");

/** The rep a document starts with. */
const startRep = (reps: Rep[], choice: RepChoice, branch: string): string => usualRep(reps, choice.document_rep, branch) || usualRep(reps, choice.usual_rep, branch);

interface Props {
  reps: Rep[];
  branch: string;
  choice: RepChoice;
  /** The rep the saved document has: kept on the list after they were closed. */
  before?: { id: string; name: string } | null;
  error?: string;
  onChange: (rep: string) => void;
}

/** Chooses the sales rep of a document. It is not there for a company without reps. */
export function RepField({ reps, branch, choice, before, error, onChange }: Props) {
  const { t } = useI18n();
  if (reps.length === 0) return null;
  const open = reps.filter((r) => sellsFor(r, branch)).map((r) => ({ value: r.id, label: r.name }));
  if (before && !open.some((o) => o.value === before.id)) open.push({ value: before.id, label: before.name });
  const value = choice.sales_rep ?? startRep(reps, choice, branch);
  const shown = open.some((o) => o.value === value) ? value : "";
  return <SelectField label={t("rep.one")} value={shown} error={error} placeholder={t("rep.none")} options={open} onChange={onChange} />;
}
