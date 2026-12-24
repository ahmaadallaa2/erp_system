import { Navigate, useNavigate, useParams } from "react-router";
import { TabList, tabPanelId } from "../../components/TabList";
import { PageShell } from "../../components/ui/PageShell";
import { can } from "../../lib/access";
import { useI18n } from "../../lib/i18n";
import type { Session, SessionUser } from "../../lib/session";
import { BranchesPanel } from "./BranchesPanel";
import { CategoriesPanel } from "./CategoriesPanel";
import { CompanyPanel } from "./CompanyPanel";
import { UsersPanel } from "./UsersPanel";

const SECTIONS = ["users", "branches", "company", "categories"] as const;
type Section = (typeof SECTIONS)[number];

/** The sections a user may open; one of the permissions is enough. */
const NEEDS: Record<Section, string[]> = {
  users: ["users.user.manage"],
  // Everyone reads the branches of their scope to fill in documents; the page is for whoever runs or reviews the company.
  branches: ["core.branch.edit", "core.company.view"],
  company: ["core.company.view"],
  categories: ["inventory.category.edit", "core.company.view"],
};

const sectionsOf = (user: SessionUser | undefined) => SECTIONS.filter((s) => NEEDS[s].some((action) => can(user, action)));

export function SettingsPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const sections = sectionsOf(session.user);
  const params = useParams();
  const section = sections.find((s) => s === params.section);
  if (!section) return <Navigate to={"/settings/" + sections[0]} replace />;

  return (
    <PageShell session={session} active="settings" title={t("nav.settings")}>
      <p className="sales-intro__sub">{t("settings.sub")}</p>
      <div className="sales-tabs sales-tabs--first">
        <TabList id="settings" label={t("nav.settings")} tabs={sections.map((id) => ({ id, label: t("settings.tab." + id) }))} value={section} onChange={(id) => navigate("/settings/" + id, { replace: true })} />
      </div>
      <div role="tabpanel" id={tabPanelId("settings")} aria-labelledby={"settings-tab-" + section}>
        {section === "users" && <UsersPanel session={session} />}
        {section === "branches" && <BranchesPanel session={session} />}
        {section === "company" && <CompanyPanel session={session} />}
        {section === "categories" && <CategoriesPanel session={session} />}
      </div>
    </PageShell>
  );
}
