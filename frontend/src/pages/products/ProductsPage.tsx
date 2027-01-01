import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { Select } from "../../components/Select";
import { TabList, tabPanelId } from "../../components/TabList";
import { ActiveBadge, orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { NamesPanel } from "../../components/ui/NamesPanel";
import { PageShell } from "../../components/ui/PageShell";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { categoryChoices } from "../../lib/categories";
import { api } from "../../lib/api";
import { decimalText, quantityText } from "../../lib/decimal";
import { useFilter } from "../../lib/filters";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { refList, type Category, type Named } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { ImportLink } from "../import/ImportLink";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { PlusIcon } from "../invoices/components/icons";
import { ProductDialog } from "./ProductDialog";
import { UnitsPanel } from "./UnitsPanel";
import { DETAILS, FILTERS, PRODUCT_TYPES, type DetailValues, type Product } from "./product";
import { Thumb } from "../../components/ui/pictures";

const TABS = ["products", "units", "details"] as const;

/** A detail that the company added, and not one of the usual ones. */
const isOwn = (detail: string) => !(FILTERS as readonly string[]).includes(detail);

export function ProductsPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((id) => id === params.get("tab")) ?? "products";
  return (
    <PageShell session={session} active="products" title={t("nav.products")}>
      <p className="sales-intro__sub">{t("products.sub")}</p>
      <div className="sales-tabs sales-tabs--first">
        <TabList id="products" label={t("nav.products")} tabs={TABS.map((id) => ({ id, label: t("products.tab." + id) }))} value={tab} onChange={(id) => setParams(id === "products" ? {} : { tab: id }, { replace: true })} />
      </div>
      <div role="tabpanel" id={tabPanelId("products")} aria-labelledby={"products-tab-" + tab}>
        {tab === "units" ? <UnitsPanel session={session} /> : tab === "details" ? <NamesPanel list="productDetails" edits={can(session.user, "inventory.product.edit")} /> : <ProductsPanel session={session} />}
      </div>
    </PageShell>
  );
}

