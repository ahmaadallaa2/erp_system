import { Navigate, useNavigate, useParams } from "react-router";
import { TabList, tabPanelId } from "../../components/TabList";
import { PageShell } from "../../components/ui/PageShell";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { AdminsPanel } from "./AdminsPanel";
import { CompaniesPanel } from "./CompaniesPanel";
import { GeneralPanel } from "./GeneralPanel";

const SECTIONS = ["companies", "admins", "general"] as const;

/** What no company sets for itself (ADR-0019). For system administrators, who may have no company of their own. */
export function SystemPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const params = useParams();
  const section = SECTIONS.find((s) => s === params.section);
  if (!section) return <Navigate to="/system/companies" replace />;

  return (
    <PageShell session={session} active="system" title={t("nav.system")} tabTitle={t("sys.tab." + section)}>
      <p className="sales-intro__sub">{t("sys.sub")}</p>
      <div className="sales-tabs sales-tabs--first">
        <TabList id="system" label={t("nav.system")} tabs={SECTIONS.map((id) => ({ id, label: t("sys.tab." + id) }))} value={section} onChange={(id) => navigate("/system/" + id, { replace: true })} />
      </div>
      <div role="tabpanel" id={tabPanelId("system")} aria-labelledby={"system-tab-" + section}>
        {section === "companies" && <CompaniesPanel />}
        {section === "admins" && <AdminsPanel session={session} />}
        {section === "general" && <GeneralPanel session={session} />}
      </div>
    </PageShell>
  );
}
