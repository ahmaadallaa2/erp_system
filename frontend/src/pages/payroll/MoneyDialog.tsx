import type { ReactNode } from "react";
import { NumberField, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { decimalText, inputText, isDecimal, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { refList, type Account } from "../../lib/refData";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { isMoney } from "../payments/payment";

interface Props {
  title: string;
  path: string;
  /** What leaves or enters. With `most` the user types it, up to this. */
  amount?: string;
  most?: string;
  accountLabel: string;
  saveLabel: string;
  done: string;
  children?: ReactNode;
  onDone: () => Promise<void>;
  onClose: () => void;
}

const loadAccounts = async () => (await refList("accounts")).filter(isMoney);

/** From which account the money leaves, or where it goes, and on which day. */
export function MoneyDialog(p: Props) {
  const { data: accounts } = useRemote<Account[] | null>(loadAccounts, null);
  return accounts && <Form {...p} accounts={accounts} />;
}

function Form({ title, path, amount, most, accountLabel, saveLabel, done, children, onDone, onClose, accounts }: Props & { accounts: Account[] }) {
  const { t } = useI18n();
  const toast = useToast();
  const cur = currencyLabel(t);
  const form = useForm({ account: accounts.find((a) => a.code === "1001")?.id ?? "", date: serverDay(), amount: inputText(most) }, (v) => {
    const e: Errors = {};
    if (!v.account) e.account = t("srv.cashAccount");
    if (!v.date) e.date = t("srv.date");
    if (most && (!isDecimal(v.amount) || toCents(v.amount) === 0n)) e.amount = t("srv.amount");
    else if (most && toCents(v.amount) > toCents(most)) e.amount = t("srv.adv.left", { 1: decimalText(most) });
    return e;
  });
  const { values: v, set, errors: e } = form;
  return (
    <RecordDialog
      title={title}
      form={form}
      size="sm"
      saveLabel={saveLabel}
      onSave={async (values) => {
        await api.post(path, { account: values.account, date: values.date, ...(most && { amount: values.amount }) });
        toast(done);
        await onDone();
      }}
      onClose={onClose}
    >
      {children}
      {amount && <p className="big-amount fld--wide"><span className="num">{decimalText(amount)}</span> {cur}</p>}
      {most && <NumberField wide label={t("pay.amount")} required suffix={cur} value={v.amount} error={e.amount} hint={t("adv.repay.hint", { n: decimalText(most) })} onChange={(value) => set({ amount: value })} />}
      <SelectField wide label={accountLabel} required value={v.account} error={e.account} placeholder={v.account ? undefined : t("ui.choose")} options={accounts.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))} onChange={(account) => set({ account })} />
      <TextField wide label={t("sales.c.date")} type="date" required value={v.date} error={e.date} onChange={(date) => set({ date })} />
    </RecordDialog>
  );
}
