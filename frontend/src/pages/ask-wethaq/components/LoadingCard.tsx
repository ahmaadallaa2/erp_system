import { useI18n } from "../../../lib/i18n";

/* Frame D: the answer card's shape in grey while the agent works. Same layout as AnswerCard, so nothing jumps. */
const BARS = [70, 88, 76, 98, 110, 124];

export function LoadingCard({ slow = false }: { slow?: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <section className="answer-card answer-card--loading" aria-hidden="true">
        <div className="answer-lead">
          <span className="skel skel--title" />
          <span className="skel skel--hero" />
          <span className="skel skel--text" />
        </div>
        <div className="answer-body">
          <span className="skel skel--context" />
          <div className="bar-chart bar-chart--skel">
            <div className="bar-chart__plot">
              <span className="bar-chart__base" />
              {BARS.map((h, i) => (
                <div className="bar-chart__slot" key={i}>
                  <span className="bar-chart__bar bar-chart__bar--skel" style={{ blockSize: h + "px" }} />
                </div>
              ))}
            </div>
            <div className="bar-chart__labels" />
          </div>
        </div>
      </section>
      <p className="loading-text" role="status">{t(slow ? "askpage.slow" : "askpage.loading")}</p>
    </>
  );
}
