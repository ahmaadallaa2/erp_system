import { RankList, type RankRow } from "../../../components/charts/RankList";
import type { TableView, Tone } from "../../../components/charts/types";
import { COMPANY_SETTINGS } from "../../../lib/company";
import { useI18n } from "../../../lib/i18n";
import { Card, type Source } from "./Card";

export interface RankItem extends RankRow {
  /** More columns of the table, by their key. */
  more?: Record<string, string | null>;
}

interface Props {
  source: Source;
  title: string;
  sub?: string;
  /** Title of the names column. */
  nameTitle: string;
  rows: RankItem[] | null | undefined;
  columns?: { key: string; title: string; format?: string; numeric: boolean }[];
  tone?: Tone;
  /** How many rows to leave room for while loading. */
  expect: number;
  empty: string;
  /** The rows are there and all of them are zero. */
  allZero?: boolean;
  notes?: (string | false | null | undefined)[];
}

const ROW = 36;

/** Names in order of their amount, with their share of the whole. */
export function RankCard({ source, title, sub, nameTitle, rows, columns = [], tone, expect, empty, allZero, notes }: Props) {
  const { t, lang } = useI18n();
  const list = rows ?? [];
  const table: TableView = {
    columns: [
      { key: "name", title: nameTitle, numeric: false },
      ...columns,
      { key: "value", title: t("dv.amount"), format: "currency", unit: COMPANY_SETTINGS.currencyCode, numeric: true },
      { key: "share", title: t("dv.share"), format: "percent", numeric: true },
    ],
    rows: list.map((r) => ({ name: r.name, ...r.more, value: r.value, share: r.share ?? null })),
    links: list.map((r) => r.href ?? null),
  };
  return (
    <Card source={source} title={title} sub={sub} height={expect * ROW} denied={rows === null} empty={(list.length === 0 || allZero) && empty} table={table} notes={notes}>
      <RankList rows={list} tone={tone} rtl={lang === "ar"} label={title} />
    </Card>
  );
}
