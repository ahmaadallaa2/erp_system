import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { Select } from "../../components/Select";
import { TabList, tabPanelId } from "../../components/TabList";
import { ActiveBadge, orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { PageShell } from "../../components/ui/PageShell";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { categoryChoices } from "../../lib/categories";
import { decimalText } from "../../lib/decimal";
import { useFilter } from "../../lib/filters";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { refList, type Category } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { ImportLink } from "../import/ImportLink";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { PlusIcon } from "../invoices/components/icons";
import { ProductDialog } from "./ProductDialog";
import { UnitsPanel } from "./UnitsPanel";
import { PRODUCT_TYPES, type Product } from "./product";
import { Thumb } from "../../components/ui/pictures";

type Tab = "products" | "units";

export function ProductsPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get("tab") === "units" ? "units" : "products";
  return (
    <PageShell session={session} active="products" title={t("nav.products")}>
      <p className="sales-intro__sub">{t("products.sub")}</p>
      <div className="sales-tabs sales-tabs--first">
        <TabList id="products" label={t("nav.products")} tabs={(["products", "units"] as const).map((id) => ({ id, label: t("products.tab." + id) }))} value={tab} onChange={(id) => setParams(id === "units" ? { tab: id } : {}, { replace: true })} />
      </div>
      <div role="tabpanel" id={tabPanelId("products")} aria-labelledby={"products-tab-" + tab}>
        {tab === "units" ? <UnitsPanel session={session} /> : <ProductsPanel session={session} />}
      </div>
    </PageShell>
  );
}

function ProductsPanel({ session }: { session: Session }) {
  const { t } = useI18n();
  const list = useListState();
  const [type, setType] = useFilter("type");
  const [category, setCategory] = useFilter("category");
  const params = useMemo(() => ({ product_type: type || undefined, category: category || undefined }), [type, category]);
  const data = usePagedList<Product>("/inventory/products/", params, list);
  const { data: categories } = useRemote<Category[]>(useCallback(() => refList("categories"), []), []);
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
    { key: "active", header: t("sales.c.status"), width: 120, cell: (p) => <ActiveBadge active={p.is_active} /> },
  ];
  const add = can(session.user, "inventory.product.create") && (
    <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ product: null })}><PlusIcon />{t("products.add")}</button>
  );

  return (
    <>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("products.search")} />
        <Select value={type} label={t("inv.type")} options={[{ value: "", label: t("sales.all") }, ...PRODUCT_TYPES.map((x) => ({ value: x, label: t("products.t." + x) }))]} onChange={(x) => { setType(x); }} />
        <Select value={category} label={t("products.category") + ":"} options={[{ value: "", label: t("sales.all") }, ...categoryChoices(categories, category)]} onChange={(x) => { setCategory(x); }} />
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
        filtered={list.query !== "" || type !== "" || category !== ""}
        onClear={() => { list.setQuery(""); setType(""); setCategory(""); }}
        empty={{ title: t("products.empty.title"), body: t("products.empty.body"), action: add }}
        actions={canEdit || canDelete ? (p) => <RowActions name={p.name} onEdit={canEdit ? () => setOpen({ product: p }) : undefined} onDelete={canDelete ? () => setRemoving(p) : undefined} /> : undefined}
      />
      {open && <ProductDialog product={open.product} readOnly={open.product !== null && !canEdit} onSaved={() => void data.reload()} onClose={() => setOpen(null)} />}
      {removing && <DeleteDialog path={`/inventory/products/${removing.id}/`} name={removing.name} body={t("products.delete.body")} onDone={() => void data.reload()} onClose={() => setRemoving(null)} />}
    </>
  );
}
