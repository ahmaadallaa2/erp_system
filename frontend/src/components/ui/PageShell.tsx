import type { ReactNode } from "react";
import { Link } from "react-router";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useTitle } from "../../lib/useTitle";
import { ChevronIcon } from "../../pages/invoices/components/icons";
import "../../pages/invoices/invoices.css";
import { NavIcon } from "../NavIcon";
import { PageTopbar } from "../PageTopbar";
import { Sidebar } from "../Sidebar";
import "./ui.css";

interface Props {
  session: Session;
  /** Sidebar id of the page: its menu item is marked and its icon shows in the top bar. */
  active: string;
  title: string;
  /** What the browser tab says, when a page has several parts under one title. */
  tabTitle?: string;
  /** The list this page belongs to. */
  back?: { to: string; label: string };
  children: ReactNode;
}

/** The frame of a page: skip link, menu, top bar and content. */
export function PageShell({ session, active, title, tabTitle, back, children }: Props) {
  const { t } = useI18n();

  useTitle(tabTitle ?? title);

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content" onClick={(e) => { e.preventDefault(); document.getElementById("main-content")?.focus(); }}>{t("a11y.skip")}</a>
      <Sidebar session={session} active={active} />
      <div className="main sales-main">
        <PageTopbar title={title} icon={<NavIcon id={active} />} session={session} />
        <main className="sales-content" id="main-content" tabIndex={-1}>
          {back && (
            <Link className="back-link" to={back.to}>
              <span className="back-link__icon"><ChevronIcon /></span>
              {back.label}
            </Link>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
