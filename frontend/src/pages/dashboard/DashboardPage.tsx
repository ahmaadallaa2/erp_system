import { navRoute } from "../../lib/routes";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import type { Filters as FiltersState } from "./lib/types";
import { DEFAULT_FILTERS } from "./lib/constants";
import { computeMetrics } from "./lib/metrics";
import { makeAnswer } from "./lib/answer";
import { Sidebar } from "../../components/Sidebar";
import { Topbar } from "./components/Topbar";
import { Filters } from "./components/Filters";
import { Kpis } from "./components/Kpis";
import { AskCard } from "./components/AskCard";
import { SalesChart } from "./components/SalesChart";
import { FollowUp } from "./components/FollowUp";
import { TrendChart } from "./components/TrendChart";
import { Pnl } from "./components/Pnl";
import { Customers } from "./components/Customers";
import { Inventory } from "./components/Inventory";
import { Mix } from "./components/Mix";
import { Transactions } from "./components/Transactions";
import { Chat } from "./components/Chat";

function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!id || id === "top" || !el) window.scrollTo({ top: 0, behavior: "smooth" });
  else el.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function DashboardPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FiltersState>(DEFAULT_FILTERS);
  const [branch, setBranch] = useState("all");
  const [nav, setNav] = useState("dashboard");

  // Arriving from another page's sidebar: open at the section that was chosen there.
  const location = useLocation();
  useEffect(() => {
    const state = location.state as { navId?: string; scrollTo?: string } | null;
    if (!state?.scrollTo) return;
    if (state.navId) setNav(state.navId);
    // Jump straight to it: no scrolling animation while the page is still loading.
    const timer = window.setTimeout(() => document.getElementById(state.scrollTo ?? "")?.scrollIntoView({ block: "start" }), 0);
    return () => window.clearTimeout(timer);
  }, [location.state]);
  const [chatOpen, setChatOpen] = useState(false);
  const [request, setRequest] = useState<{ text: string } | null>(null);

  const metrics = useMemo(() => computeMetrics(filters), [filters]);

  useEffect(() => {
    document.title = t("topbar.title") + " · Wethaq";
  }, [t]);

  const patchFilters = useCallback((patch: Partial<FiltersState>) => setFilters((f) => ({ ...f, ...patch })), []);
  const toggleSeg = useCallback(
    (seg: string) => setFilters((f) => ({ ...f, seg: f.seg === seg ? "all" : seg })),
    []
  );

  /** The inline "Ask Wethaq" card hands its question to the side chat. */
  const ask = useCallback((text: string) => {
    if (!text.trim()) return;
    setChatOpen(true);
    setRequest({ text });
  }, []);

  const answer = useCallback((q: string) => makeAnswer(q, metrics, filters, t), [metrics, filters, t]);

  return (
    <div className="shell">
      <Sidebar
        session={session}
        active={nav}
        onNavigate={(id, target) => {
          const route = navRoute(id);
          if (route) {
            navigate(route);
            return;
          }
          setNav(id);
          scrollToId(target);
        }}
        onOpenAssistant={() => navigate("/ask")}
      />

      <div className="main">
        <Topbar branch={branch} onBranch={setBranch} />

        <main className="content">
          <Filters filters={filters} onChange={patchFilters} onReset={() => setFilters(DEFAULT_FILTERS)} />
          <Kpis metrics={metrics} />
          <AskCard onAsk={ask} />

          <div className="grid grid--2-1">
            <SalesChart metrics={metrics} />
            <FollowUp metrics={metrics} onGoto={scrollToId} />
          </div>

          <div className="grid grid--2-1">
            <TrendChart metrics={metrics} />
            <Pnl metrics={metrics} filters={filters} />
          </div>

          <div className="grid grid--3">
            <Customers metrics={metrics} />
            <Inventory metrics={metrics} />
            <Mix metrics={metrics} filters={filters} onSeg={toggleSeg} />
          </div>

          <Transactions filters={filters} branch={branch} />

          <footer className="footer">{t("footer.text")}</footer>
        </main>
      </div>

      <Chat open={chatOpen} onOpenChange={setChatOpen} request={request} answer={answer} />
    </div>
  );
}

