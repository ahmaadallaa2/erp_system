import { TrashIcon } from "../../components/ui/RowActions";
import type { Errors } from "../../components/ui/form";
import { api, ApiError } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import type { TFn } from "../../lib/types";
import { PlusIcon } from "../invoices/components/icons";
import type { Place } from "./partner";

const PATH = "/partners/places/";
const FIELDS = ["name", "city", "address", "phone"] as const;
const LONGEST = { name: 150, city: 100, address: 500, phone: 30 };

/** A place while it is being written. */
export type PlaceRow = Pick<Place, (typeof FIELDS)[number] | "is_active"> & { key: string };

let counter = 0;
const newRow = (): PlaceRow => ({ key: "new-" + ++counter, name: "", city: "", address: "", phone: "", is_active: true });
export const placeRows = (places: Place[]): PlaceRow[] => places.map(({ id, name, city, address, phone, is_active }) => ({ key: id, name, city, address, phone, is_active }));

export function checkPlaces(t: TFn, rows: PlaceRow[]): Errors {
  const errors: Errors = {};
  rows.forEach((row, i) => {
    if (!row.name.trim()) errors[`places.${row.key}.name`] = t("srv.required");
    else if (rows.findIndex((r) => r.name.trim() === row.name.trim()) < i) errors[`places.${row.key}.name`] = t("srv.place.twice");
  });
  return errors;
}

/** Saves what changed. `ids` remembers the rows the server has made, so a second try does not make them again. */
export async function savePlaces(partner: string, before: Place[], rows: PlaceRow[], ids: Map<string, string>): Promise<void> {
  for (const old of before) if (!rows.some((r) => r.key === old.id)) await api.del(`${PATH}${old.id}/`).catch((e: unknown) => { if (!(e instanceof ApiError && e.status === 404)) throw e; });
  for (const { key, ...row } of rows) {
    const old = before.find((p) => p.id === key);
    if (old && FIELDS.every((f) => old[f] === row[f]) && old.is_active === row.is_active) continue;
    const id = old?.id ?? ids.get(key);
    try {
      const saved = id ? await api.patch<Place>(`${PATH}${id}/`, row) : await api.post<Place>(PATH, { ...row, partner });
      ids.set(key, saved.id);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 400) throw e;
      throw new ApiError(400, e.detail, Object.fromEntries(Object.entries(e.fields).map(([name, m]) => [`places.${key}.${name}`, m])));
    }
  }
}

/** The branches of a customer that goods are delivered to. */
export function PlaceRows({ rows, errors, onChange }: { rows: PlaceRow[]; errors: Errors; onChange: (rows: PlaceRow[]) => void }) {
  const { t } = useI18n();
  const set = (key: string, part: Partial<PlaceRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...part } : r)));
  return (
    <div className="fld--wide">
      <h3 className="panel__title">{t("place.many")}</h3>
      <p className="fld__hint">{t("place.hint")}</p>
      {rows.length > 0 && (
        <div className="lines">
          <table aria-label={t("place.many")}>
            <thead>
              <tr>
                {FIELDS.map((f) => <th scope="col" key={f}>{t("place." + f)}</th>)}
                <th scope="col" className="lines__off">{t("ui.active")}</th>
                <th scope="col" className="lines__del"><span className="sr-only">{t("sales.c.actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.key}>
                  {FIELDS.map((f) => {
                    const error = errors[`places.${r.key}.${f}`];
                    return (
                      <td key={f} data-label={t("place." + f)}>
                        <input className="inp" type={f === "phone" ? "tel" : "text"} dir={f === "phone" ? "ltr" : undefined} maxLength={LONGEST[f]} aria-label={`${t("place." + f)} ${i + 1}`} aria-invalid={error ? true : undefined} value={r[f]} onChange={(e) => set(r.key, { [f]: e.target.value })} />
                        {error && <p className="fld__error">{error}</p>}
                      </td>
                    );
                  })}
                  <td data-label={t("ui.active")}><input type="checkbox" aria-label={`${t("ui.active")} ${i + 1}`} checked={r.is_active} onChange={(e) => set(r.key, { is_active: e.target.checked })} /></td>
                  <td className="lines__del"><button type="button" className="icon-btn icon-btn--danger" aria-label={t("place.remove", { n: i + 1 })} title={t("place.remove", { n: i + 1 })} onClick={() => onChange(rows.filter((x) => x.key !== r.key))}><TrashIcon /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <button type="button" className="btn btn--outline lines__add" onClick={() => onChange([...rows, newRow()])}><PlusIcon />{t("place.add")}</button>
    </div>
  );
}