function ProductsPanel({ session }: { session: Session }) {
  const { t } = useI18n();
  const list = useListState();
  const [type, setType] = useFilter("type");
  const [category, setCategory] = useFilter("category");
  // One detail at a time: which one, and its value.
  const [detail, setDetail] = useFilter("detail");
  const [value, setValue] = useFilter("value");
  const params = useMemo(
    () => ({ product_type: type || undefined, category: category || undefined, ...(detail && value ? (isOwn(detail) ? { attribute: `${detail}:${value}` } : { [detail]: value }) : {}) }),
    [type, category, detail, value]
  );
  const data = usePagedList<Product>("/inventory/products/", params, list);
  const { data: categories } = useRemote<Category[]>(useCallback(() => refList("categories"), []), []);
  const { data: own } = useRemote<Named[]>(useCallback(() => refList("productDetails"), []), []);
  const { data: values, reload: readValues } = useRemote<DetailValues>(useCallback(() => api.get<DetailValues>("/inventory/products/values/"), []), {});
  const filters = [...FILTERS.map((id) => ({ value: id as string, label: t("detail." + id) })), ...own.map((d) => ({ value: d.id, label: d.name }))].filter((d) => values[d.value]?.length);
  const saved = () => { void data.reload(); void readValues(); };
  const names = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const [open, setOpen] = useState<{ product: Product | null } | null>(null);
  const [removing, setRemoving] = useState<Product | null>(null);
  const canEdit = can(session.user, "inventory.product.edit");
  const canDelete = can(session.user, "inventory.product.delete");
  const cur = currencyLabel(t);

  const columns: Column<Product>[] = [
    {
      key: "name",
      header: t("ui.name"),
      out: (p) => p.name,
      cell: (p) => (
        <span className="with-thumb">
          <Thumb path={p.image} name={p.name} />
          <span className="two-lines">
          <button type="button" className="row-link" title={p.name} onClick={() => setOpen({ product: p })}><bdi>{p.name}</bdi></button>
          <span className="two-lines__sub num">{p.sku}</span>
          </span>
        </span>
      ),
    },
    { key: "code", header: t("ui.code"), extra: true, cell: (p) => p.sku },
    { key: "barcode", header: t("products.barcode"), extra: true, cell: (p) => p.barcode },
    { key: "category", header: t("products.category"), width: 160, text: (p) => names.get(p.category ?? "") ?? "", cell: (p) => orBlank(names.get(p.category ?? "")) },
    { key: "type", header: t("products.type"), width: 110, cell: (p) => t("products.t." + p.product_type) },
    { key: "sale", header: `${t("products.sale")} (${cur})`, width: 140, end: true, cell: (p) => <span className="num">{decimalText(p.sale_price)}</span> },
    ...(can(session.user, "inventory.cost.view") ? [{ key: "average", header: `${t("products.average")} (${cur})`, width: 160, end: true, cell: (p) => (p.product_type === "service" ? orBlank("") : <span className="num">{decimalText(p.average_cost ?? "0")}</span>) } satisfies Column<Product>] : []),
    ...DETAILS.map((name): Column<Product> => ({ key: name, header: t("detail." + name), extra: true, cell: (p) => p[name] })),
    ...(can(session.user, "inventory.cost.view") ? [{ key: "supplier", header: t("detail.main_supplier"), extra: true, cell: (p) => p.main_supplier_name } satisfies Column<Product>] : []),
    { key: "maximum", header: t("products.maximum"), extra: true, end: true, cell: (p) => (p.maximum_stock === null ? "" : <span className="num">{quantityText(p.maximum_stock)}</span>) },
    ...own.map((d): Column<Product> => ({ key: "d-" + d.id, header: d.name, extra: true, cell: (p) => p.attributes[d.id] ?? "" })),
    { key: "active", header: t("sales.c.status"), width: 120, cell: (p) => <ActiveBadge active={p.is_active} /> },
  ];
  const add = can(session.user, "inventory.product.create") && (
    <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ product: null })}><PlusIcon />{t("products.add")}</button>
  );

  return (
    <>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("products.search.all")} />
        <Select value={type} label={t("inv.type")} options={[{ value: "", label: t("sales.all") }, ...PRODUCT_TYPES.map((x) => ({ value: x, label: t("products.t." + x) }))]} onChange={(x) => { setType(x); }} />
        <Select value={category} label={t("products.category") + ":"} options={[{ value: "", label: t("sales.all") }, ...categoryChoices(categories, category)]} onChange={(x) => { setCategory(x); }} />
        {filters.length > 0 && <Select value={detail} label={t("detail.filter") + ":"} options={[{ value: "", label: t("sales.all") }, ...filters]} onChange={(x) => { setDetail(x); setValue(""); }} />}
        {detail && values[detail] && <Select value={value} label={(filters.find((f) => f.value === detail)?.label ?? "") + ":"} options={[{ value: "", label: t("sales.all") }, ...values[detail]]} onChange={setValue} />}
        <span className="sales-filters__end">{add && <ImportLink kind="products" />}{add}</span>
      </div>
      <DataTable
        {...data}
        label={t("nav.products")}
        columns={columns}
        rowKey={(p) => p.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || type !== "" || category !== "" || value !== ""}
        onClear={() => { list.setQuery(""); setType(""); setCategory(""); setDetail(""); setValue(""); }}
        empty={{ title: t("products.empty.title"), body: t("products.empty.body"), action: add }}
        actions={canEdit || canDelete ? (p) => <RowActions name={p.name} onEdit={canEdit ? () => setOpen({ product: p }) : undefined} onDelete={canDelete ? () => setRemoving(p) : undefined} /> : undefined}
      />
      {open && <ProductDialog product={open.product} readOnly={open.product !== null && !canEdit} onSaved={saved} onClose={() => setOpen(null)} />}
      {removing && <DeleteDialog path={`/inventory/products/${removing.id}/`} name={removing.name} body={t("products.delete.body")} onDone={() => void data.reload()} onClose={() => setRemoving(null)} />}
    </>
  );
}
