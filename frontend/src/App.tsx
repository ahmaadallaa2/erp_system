import { Fragment, lazy, Suspense, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { createBrowserRouter, createRoutesFromElements, Navigate, Outlet, Route, useParams } from "react-router";
import { RouterProvider } from "react-router/dom"; // the one that can draw a page at once, for the way from the login page
import { ErrorPage } from "./components/ErrorPage";
import { NoAccessPage } from "./components/NoAccessPage";
import { ToastProvider } from "./components/ui/Toast";
import { canOpen, hasNoCompany, runsSystem, worksWithoutCompany } from "./lib/access";
import { api } from "./lib/api";
import { LangProvider } from "./lib/i18n";
import { getSession, updateSession, useSession, type Session, type SessionUser } from "./lib/session";
import { ForgotPage } from "./pages/login/ForgotPage";
import { LoginPage } from "./pages/login/LoginPage";
import { ResetPage } from "./pages/login/ResetPage";
import { PublicStage } from "./pages/login/PublicStage";
import { DashboardPage } from "./pages/dashboard/DashboardPage";

/**
 * A page that is downloaded when it is first opened, so the first screen (login, dashboard) stays fast. The router keeps
 * the page before it on the screen until then, because the one Suspense is above every page (Root).
 */
const later = <P extends object>(load: () => Promise<ComponentType<P>>) => lazy(async () => ({ default: await load() }));
const LandingPage = later(async () => (await import("./pages/landing/LandingPage")).LandingPage);
const AskWethaqPage = later(async () => (await import("./pages/ask-wethaq/AskWethaqPage")).AskWethaqPage);
const SalesPage = later(async () => (await import("./pages/sales/SalesPage")).SalesPage);
const PurchasesPage = later(async () => (await import("./pages/purchases/PurchasesPage")).PurchasesPage);
const InvoiceFormPage = later(async () => (await import("./pages/invoices/InvoiceFormPage")).InvoiceFormPage);
const InvoicePage = later(async () => (await import("./pages/invoices/InvoicePage")).InvoicePage);
const AccountsPage = later(async () => (await import("./pages/accounts/AccountsPage")).AccountsPage);
const EntryPage = later(async () => (await import("./pages/journal/EntryPage")).EntryPage);
const JournalPage = later(async () => (await import("./pages/journal/JournalPage")).JournalPage);
const ProfilePage = later(async () => (await import("./pages/profile/ProfilePage")).ProfilePage);
const PaymentFormPage = later(async () => (await import("./pages/payments/PaymentFormPage")).PaymentFormPage);
const PaymentPage = later(async () => (await import("./pages/payments/PaymentPage")).PaymentPage);
const PaymentsPage = later(async () => (await import("./pages/payments/PaymentsPage")).PaymentsPage);
const StockFormPage = later(async () => (await import("./pages/stock/StockFormPage")).StockFormPage);
const StockPage = later(async () => (await import("./pages/stock/StockPage")).StockPage);
const InventoryPage = later(async () => (await import("./pages/inventory/InventoryPage")).InventoryPage);
const AccountingPage = later(async () => (await import("./pages/accounting/AccountingPage")).AccountingPage);
const PartnersPage = later(async () => (await import("./pages/partners/PartnersPage")).PartnersPage);
const ProductsPage = later(async () => (await import("./pages/products/ProductsPage")).ProductsPage);
const WarehousesPage = later(async () => (await import("./pages/warehouses/WarehousesPage")).WarehousesPage);
const DecisionFormPage = later(async () => (await import("./pages/decisions/DecisionFormPage")).DecisionFormPage);
const DecisionPage = later(async () => (await import("./pages/decisions/DecisionPage")).DecisionPage);
const DecisionsPage = later(async () => (await import("./pages/decisions/DecisionsPage")).DecisionsPage);
const SettingsPage = later(async () => (await import("./pages/settings/SettingsPage")).SettingsPage);
const SystemPage = later(async () => (await import("./pages/system/SystemPage")).SystemPage);
const CompanyPage = later(async () => (await import("./pages/system/CompanyPage")).CompanyPage);
const ActivityPage = later(async () => (await import("./pages/activity/ActivityPage")).ActivityPage);
const DocumentsPage = later(async () => (await import("./pages/documents/DocumentsPage")).DocumentsPage);
const TracePage = later(async () => (await import("./pages/traces/TracePage")).TracePage);
const TracesPage = later(async () => (await import("./pages/traces/TracesPage")).TracesPage);
const EmployeesPage = later(async () => (await import("./pages/payroll/EmployeesPage")).EmployeesPage);
const EmployeePage = later(async () => (await import("./pages/payroll/EmployeePage")).EmployeePage);
const AdvancesPage = later(async () => (await import("./pages/payroll/AdvancesPage")).AdvancesPage);
const AdvancePage = later(async () => (await import("./pages/payroll/AdvancePage")).AdvancePage);
const PayrollPage = later(async () => (await import("./pages/payroll/PayrollPage")).PayrollPage);
const RunPage = later(async () => (await import("./pages/payroll/RunPage")).RunPage);
const OwnersPage = later(async () => (await import("./pages/owners/OwnersPage")).OwnersPage);
const OwnerPage = later(async () => (await import("./pages/owners/OwnerPage")).OwnerPage);
const MovesPage = later(async () => (await import("./pages/owners/MovesPage")).MovesPage);
const MoveFormPage = later(async () => (await import("./pages/owners/MoveFormPage")).MoveFormPage);
const MovePage = later(async () => (await import("./pages/owners/MovePage")).MovePage);
const ProfitsPage = later(async () => (await import("./pages/owners/ProfitsPage")).ProfitsPage);
const ProfitFormPage = later(async () => (await import("./pages/owners/ProfitFormPage")).ProfitFormPage);
const ProfitPage = later(async () => (await import("./pages/owners/ProfitPage")).ProfitPage);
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
const RepsPage = later(async () => (await import("./pages/reps/RepsPage")).RepsPage);
const SerialsPage = later(async () => (await import("./pages/serials/SerialsPage")).SerialsPage);
const LabelsPage = later(async () => (await import("./pages/labels/LabelsPage")).LabelsPage);
const StockReportsPage = later(async () => (await import("./pages/stock-reports/StockReportsPage")).StockReportsPage);
const BoughtPage = later(async () => (await import("./pages/partners/BoughtPage")).BoughtPage);
const PricesPage = later(async () => (await import("./pages/prices/PricesPage")).PricesPage);
const SalesProfitPage = later(async () => (await import("./pages/profit/SalesProfitPage")).SalesProfitPage);
const VatPage = later(async () => (await import("./pages/vat/VatPage")).VatPage);
const CostCentersPage = later(async () => (await import("./pages/cost-centers/CostCentersPage")).CostCentersPage);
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
  if ((hasNoCompany(session) && !worksWithoutCompany(page)) || !canOpen(session.user, page)) return <NoAccessPage session={session} active={page} />;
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
      <Suspense fallback={null}><Outlet /></Suspense>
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
  const session = useSession();
  if (visitor) return <Navigate to="/welcome" replace />;
  // Whoever runs the system has no dashboard of a company to open.
  if (session && hasNoCompany(session) && runsSystem(session.user)) return <Navigate to="/system" replace />;
  return page("dashboard", (s) => <DashboardPage session={s} />);
}

