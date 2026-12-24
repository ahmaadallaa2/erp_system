import { useI18n } from "../../../lib/i18n";
import iconChevLeft from "../assets/icon-chevleft.svg";
import iconInventory from "../assets/icon-inventory.svg";
import iconSales from "../assets/icon-sales.svg";
import iconWallet from "../assets/icon-wallet.svg";

/** Example questions by topic. The text lives in the dictionary as askpage.q.<group><n>. */
const GROUPS = [
  { id: "sales", icon: iconSales },
  { id: "dues", icon: iconWallet },
  { id: "stock", icon: iconInventory },
] as const;
const QUESTIONS_PER_GROUP = 3;

/** Clicking an example fills the question box (it does not send), so the person can edit it first. */
export function ExampleGroups({ onPick }: { onPick: (question: string) => void }) {
  const { t } = useI18n();
  return (
    <section className="ask-examples" aria-labelledby="ask-examples-title">
      <h2 className="ask-examples__title" id="ask-examples-title">{t("askpage.tryAsking")}</h2>
      <div className="ask-examples__grid">
        {GROUPS.map((g) => (
          <section className="ask-group" key={g.id} aria-labelledby={`ask-group-${g.id}`}>
            <header className="ask-group__head">
              <span className="ask-group__tile">
                <img src={g.icon} width={20} height={20} alt="" />
              </span>
              <h3 id={`ask-group-${g.id}`}>{t(`askpage.g.${g.id}`)}</h3>
            </header>
            <ul className="ask-group__list">
              {Array.from({ length: QUESTIONS_PER_GROUP }, (_, i) => {
                const text = t(`askpage.q.${g.id}${i + 1}`);
                return (
                  <li key={i}>
                    <button type="button" className="ask-question" onClick={() => onPick(text)}>
                      <span>{text}</span>
                      <img className="ask-question__chev" src={iconChevLeft} width={16} height={16} alt="" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}
