import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { NoAccessPage } from "./components/NoAccessPage";
import { canOpen, hasNoCompany } from "./lib/access";
import { LangProvider } from "./lib/i18n";
import { getSession, type Session } from "./lib/session";
import { LoginPage } from "./pages/login/LoginPage";
import { DashboardPage } from "./pages/dashboard/DashboardPage";
import { AskWethaqPage } from "./pages/ask-wethaq/AskWethaqPage";
import { SalesPage } from "./pages/sales/SalesPage";
import { PurchasesPage } from "./pages/purchases/PurchasesPage";
import { InventoryPage } from "./pages/inventory/InventoryPage";
import { AccountingPage } from "./pages/accounting/AccountingPage";

/**
 * Renders its page only for a signed-in user whose roles open it; otherwise the login page or a "no access" page.
 * `page` is the sidebar id of the page (lib/access.ts).
 */
function Protected({ page, children }: { page: string; children: (session: Session) => ReactNode }) {
  const session = getSession();
  if (!session?.access) return <Navigate to="/login" replace />;
  if (hasNoCompany(session) || !canOpen(session.user, page)) return <NoAccessPage session={session} active={page} />;
  return <>{children(session)}</>;
}

/** The app's routes. Each page lives in its own folder under src/pages/. */
export default function App() {
  return (
    <LangProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<Protected page="dashboard">{(s) => <DashboardPage session={s} />}</Protected>} />
          <Route path="/ask" element={<Protected page="assistant">{(s) => <AskWethaqPage session={s} />}</Protected>} />
          <Route path="/sales" element={<Protected page="sales">{(s) => <SalesPage session={s} />}</Protected>} />
          <Route path="/purchases" element={<Protected page="purchases">{(s) => <PurchasesPage session={s} />}</Protected>} />
          <Route path="/inventory" element={<Protected page="inventory">{(s) => <InventoryPage session={s} />}</Protected>} />
          <Route path="/accounting" element={<Protected page="accounting">{(s) => <AccountingPage session={s} />}</Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </LangProvider>
  );
}