/** An address that has no page: an old link, or one with a mistake. A visitor starts at the front door. */
function Unknown() {
  const session = useSession();
  return session?.access ? <NoAccessPage session={session} /> : <Navigate to="/" replace />;
}

/** The app's routes. Each page lives in its own folder under src/pages/. */
const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<Root />} errorElement={<ErrorPage />}>
      <Route element={<PublicStage />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPage />} />
        <Route path="/reset-password" element={<ResetPage />} />
      </Route>
      <Route path="/welcome" element={<LandingPage />} />
      <Route path="/" element={<Home />} />
      <Route path="/ask" element={page("assistant", (s) => <AskWethaqPage session={s} />)} />
      <Route path="/ask/documents" element={page("documents", (s) => <DocumentsPage session={s} />)} />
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
      <Route path="/partners/:id/bought" element={page("partners", (s) => <BoughtPage session={s} />)} />
      <Route path="/stock-reports" element={page("stockReports", (s) => <StockReportsPage session={s} />)} />
      <Route path="/serials" element={page("serials", (s) => <SerialsPage session={s} />)} />
      <Route path="/labels" element={page("labels", (s) => <LabelsPage session={s} />)} />
      <Route path="/ageing" element={page("ageing", (s) => <AgeingPage session={s} />)} />
      <Route path="/reps" element={page("reps", (s) => <RepsPage session={s} />)} />
      <Route path="/prices" element={page("prices", (s) => <PricesPage session={s} />)} />
      <Route path="/profit" element={page("profit", (s) => <SalesProfitPage session={s} />)} />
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
      <Route path="/owners" element={page("owners", (s) => <OwnersPage session={s} />)} />
      <Route path="/employees" element={page("employees", (s) => <EmployeesPage session={s} />)} />
      <Route path="/employees/:id" element={page("employees", (s) => <EmployeePage session={s} />)} />
      <Route path="/advances" element={page("advances", (s) => <AdvancesPage session={s} />)} />
      <Route path="/advances/:id" element={page("advances", (s) => <AdvancePage session={s} />)} />
      <Route path="/payroll" element={page("payroll", (s) => <PayrollPage session={s} />)} />
      <Route path="/payroll/:id" element={page("payroll", (s) => <RunPage session={s} />)} />
      <Route path="/owners/movements" element={page("ownerMoves", (s) => <MovesPage session={s} />)} />
      <Route path="/owners/movements/new" element={page("ownerMoves", (s) => <MoveFormPage session={s} />)} />
      <Route path="/owners/movements/:id" element={page("ownerMoves", (s) => <MovePage session={s} />)} />
      <Route path="/owners/movements/:id/edit" element={page("ownerMoves", (s) => <MoveFormPage session={s} />)} />
      <Route path="/owners/distributions" element={page("profitSplit", (s) => <ProfitsPage session={s} />)} />
      <Route path="/owners/distributions/new" element={page("profitSplit", (s) => <ProfitFormPage session={s} />)} />
      <Route path="/owners/distributions/:id" element={page("profitSplit", (s) => <ProfitPage session={s} />)} />
      <Route path="/owners/distributions/:id/edit" element={page("profitSplit", (s) => <ProfitFormPage session={s} />)} />
      <Route path="/owners/:id" element={page("owners", (s) => <OwnerPage session={s} />)} />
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
      <Route path="/cost-centers" element={page("costCenters", (s) => <CostCentersPage session={s} />)} />
      <Route path="/journal" element={page("journal", (s) => <JournalPage session={s} />)} />
      <Route path="/journal/:id" element={page("journal", (s) => <EntryPage session={s} />)} />
      <Route path="/accounts" element={page("accounts", (s) => <AccountsPage session={s} />)} />
      <Route path="/profile" element={page("profile", (s) => <ProfilePage session={s} />)} />
      <Route path="/activity" element={page("activity", (s) => <ActivityPage session={s} />)} />
      <Route path="/settings/:section?" element={page("settings", (s) => <SettingsPage session={s} />)} />
      <Route path="/system/companies/:id" element={page("system", (s) => <CompanyPage session={s} />)} />
      <Route path="/system/:section?" element={page("system", (s) => <SystemPage session={s} />)} />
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
