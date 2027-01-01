import { useCallback, useState } from "react";
import { api } from "../../lib/api";
import { decimalText, inputText, isDecimal, quantityText, toCents } from "../../lib/decimal";
import { useI18n } from "../../lib/i18n";
import { queryString } from "../../lib/paged";
import { useRemote } from "../../lib/useRemote";
import { PlusIcon } from "../../pages/invoices/components/icons";
import { isoDateText } from "../../pages/invoices/lib/data";
import { orBlank } from "../ui/badges";
import { Actions, Modal } from "../ui/Dialog";
import { NumberInput } from "../ui/form";
import { TrashIcon } from "../ui/RowActions";
import { ErrorState, LoadingCard } from "../ui/states";
import { fill, MOST_GIVEN, mustName, namedCents, readNumbers, sameNumber, seen, type LotEntry, type Move, type Tracked } from "./lots";

interface Props {
  product: Tracked & { id: string; name: string };
  move: Move;
  /** Where the goods are now. Empty while no warehouse is chosen. */
  warehouse: string;
  /** How many the line has, in hundredths of the unit of the product. */
  needed: bigint;
  lots: LotEntry[];
  onChange: (lots: LotEntry[]) => void;
  /** Only these can be chosen, as when goods of an invoice come back. */
  from?: LotEntry[];
  /** The day of a sale: what has expired before it is not offered. */
  freshOn?: string;
}

const count = (cents: bigint) => quantityText(decimalText(cents).replace(/,/g, ""));

/** The serial numbers or batches of a line: how many are named, and a dialog to name them. */
export function LotsField(p: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const named = namedCents(p.lots);
  const serial = p.product.tracking === "serial";
  const wrong = named > p.needed || (named < p.needed && (mustName(p.product, p.move) || p.from !== undefined));
  return (
    <>
      <button type="button" className="link-btn lots-btn" aria-label={`${t(serial ? "lot.serials" : "lot.batches")} ${p.product.name}`} onClick={() => setOpen(true)}>{t(serial ? "lot.serials" : "lot.batches")} <span className="num" dir="ltr">{count(named)}/{count(p.needed)}</span></button>
      {wrong && p.needed > 0n && <p className="warn-text" role="status">{t(named > p.needed ? "lot.tooMany" : "lot.missing", { n: count(named > p.needed ? named - p.needed : p.needed - named) })}</p>}
      {open && <LotsDialog {...p} serial={serial} onClose={() => setOpen(false)} />}
    </>
  );
}

