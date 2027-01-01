import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router";
import { ProductPicker } from "../../components/documents/pickers";
import { usePrint } from "../../components/documents/usePrint";
import { CheckField, NumberInput, SelectField, TextField } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { TrashIcon } from "../../components/ui/RowActions";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { code128 } from "../../lib/barcode";
import { loadContext } from "../../lib/context";
import { decimalText } from "../../lib/decimal";
import { currencyLabel, intText } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { useVat } from "../../lib/vat";
import { PrinterIcon } from "../invoices/components/icons";
import "../invoices/components/print.css";
import type { Product, ProductUnit } from "../products/product";
import { Label } from "./Label";
import { goodsOf, LIMITS, MAX_COPIES, MAX_LABELS, PARTS, readOptions, SIZES, withVat, type Goods, type Options } from "./label";

const KEPT = "wethaq-labels";
/** Two dots of a common label printer (203 dpi), in millimetres. It prints thinner bars unevenly, and scanners miss them. */
const THINNEST = 0.25;

interface Row {
  key: number;
  product: Product;
  /** Empty: the unit of the product. */
  unit: string;
  copies: string;
}
let counter = 0;
const newRow = (product: Product, unit?: ProductUnit): Row => ({ key: ++counter, product, unit: unit?.id ?? "", copies: "1" });

const kept = () => {
  try {
    return localStorage.getItem(KEPT);
  } catch {
    return null; // a browser that keeps nothing
  }
};

