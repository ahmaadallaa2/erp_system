import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import ProtectedRoute from "./app/routes/ProtectedRoute";
import LandingPage from "./pages/LandingPage";
import AuthPage from "./pages/AuthPage";
import WorkspacePage from "./pages/WorkspacePage";

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Public Marketing & Product Experience */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<AuthPage initialMode="login" />} />
        <Route path="/signup" element={<AuthPage initialMode="signup" />} />

        {/* Authenticated Wethaq ERP Workspace */}
        <Route element={<ProtectedRoute />}>
          <Route path="/app" element={<WorkspacePage />} />
          <Route path="/dashboard" element={<WorkspacePage />} />
          <Route path="/partners" element={<WorkspacePage />} />
          <Route path="/products" element={<WorkspacePage />} />
          <Route path="/warehouses" element={<WorkspacePage />} />
          <Route path="/stock-transactions" element={<WorkspacePage />} />
          <Route path="/stock-balances" element={<WorkspacePage />} />
          <Route path="/stock-movements" element={<WorkspacePage />} />
          <Route path="/product-movements" element={<WorkspacePage />} />
          <Route path="/warehouse-balances" element={<WorkspacePage />} />
          <Route path="/purchase-invoices" element={<WorkspacePage />} />
          <Route path="/purchase-invoices/new" element={<WorkspacePage />} />
          <Route path="/purchase-invoices/:id" element={<WorkspacePage />} />
          <Route path="/sales-invoices" element={<WorkspacePage />} />
          <Route path="/sales-invoices/new" element={<WorkspacePage />} />
          <Route path="/sales-invoices/:id" element={<WorkspacePage />} />
          <Route path="/payments" element={<WorkspacePage />} />
          <Route path="/general-ledger" element={<WorkspacePage />} />
          <Route path="/accounting/journal-entries/:id" element={<WorkspacePage />} />
          <Route path="/ai-assistant" element={<WorkspacePage />} />
          <Route
            element={
              <ProtectedRoute allowedRoles={["system_admin", "company_admin"]} />
            }
          >
            <Route path="/users" element={<WorkspacePage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
