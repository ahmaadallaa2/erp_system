import type { ReactNode } from "react";
import { Icon, type IconName } from "../../../components/Icon";

interface Props {
  icon: IconName;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}

export function CardHead({ icon, title, subtitle, action }: Props) {
  return (
    <header className="card__head">
      <div className="card__title">
        <span className="icon-chip">
          <Icon name={icon} />
        </span>
        <div>
          <h2 className="section-title">{title}</h2>
          {subtitle && <p className="section-subtitle">{subtitle}</p>}
        </div>
      </div>
      {action}
    </header>
  );
}