function LotsDialog(p: Props & { serial: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const [lots, setLots] = useState(p.lots);
  // Goods that come in get new numbers, and so do goods whose number is only written when they leave.
  const typed = !p.from && (p.move === "IN" || p.product.tracked_on === "out");
  const named = namedCents(lots);
  const late = lots.some((l) => l.made_on && l.expires_on && l.expires_on < l.made_on); // said beside the date
  const bare = lots.some((l) => !l.number.trim() || !isDecimal(l.quantity) || toCents(l.quantity) === 0n) || new Set(lots.map((l) => l.number.trim().toUpperCase())).size !== lots.length;
  const bad = late || bare;
  return (
    <Modal title={`${t(p.serial ? "lot.serials" : "lot.batches")}: ${p.product.name}`} onClose={p.onClose} size={p.serial && typed ? "md" : "lg"}>
      {/* React sends the keys of the dialog to the line that opened it, too. */}
      <div onKeyDown={(e) => e.key === "Enter" && e.stopPropagation()}>
        <div className="modal__body">
          <p className="note" role="status">{t("lot.named", { n: count(named), of: count(p.needed) })}</p>
          {typed ? p.serial ? <TypedSerials lots={lots} onChange={setLots} /> : <TypedBatches lots={lots} left={p.needed - named} onChange={setLots} /> : <Choice {...p} lots={lots} onChange={setLots} />}
          {bare && <p className="fld__error" role="status">{t("lot.wrong")}</p>}
        </div>
        <Actions
          primary={<button type="button" className="btn btn--primary" aria-disabled={bad || undefined} onClick={() => { if (bad) return; p.onChange(lots.map((l) => ({ ...l, number: l.number.trim() }))); p.onClose(); }}>{t("lot.done")}</button>}
          secondary={<button type="button" className="btn btn--outline" onClick={p.onClose}>{t("ui.cancel")}</button>}
        />
      </div>
    </Modal>
  );
}

function TypedSerials({ lots, onChange }: { lots: LotEntry[]; onChange: (lots: LotEntry[]) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState(() => lots.map((l) => l.number).join("\n"));
  return (
    <label className="fld">
      <span className="fld__label">{t("lot.type")}</span>
      <textarea className="inp inp--area" rows={9} dir="ltr" data-autofocus value={text} onChange={(e) => { setText(e.target.value); onChange(readNumbers(e.target.value).map((number) => ({ number, quantity: "1" }))); }} />
      <span className="fld__hint">{t("lot.type.hint")}</span>
    </label>
  );
}

function TypedBatches({ lots, left, onChange }: { lots: LotEntry[]; left: bigint; onChange: (lots: LotEntry[]) => void }) {
  const { t } = useI18n();
  const set = (at: number, part: Partial<LotEntry>) => onChange(lots.map((l, i) => (i === at ? { ...l, ...part } : l)));
  const add = () => onChange([...lots, { number: "", quantity: left > 0n ? inputText(decimalText(left).replace(/,/g, "")) : "", made_on: null, expires_on: null }]);
  return (
    <div className="lines">
      {lots.length > 0 && (
        <table aria-label={t("lot.batches")}>
          <thead><tr><th scope="col">{t("lot.batch")}</th><th scope="col">{t("sales.dlg.c.qty")}</th><th scope="col">{t("lot.made")}</th><th scope="col">{t("lot.expires")}</th><th scope="col" className="lines__del"><span className="sr-only">{t("sales.c.actions")}</span></th></tr></thead>
          <tbody>
            {lots.map((l, i) => {
              const wrong = Boolean(l.made_on && l.expires_on && l.expires_on < l.made_on);
              return (
                <tr key={i}>
                  <td data-label={t("lot.batch")} className="lines__product"><input className="inp" dir="ltr" maxLength={100} aria-label={`${t("lot.batch")} ${i + 1}`} value={l.number} onChange={(e) => set(i, { number: e.target.value })} /></td>
                  <td data-label={t("sales.dlg.c.qty")}><NumberInput aria-label={`${t("sales.dlg.c.qty")} ${i + 1}`} value={l.quantity} onChange={(quantity) => set(i, { quantity })} /></td>
                  <td data-label={t("lot.made")}><input className="inp" type="date" aria-label={`${t("lot.made")} ${i + 1}`} value={l.made_on ?? ""} onChange={(e) => set(i, { made_on: e.target.value || null })} /></td>
                  <td data-label={t("lot.expires")}><input className="inp" type="date" aria-label={`${t("lot.expires")} ${i + 1}`} aria-invalid={wrong || undefined} value={l.expires_on ?? ""} onChange={(e) => set(i, { expires_on: e.target.value || null })} />{wrong && <p className="fld__error">{t("lot.order")}</p>}</td>
                  <td className="lines__del"><button type="button" className="icon-btn icon-btn--danger" aria-label={t("lot.remove", { n: i + 1 })} title={t("lot.remove", { n: i + 1 })} onClick={() => onChange(lots.filter((_, at) => at !== i))}><TrashIcon /></button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <button type="button" className="btn btn--outline lines__add" onClick={add}><PlusIcon />{t("lot.add")}</button>
    </div>
  );
}

const SHOWN = 200;

/** Chooses from what is there. A scanned number is ticked as soon as it is complete. */
function Choice({ product, warehouse, needed, lots, from, freshOn, serial, onChange }: Props & { serial: boolean }) {
  const { t, lang } = useI18n();
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState("");
  const { data, status, forbidden, reload } = useRemote<LotEntry[]>(
    useCallback(async () => from ?? (warehouse ? api.get<LotEntry[]>("/inventory/lots/available/" + queryString({ product: product.id, warehouse, fresh_on: freshOn, search: asked })) : []), [from, product.id, warehouse, freshOn, asked]),
    [],
    true,
  );
  if (!from && !warehouse) return <p className="fld__hint">{t("lot.noWarehouse")}</p>;
  if (status === "loading") return <LoadingCard />;
  if (status === "error") return <ErrorState forbidden={forbidden} retry={reload} />;
  const chosen = new Map(lots.map((l) => [l.number, l.quantity]));
  // What was named on the draft and has left since is still shown, so that it can be taken away.
  const rows = [...data, ...lots.filter((l) => !data.some((d) => d.number === l.number)).map((l) => ({ ...l, quantity: "0" }))];
  const put = (l: LotEntry, quantity: string) => onChange([...lots.filter((x) => x.number !== l.number), ...(quantity ? [{ number: l.number, quantity, made_on: l.made_on ?? null, expires_on: l.expires_on ?? null }] : [])]);
  const scan = (text: string) => {
    const hit = serial && rows.find((l) => sameNumber(l.number, text));
    if (!hit && (asked || data.length >= MOST_GIVEN)) setAsked(text.trim());
    if (hit && !chosen.has(hit.number)) {
      put(hit, "1");
      setQuery("");
    }
  };
  const found = rows.filter((l) => l.number.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <div className="sales-filters">
        <input className="inp lots-find" dir="ltr" data-autofocus aria-label={t("lot.find")} placeholder={t("lot.find")} value={query} onChange={(e) => setQuery(seen(e.target.value))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); scan(query); } }} />
        {!from && <button type="button" className="btn btn--outline" onClick={() => onChange(fill(data, needed))}>{t(serial ? "lot.auto" : "lot.first")}</button>}
      </div>
      {found.length === 0 ? <p className="fld__hint">{rows.length ? t("lot.noMatch") : <>{t(freshOn && !serial ? "lot.noneFresh" : "lot.none")} {t("lot.none.hint")}</>}</p> : (
        <div className="lines lines--read">
          <table aria-label={t(serial ? "lot.serials" : "lot.batches")}>
            <thead><tr><th scope="col">{t(serial ? "lot.serial" : "lot.batch")}</th>{!serial && <th scope="col" className="num-col lines__qty">{t("lot.held")}</th>}<th scope="col" className="lines__price">{t("lot.expires")}</th><th scope="col" className="lines__qty">{t(serial ? "lot.pick" : "sales.dlg.c.qty")}</th></tr></thead>
            <tbody>
              {found.slice(0, SHOWN).map((l) => {
                const over = !serial && toCents(chosen.get(l.number) || "0") > toCents(l.quantity);
                return (
                  <tr key={l.number}>
                    <th scope="row"><span className="num" dir="ltr">{l.number}</span></th>
                    {!serial && <td data-label={t("lot.held")} className="num-col"><span className="num">{quantityText(l.quantity)}</span></td>}
                    <td data-label={t("lot.expires")}>{orBlank(l.expires_on && isoDateText(l.expires_on, lang))}</td>
                    <td data-label={t(serial ? "lot.pick" : "sales.dlg.c.qty")}>
                      {serial ? <input type="checkbox" aria-label={l.number} checked={chosen.has(l.number)} onChange={(e) => put(l, e.target.checked ? "1" : "")} /> : <NumberInput aria-label={`${t("sales.dlg.c.qty")} ${l.number}`} aria-invalid={over || undefined} value={chosen.get(l.number) ?? ""} onChange={(q) => put(l, q)} />}
                      {over && <p className="fld__error">{freshOn && l.expires_on && l.expires_on < freshOn ? t("lot.s.expired") : t("lot.only", { n: quantityText(l.quantity) })}</p>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {found.length > SHOWN && <p className="fld__hint">{t("lot.more", { n: found.length - SHOWN })}</p>}
    </>
  );
}
