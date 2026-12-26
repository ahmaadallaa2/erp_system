import { Fragment, lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { createBrowserRouter, createRoutesFromElements, Navigate, Outlet, Route, useParams } from "react-router";
import { RouterProvider } from "react-router/dom"; // the one that can draw a page at once, for the way from the login page
import { NoAccessPage } from "./components/NoAccessPage";
import { ToastProvider } from "./components/ui/Toast";
import { canOpen, hasNoCompany } from "./lib/access";
import { api } from "./lib/api";
import { LangProvider } from "./lib/i18n";
import { getSession, updateSession, useSession, type Session, type SessionUser } from "./lib/session";
import { LoginPage } from "./pages/login/LoginPage";
import { PublicStage } from "./pages/welcome/PublicStage";
import { WelcomePage } from "./pages/welcome/WelcomePage";
import { DashboardPage } from "./pages/dashboard/DashboardPage";
import { AskWethaqPage } from "./pages/ask-wethaq/AskWethaqPage";
import { SalesPage } from "./pages/sales/SalesPage";
import { PurchasesPage } from "./pages/purchases/PurchasesPage";
import { InvoiceFormPage } from "./pages/invoices/InvoiceFormPage";
import { InvoicePage } from "./pages/invoices/InvoicePage";
import { AccountsPage } from "./pages/accounts/AccountsPage";
import { EntryPage } from "./pages/journal/EntryPage";
import { JournalPage } from "./pages/journal/JournalPage";
import { ProfilePage } from "./pages/profile/ProfilePage";
import { PaymentFormPage } from "./pages/payments/PaymentFormPage";
import { PaymentPage } from "./pages/payments/PaymentPage";
import { PaymentsPage } from "./pages/payments/PaymentsPage";
import { StockFormPage } from "./pages/stock/StockFormPage";
import { StockPage } from "./pages/stock/StockPage";
import { InventoryPage } from "./pages/inventory/InventoryPage";
import { AccountingPage } from "./pages/accounting/AccountingPage";
import { PartnersPage } from "./pages/partners/PartnersPage";
import { ProductsPage } from "./pages/products/ProductsPage";
import { WarehousesPage } from "./pages/warehouses/WarehousesPage";
import { DecisionFormPage } from "./pages/decisions/DecisionFormPage";
import { DecisionPage } from "./pages/decisions/DecisionPage";
import { DecisionsPage } from "./pages/decisions/DecisionsPage";
import { SettingsPage } from "./pages/settings/SettingsPage";
import { TracePage } from "./pages/traces/TracePage";
import { TracesPage } from "./pages/traces/TracesPage";

/**
 * A page that is downloaded when it is first opened, so the pages everyone opens stay fast. The router keeps the page
 * before it on the screen until then.
 */
function later<P extends object>(load: () => Promise<ComponentType<P>>) {
  const Page = lazy(async () => ({ default: await load() }));
  return (props: P) => <Suspense fallback={null}><Page {...props} /></Suspense>;
}
const TransfersPage = later(async () => (await import("./pages/transfers/TransfersPage")).TransfersPage);
const TransferFormPage = later(async () => (await import("./pages/transfers/TransferFormPage")).TransferFormPage);
const TransferPage = later(async () => (await import("./pages/transfers/TransferPage")).TransferPage);
const ExpensesPage = later(async () => (await import("./pages/expenses/ExpensesPage")).ExpensesPage);
const ExpenseFormPage = later(async () => (await import("./pages/expenses/ExpenseFormPage")).ExpenseFormPage);
const ExpensePage = later(async () => (await import("./pages/expenses/ExpensePage")).ExpensePage);
const EntryFormPage = later(async () => (await import("./pages/journal/EntryFormPage")).EntryFormPage);
const CountsPage = later(async () => (await import("./pages/counts/CountsPage")).CountsPage);
const CountPage = later(async () => (await import("./pages/counts/CountPage")).CountPage);
const StatementPage = later(async () => (await import("./pages/statement/StatementPage")).StatementPage);
const AgeingPage = later(async () => (await import("./pages/statement/AgeingPage")).AgeingPage);
const VatPage = later(async () => (await import("./pages/vat/VatPage")).VatPage);
const ReturnsPage = later(async () => (await import("./pages/returns/ReturnsPage")).ReturnsPage);
const ReturnFormPage = later(async () => (await import("./pages/returns/ReturnFormPage")).ReturnFormPage);
const ReturnPage = later(async () => (await import("./pages/returns/ReturnPage")).ReturnPage);
const EInvoicesPage = later(async () => (await import("./pages/zatca/EInvoicesPage")).EInvoicesPage);
const OrdersPage = later(async () => (await import("./pages/orders/OrdersPage")).OrdersPage);
const OrderPage = later(async () => (await import("./pages/orders/OrderPage")).OrderPage);
const OrderFormPage = later(async () => (await import("./pages/orders/OrderFormPage")).OrderFormPage);
const ImportPage = later(async () => (await import("./pages/import/ImportPage")).ImportPage);
const ClosingPage = later(async () => (await import("./pages/closing/ClosingPage")).ClosingPage);

/**
 * Renders its page only for a signed-in user whose permissions open it; otherwise the login page or a "no access" page.
 * `page` is the sidebar id of the page (lib/access.ts).
 */
function Protected({ page, children }: { page: string; children: (session: Session) => ReactNode }) {
  const session = useSession();
  if (!session?.access) return <Navigate to="/login" replace />;
  if (hasNoCompany(session) || !canOpen(session.user, page)) return <NoAccessPage session={session} active={page} />;
  return <>{children(session)}</>;
}

/** Reads the permissions again when the app opens, so a change of role shows without signing in again. */
function Root() {
  const signedIn = useSession() !== null;
  useEffect(() => {
    if (!signedIn) return;
    api.get<SessionUser>("/auth/me/").then(
      (user) => updateSession({ user }),
      () => {} // the saved permissions stay; every endpoint checks again anyway
    );
  }, [signedIn]);
  return (
    <ToastProvider>
      <Outlet />
    </ToastProvider>
  );
}

/** Starts a page again when it opens another record. */
function Keyed({ page, children }: { page: string; children: ReactNode }) {
  return <Fragment key={page + "/" + (useParams().id ?? "")}>{children}</Fragment>;
}

const page = (id: string, render: (session: Session) => ReactNode) => (
  <Keyed page={id}>
    <Protected page={id}>{render}</Protected>
  </Keyed>
);

/**
 * The address people open first. Who arrives without a session sees the welcome page before the login page.
 * It is decided on arrival only: signing out here, or a session that ends, goes to the login page as everywhere else.
 */
function Home() {
  const [visitor] = useState(() => !getSession());
  return visitor ? <Navigate to="/welcome" replace /> : page("dashboard", (s) => <DashboardPage session={s} />);
}

/** An address that has no page: an old link, or one with a mistake. A visitor starts at the front door. */
function Unknown() {
  const session = useSession();
  return session?.access ? <NoAccessPage session={session} /> : <Navigate to="/" replace />;
}

/** The app's routes. Each page lives in its own folder under src/pages/. */
const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<Root />}>
      <Route element={<PublicStage />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/welcome" element={<WelcomePage />} />
      </Route>
      <Route path="/" element={<Home />} />
      <Route path="/ask" element={page("assistant", (s) => <AskWethaqPage session={s} />)} />
      <Route path="/ask/log" element={page("traces", (s) => <TracesPage session={s} />)} />
      <Route path="/ask/log/:id" element={page("traces", (s) => <TracePage session={s} />)} />
      <Route path="/sales" element={page("sales", (s) => <SalesPage session={s} />)} />
      <Route path="/purchases" element={page("purchases", (s) => <PurchasesPage session={s} />)} />
      <Route path="/inventory" element={page("inventory", (s) => <InventoryPage session={s} />)} />
      {(["sales", "purchases"] as const).flatMap((kind) => [
        <Route key={kind + "-new"} path={`/${kind}/new`} element={page(kind, (s) => <InvoiceFormPage session={s} kind={kind} />)} />,
        <Route key={kind + "-one"} path={`/${kind}/:id`} element={page(kind, (s) => <InvoicePage session={s} kind={kind} />)} />,
        <Route key={kind + "-edit"} path={`/${kind}/:id/edit`} element={page(kind, (s) => <InvoiceFormPage session={s} kind={kind} />)} />,
      ])}
      <Route path="/inventory/transactions/new" element={page("inventory", (s) => <StockFormPage session={s} />)} />
      <Route path="/inventory/transactions/:id" element={page("inventory", (s) => <StockPage session={s} />)} />
      <Route path="/inventory/transactions/:id/edit" element={page("inventory", (s) => <StockFormPage session={s} />)} />
      <Route path="/transfers" element={page("transfers", (s) => <TransfersPage session={s} />)} />
      <Route path="/transfers/new" element={page("transfers", (s) => <TransferFormPage session={s} />)} />
      <Route path="/transfers/:id" element={page("transfers", (s) => <TransferPage session={s} />)} />
      <Route path="/expenses" element={page("expenses", (s) => <ExpensesPage session={s} />)} />
      <Route path="/expenses/new" element={page("expenses", (s) => <ExpenseFormPage session={s} />)} />
      <Route path="/expenses/:id" element={page("expenses", (s) => <ExpensePage session={s} />)} />
      <Route path="/expenses/:id/edit" element={page("expenses", (s) => <ExpenseFormPage session={s} />)} />
      <Route path="/journal/new" element={page("journal", (s) => <EntryFormPage session={s} />)} />
      <Route path="/journal/:id/edit" element={page("journal", (s) => <EntryFormPage session={s} />)} />
      <Route path="/stock-counts" element={page("counts", (s) => <CountsPage session={s} />)} />
      <Route path="/stock-counts/:id" element={page("counts", (s) => <CountPage session={s} />)} />
      <Route path="/partners/:id/statement" element={page("partners", (s) => <StatementPage session={s} />)} />
      <Route path="/ageing" element={page("ageing", (s) => <AgeingPage session={s} />)} />
      <Route path="/vat" element={page("vat", (s) => <VatPage session={s} />)} />
      <Route path="/orders" element={page("orders", (s) => <OrdersPage session={s} />)} />
      <Route path="/orders/new" element={page("orders", (s) => <OrderFormPage session={s} />)} />
      <Route path="/orders/:id" element={page("orders", (s) => <OrderPage session={s} />)} />
      <Route path="/orders/:id/edit" element={page("orders", (s) => <OrderFormPage session={s} />)} />
      <Route path="/returns" element={page("returns", (s) => <ReturnsPage session={s} />)} />
      <Route path="/returns/new" element={page("returns", (s) => <ReturnFormPage session={s} />)} />
      <Route path="/returns/:id" element={page("returns", (s) => <ReturnPage session={s} />)} />
      <Route path="/returns/:id/edit" element={page("returns", (s) => <ReturnFormPage session={s} />)} />
      <Route path="/e-invoices" element={page("einvoices", (s) => <EInvoicesPage session={s} />)} />
      <Route path="/import" element={page("import", (s) => <ImportPage session={s} />)} />
      <Route path="/closing" element={page("closing", (s) => <ClosingPage session={s} />)} />
      <Route path="/payments" element={page("payments", (s) => <PaymentsPage session={s} />)} />
      <Route path="/payments/new" element={page("payments", (s) => <PaymentFormPage session={s} />)} />
      <Route path="/payments/:id" element={page("payments", (s) => <PaymentPage session={s} />)} />
      <Route path="/payments/:id/edit" element={page("payments", (s) => <PaymentFormPage session={s} />)} />
      <Route path="/decisions" element={page("decisions", (s) => <DecisionsPage session={s} />)} />
      <Route path="/decisions/new" element={page("decisions", (s) => <DecisionFormPage session={s} />)} />
      <Route path="/decisions/:id" element={page("decisions", (s) => <DecisionPage session={s} />)} />
      <Route path="/partners" element={page("partners", (s) => <PartnersPage session={s} />)} />
      <Route path="/products" element={page("products", (s) => <ProductsPage session={s} />)} />
      <Route path="/warehouses" element={page("warehouses", (s) => <WarehousesPage session={s} />)} />
      <Route path="/accounting" element={page("accounting", (s) => <AccountingPage session={s} />)} />
      <Route path="/journal" element={page("journal", (s) => <JournalPage session={s} />)} />
      <Route path="/journal/:id" element={page("journal", (s) => <EntryPage session={s} />)} />
      <Route path="/accounts" element={page("accounts", (s) => <AccountsPage session={s} />)} />
      <Route path="/profile" element={page("profile", (s) => <ProfilePage session={s} />)} />
      <Route path="/settings/:section?" element={page("settings", (s) => <SettingsPage session={s} />)} />
      <Route path="*" element={<Unknown />} />
    </Route>
  )
);

export default function App() {
  return (
    <LangProvider>
      <RouterProvider router={router} />
    </LangProvider>
  );
}
