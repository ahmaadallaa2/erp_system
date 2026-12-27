import { RankList, type RankLook, type RankRow } from "../../../components/charts/RankList";
import type { TableView } from "../../../components/charts/types";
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
  look?: RankLook;
  /** How many rows to leave room for while loading. */
  expect: number;
  empty: string;
  /** The rows are there and all of them are zero. */
  allZero?: boolean;
  notes?: (string | false | null | undefined)[];
}

const ROW = 50;

/** Names in order of their amount, with their share of the whole. */
export function RankCard({ source, title, sub, nameTitle, rows, columns = [], look, expect, empty, allZero, notes }: Props) {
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
      <RankList rows={list} look={look} rtl={lang === "ar"} label={title} />
    </Card>
  );
}
