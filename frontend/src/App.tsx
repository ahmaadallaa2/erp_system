import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { LangProvider } from "./lib/i18n";
import { getSession, type Session } from "./lib/session";
import { LoginPage } from "./pages/login/LoginPage";
import { DashboardPage } from "./pages/dashboard/DashboardPage";
import { AskWethaqPage } from "./pages/ask-wethaq/AskWethaqPage";
import { SalesPage } from "./pages/sales/SalesPage";
import { PurchasesPage } from "./pages/purchases/PurchasesPage";
import { InventoryPage } from "./pages/inventory/InventoryPage";
import { AccountingPage } from "./pages/accounting/AccountingPage";

/** Renders its page only for a signed-in user; otherwise sends them to the login page. */
function Protected({ children }: { children: (session: Session) => ReactNode }) {
  const session = getSession();
  if (!session?.access) return <Navigate to="/login" replace />;
  return <>{children(session)}</>;
}

/** The app's routes. Each page lives in its own folder under src/pages/. */
export default function App() {
  return (
    <LangProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<Protected>{(s) => <DashboardPage session={s} />}</Protected>} />
          <Route path="/ask" element={<Protected>{(s) => <AskWethaqPage session={s} />}</Protected>} />
          <Route path="/sales" element={<Protected>{(s) => <SalesPage session={s} />}</Protected>} />
          <Route path="/purchases" element={<Protected>{(s) => <PurchasesPage session={s} />}</Protected>} />
          <Route path="/inventory" element={<Protected>{(s) => <InventoryPage session={s} />}</Protected>} />
          <Route path="/accounting" element={<Protected>{(s) => <AccountingPage session={s} />}</Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </LangProvider>
  );
}