/** Labels with a barcode: which products, how many, what they say and how large. They print from the browser. */
export function LabelsPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const cur = currencyLabel(t);
  const company = useRemote<string>(useCallback(async () => (await loadContext()).company?.name ?? "", []), "").data;
  const [options, setOptions] = useState<Options>(() => readOptions(kept()));
  const [rows, setRows] = useState<Row[]>([]);
  const [printing, setPrinting] = useState(false);
  const done = useCallback(() => setPrinting(false), []);
  const change = (part: Partial<Options>) => {
    const next = { ...options, ...part };
    setOptions(next);
    try {
      localStorage.setItem(KEPT, JSON.stringify(next));
    } catch {
      // They are chosen again next time.
    }
  };
  const set = (key: number, part: Partial<Row>) => setRows((now) => now.map((r) => (r.key === key ? { ...r, ...part } : r)));

  // The list of products links here with one of them.
  const [url] = useSearchParams();
  const first = url.get("product");
  useEffect(() => {
    if (!first) return;
    let here = true;
    api.get<Product>(`/inventory/products/${encodeURIComponent(first)}/`).then((p) => here && setRows([newRow(p)]), (e: unknown) => here && toast(errorText(t, e), "error"));
    return () => {
      here = false;
    };
    // Only when the address names another product.
  }, [first]); // eslint-disable-line react-hooks/exhaustive-deps

  const size = `${options.width}x${options.height}`;
  const [custom, setCustom] = useState(!(SIZES as readonly string[]).includes(size));
  const labels = rows.map((r) => {
    const goods = goodsOf(r.product, r.unit);
    const copies = /^\d{1,3}$/.test(r.copies) && Number(r.copies) >= 1 && Number(r.copies) <= MAX_COPIES ? Number(r.copies) : null;
    return { ...r, goods, count: copies, price: vat.registered && options.withVat && r.product.tax_category === "S" ? withVat(goods.price, vat.rate) : goods.price };
  });
  const total = labels.reduce((sum, l) => sum + (l.count ?? 0), 0);
  const bars = options.parts.includes("barcode");
  const problem = (goods: Goods) => {
    if (!bars) return null;
    const code = code128(goods.code);
    return goods.borrowed ? t("label.borrowed", { unit: goods.unit }) : !code ? t("label.cannot") : (options.width - 3) / code.width < THINNEST ? t("label.narrow") : null;
  };
  const ready = options.parts.length > 0 && total > 0 && total <= MAX_LABELS && labels.every((l) => l.count);

  return (
    <PageShell session={session} active="labels" title={t("nav.labels")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("label.sub")}</p>
        <button type="button" className="btn btn--primary btn--new" disabled={!ready} onClick={() => setPrinting(true)}><PrinterIcon />{t("label.print", { n: intText(total) })}</button>
      </div>

      <section className="panel">
        <h2 className="panel__title">{t("label.products")}</h2>
        {labels.length > 0 && (
          <div className="lines">
            <table aria-label={t("label.products")}>
              <thead>
                <tr>
                  <th scope="col">{t("sales.dlg.c.product")}</th>
                  <th scope="col">{t("products.unit")}</th>
                  <th scope="col">{t("products.barcode")}</th>
                  <th scope="col" className="num-col lines__price">{t("sales.dlg.c.price")} ({cur})</th>
                  <th scope="col" className="lines__qty">{t("label.copies")}</th>
                  <th scope="col" className="lines__del"><span className="sr-only">{t("sales.c.actions")}</span></th>
                </tr>
              </thead>
              <tbody>
                {labels.map((l) => (
                  <tr key={l.key}>
                    <th scope="row"><bdi className="lines__name">{l.goods.name}</bdi> <span className="lines__code num">{l.goods.sku}</span></th>
                    <td data-label={t("products.unit")}>
                      {l.product.units.length === 0 ? <bdi>{l.product.unit_name}</bdi> : (
                        <select className="inp" aria-label={`${t("products.unit")} ${l.goods.name}`} value={l.unit} onChange={(e) => set(l.key, { unit: e.target.value })}>
                          <option value="">{l.product.unit_name}</option>
                          {l.product.units.map((u) => <option key={u.id} value={u.id}>{u.unit_name}</option>)}
                        </select>
                      )}
                    </td>
                    <td data-label={t("products.barcode")}><span className="num" dir="ltr">{l.goods.code}</span>{problem(l.goods) && <p className="fld__error">{problem(l.goods)}</p>}</td>
                    <td data-label={t("sales.dlg.c.price")} className="num-col"><span className="num">{decimalText(l.price)}</span></td>
                    <td data-label={t("label.copies")}><NumberInput aria-label={`${t("label.copies")} ${l.goods.name}`} aria-invalid={l.count === null || undefined} value={l.copies} onChange={(copies) => set(l.key, { copies })} />{l.count === null && <p className="fld__error">{t("label.copies.wrong", { n: MAX_COPIES })}</p>}</td>
                    <td className="lines__del"><button type="button" className="icon-btn icon-btn--danger" aria-label={t("label.remove", { name: l.goods.name })} title={t("label.remove", { name: l.goods.name })} onClick={() => setRows((now) => now.filter((r) => r.key !== l.key))}><TrashIcon /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="form-grid"><div className="fld"><ProductPicker key={rows.length} session={session} value="" label={t("label.add")} price="sale_price" onPick={(p, unit) => setRows((now) => [...now, newRow(p, unit)])} /></div></div>
        {total > MAX_LABELS && <p className="fld__error">{t("label.tooMany", { n: intText(MAX_LABELS) })}</p>}
      </section>

      <section className="panel">
        <h2 className="panel__title">{t("label.options")}</h2>
        <div className="label-options" role="group" aria-label={t("label.parts")}>
          {PARTS.map((p) => <CheckField key={p} label={t("label.p." + p)} checked={options.parts.includes(p)} onChange={(on) => change({ parts: PARTS.filter((x) => (x === p ? on : options.parts.includes(x))) })} />)}
          {vat.registered && options.parts.includes("price") && <CheckField label={t("label.vat")} checked={options.withVat} onChange={(on) => change({ withVat: on })} />}
        </div>
        <div className="form-grid">
          <SelectField required label={t("label.size")} value={custom ? "custom" : size} options={[...SIZES.map((s) => ({ value: s as string, label: t("label.mm", { w: s.split("x")[0], h: s.split("x")[1] }) })), { value: "custom", label: t("label.custom") }]} onChange={(s) => { setCustom(s === "custom"); if (s !== "custom") change({ width: Number(s.split("x")[0]), height: Number(s.split("x")[1]) }); }} />
          <SelectField required label={t("label.paper")} value={options.paper} hint={t("label.paper.hint." + options.paper)} options={(["roll", "a4"] as const).map((p) => ({ value: p, label: t("label.paper." + p) }))} onChange={(p) => change({ paper: p as Options["paper"] })} />
          {custom && (["width", "height"] as const).map((side) => <Side key={side} side={side} value={options[side]} onChange={(n) => change({ [side]: n })} />)}
        </div>
      </section>

      {labels.length > 0 && (
        <section className="panel">
          <h2 className="panel__title">{t("label.preview")}</h2>
          <div className="label-preview"><Label goods={labels[0].goods} price={labels[0].price} company={company} options={options} /></div>
        </section>
      )}
      {printing && <Sheet title={t("nav.labels")} options={options} onDone={done}>{labels.flatMap((l) => Array.from({ length: l.count ?? 0 }, (_, i) => <Label key={`${l.key}-${i}`} goods={l.goods} price={l.price} company={company} options={options} />))}</Sheet>}
    </PageShell>
  );
}

/** One side of a size of their own. What is outside the limits is not taken. */
function Side({ side, value, onChange }: { side: "width" | "height"; value: number; onChange: (n: number) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState(String(value));
  const [least, most] = LIMITS[side];
  const good = (s: string) => /^\d{2,3}$/.test(s) && Number(s) >= least && Number(s) <= most;
  return <TextField label={t("label." + side)} maxLength={3} value={text} error={good(text) ? undefined : t("label.between", { a: least, b: most })} onChange={(s) => { setText(s); if (good(s)) onChange(Number(s)); }} />;
}

function Sheet({ title, options, onDone, children }: { title: string; options: Options; onDone: () => void; children: React.ReactNode }) {
  usePrint(title, onDone);
  const page = options.paper === "roll" ? `size: ${options.width}mm ${options.height}mm; margin: 0` : "size: A4; margin: 8mm";
  return createPortal(
    <div className={"print-sheet label-sheet label-sheet--" + options.paper}>
      <style>{`@page { ${page}; }`}</style>
      {children}
    </div>,
    document.body
  );
}
