import type { ReactNode } from "react";
import { Link } from "react-router";
import { listAsLeft } from "../../lib/filters";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useTitle } from "../../lib/useTitle";
import { ChevronIcon } from "../../pages/invoices/components/icons";
import "../../pages/invoices/invoices.css";
import { PageTopbar } from "../PageTopbar";
import { Sidebar } from "../Sidebar";
import "./ui.css";

interface Props {
  session: Session;
  /** Sidebar id of the page: its menu item is marked. */
  active: string;
  title: string;
  /** What the browser tab says, when a page has several parts under one title. */
  tabTitle?: string;
  /** The list this page belongs to. It opens as it was left, with its filters and its page. */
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
        <PageTopbar title={title} session={session} />
        <main className="sales-content" id="main-content" tabIndex={-1}>
          {back && (
            <Link className="back-link" to={listAsLeft(back.to)}>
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
