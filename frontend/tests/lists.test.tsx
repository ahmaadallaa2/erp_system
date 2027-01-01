import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, test } from "vitest";
import { draftBulk } from "../src/components/ui/bulk";
import { DataTable, type Column } from "../src/components/ui/DataTable";
import { ToastProvider } from "../src/components/ui/Toast";
import { listAsLeft, useFilter, useRange, useSort } from "../src/lib/filters";
import { LangProvider, useI18n } from "../src/lib/i18n";
import { useListState } from "../src/lib/useList";
import { serve, signIn } from "./helpers";

beforeEach(() => {
  localStorage.setItem("wethaq.lang", "en");
  window.history.replaceState(null, "", "/");
});

/** The page at `address`, in the real address bar, because the filters read it. */
function open(page: () => React.ReactNode, address: string) {
  window.history.replaceState(null, "", address);
  const Page = page as () => React.ReactElement;
  const router = createBrowserRouter([{ path: "*", element: <Page /> }]);
  render(<LangProvider><ToastProvider><RouterProvider router={router} /></ToastProvider></LangProvider>);
  return () => decodeURIComponent(window.location.pathname + window.location.search);
}

describe("filters live in the address", () => {
  let list: ReturnType<typeof useAll>;
  function useAll() {
    const [status, setStatus] = useFilter("status", "all", ["draft", "posted"]);
    const [range, setRange] = useRange();
    const [sort, setSort] = useSort("date", "desc");
    return { status, setStatus, range, setRange, sort, setSort, ...useListState() };
  }
  const Page = () => {
    list = useAll();
    return null;
  };

  test("they are read from it, and a value that is not one counts as the usual", () => {
    open(Page, "/x?status=draft&from=2026-01-01&sort=total&page=3&q=ali");
    expect(list).toMatchObject({ status: "draft", range: { from: "2026-01-01", to: "" }, sort: { key: "total", dir: "asc" }, page: 3, query: "ali" });
    act(() => window.history.replaceState(null, "", "/x"));
  });
  test("an unknown value", () => {
    open(Page, "/x?status=nonsense&page=-4");
    expect(list).toMatchObject({ status: "all", page: 1, sort: { key: "date", dir: "desc" } });
  });
  test("another tab starts with its own order", async () => {
    const Tabs = () => {
      const [, setTab] = useFilter("tab", "a", ["a", "b"]);
      const [sort] = useSort("date", "desc");
      return <button type="button" onClick={() => setTab("b")}>{sort.key}</button>;
    };
    const address = open(Tabs, "/x?sort=total&q=ali");
    expect(screen.getByRole("button").textContent).toBe("total");
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(address()).toBe("/x?q=ali&tab=b"));
    expect(screen.getByRole("button").textContent).toBe("date");
  });
  test("changes of one press are written together, and start at the first page", async () => {
    const address = open(Page, "/x?page=3&kind=sales");
    act(() => {
      list.setStatus("posted");
      list.setRange({ from: "", to: "2026-02-01" });
      list.setSort(() => ({ key: "total", dir: "desc" }));
    });
    await waitFor(() => expect(address()).toBe("/x?kind=sales&status=posted&to=2026-02-01&sort=-total"));
    act(() => list.setPage(2));
    await waitFor(() => expect(list.page).toBe(2));
    expect(list.status).toBe("posted");
    act(() => {
      list.setStatus("all");
      list.setRange({ from: "", to: "" });
      list.setSort(() => ({ key: "date", dir: "desc" }));
    });
    await waitFor(() => expect(address()).toBe("/x?kind=sales")); // the usual values are not written
  });
  test("the way back opens the list as it was left, and only that list", () => {
    open(Page, "/x?kind=sales&status=draft&page=2");
    expect(listAsLeft("/x")).toBe("/x?kind=sales&status=draft&page=2");
    expect(listAsLeft("/x?kind=sales")).toBe("/x?kind=sales&status=draft&page=2");
    expect(listAsLeft("/x?kind=purchases")).toBe("/x?kind=purchases");
    expect(listAsLeft("/y")).toBe("/y");
  });
});

interface Row {
  id: string;
  no: string;
  date: string;
  status: string;
  total: string;
}
const ROWS: Row[] = [
  { id: "3", no: "INV-3", date: "2026-03-01", status: "draft", total: "10.10" },
  { id: "2", no: "INV-2", date: "2026-02-01", status: "posted", total: "99.00" },
  { id: "1", no: "INV-1", date: "2026-01-01", status: "draft", total: "20.20" },
];

function List() {
  const { t } = useI18n();
  const [rows, setRows] = useState(ROWS);
  const columns: Column<Row>[] = [
    { key: "no", header: "No", cell: (r) => r.no },
    { key: "date", header: "Date", cell: (r) => r.date },
    { key: "status", header: "Status", cell: (r) => r.status },
    { key: "total", header: "Total", cell: (r) => r.total },
    { key: "notes", header: "Notes", extra: true, cell: () => "a note" },
  ];
  return (
    <DataTable
      label="Invoices" columns={columns} rows={rows} rowKey={(r) => r.id} total={rows.length} page={1} onPage={() => {}} status="ready" forbidden={false}
      retry={() => setRows((now) => now.map((r) => (r.id === "1" ? { ...r, status: "posted" } : r)))} filtered={false} onClear={() => {}} empty={{ title: "", body: "" }}
      bulk={draftBulk<Row>(t, "/sales/invoices/", { post: true, remove: false }, { can: (r) => r.status === "draft", name: (r) => r.no, amount: (r) => r.total, order: (r) => r.date })}
    />
  );
}

describe("several rows at once", () => {
  test("drafts only, the oldest first, and a refusal does not stop the others", async () => {
    signIn();
    const calls = serve((c) => (c.path.includes("/3/") ? [400, { detail: "Not enough stock." }] : [200, {}]));
    open(List, "/sales");
    expect(screen.queryByLabelText("Choose INV-2")).toBeNull();
    fireEvent.click(screen.getByLabelText("Choose every draft on this page"));
    const bar = screen.getByRole("region", { name: "Chosen rows" });
    expect(bar.textContent).toContain("2 chosen");
    expect(bar.textContent).toContain("30.30");
    fireEvent.click(within(bar).getByText("Post"));
    expect(calls).toHaveLength(0); // it asks first
    const dialog = document.querySelector("dialog")!;
    fireEvent.click(within(dialog).getByText("Post"));
    await waitFor(() => expect(dialog.textContent).toContain("Refused: 1"));
    expect(calls.map((c) => c.path)).toEqual(["/sales/invoices/1/post/", "/sales/invoices/3/post/"]);
    expect(dialog.textContent).toContain("INV-3");
    expect(dialog.textContent).toContain("Not enough stock.");
    expect(dialog.textContent).not.toContain("INV-1");
  });
});

test("the user chooses the columns, and they stay chosen", () => {
  open(List, "/sales");
  const headers = () => screen.getAllByRole("columnheader").map((h) => h.textContent).filter(Boolean);
  expect(headers()).toEqual(["No", "Date", "Status", "Total"]);
  fireEvent.click(screen.getByText("Columns"));
  fireEvent.click(screen.getByLabelText("Notes"));
  fireEvent.click(screen.getByLabelText("Date"));
  expect(headers()).toEqual(["No", "Status", "Total", "Notes"]);
  expect((screen.getByLabelText("No") as HTMLInputElement).disabled).toBe(true);
  expect(Object.keys(localStorage).some((k) => k.startsWith("wethaq.columns:/sales"))).toBe(true);
});
