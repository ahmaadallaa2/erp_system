import { useRef } from "react";
import { useI18n } from "../../lib/i18n";
import { CloseIcon, SearchIcon } from "../../pages/invoices/components/icons";

export function SearchBox({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <label className="sales-search">
      <SearchIcon />
      <input ref={ref} type="search" value={value} placeholder={label} aria-label={label} dir="auto" onChange={(e) => onChange(e.target.value)} />
      {value && (
        <button type="button" className="sales-search__clear" aria-label={t("sales.search.clear")} onClick={() => { onChange(""); ref.current?.focus(); }}>
          <CloseIcon />
        </button>
      )}
    </label>
  );
}
