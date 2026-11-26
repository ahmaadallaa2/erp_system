import { type CSSProperties, type FormEvent, useEffect, useState } from "react";
import axios from "axios";
import { askAnalytics, listAnalyticsTools } from "../api/analytics-api";
import AnalyticsResultPanel from "../components/AnalyticsResultPanel";
import type { AnalyticsAskResponse, AnalyticsTool, ChatTurn } from "../types/analytics";

const EXAMPLE_QUESTIONS = [
  "How are sales and stock looking on the dashboard?",
  "Show total posted sales",
  "Top customers by posted sales",
  "Monthly sales trend",
  "Which warehouse products are low stock?",
  "What was net income in Q1 2025?",
  "Forecast next quarter sales",
];

const brand = {
  primary: "#0E7C86",
  primaryDark: "#0A5C63",
  ink: "#12313A",
  muted: "#5B7480",
  border: "rgba(14, 124, 134, 0.18)",
  soft: "rgba(14, 124, 134, 0.08)",
};

function ConversationalAnalyticsPage() {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [latest, setLatest] = useState<AnalyticsAskResponse | null>(null);
  const [history, setHistory] = useState<ChatTurn[]>([]);
  const [tools, setTools] = useState<AnalyticsTool[]>([]);

  useEffect(() => {
    listAnalyticsTools()
      .then(setTools)
      .catch(() => {
        // Catalog is informational; ask still works if this fails.
      });
  }, []);

  async function handleAsk(event?: FormEvent, preset?: string) {
    event?.preventDefault();
    const text = (preset ?? question).trim();
    if (!text || loading) return;

    setLoading(true);
    setError("");
    try {
      const response = await askAnalytics(text);
      setLatest(response);
      setHistory((prev) => [
        {
          id: `${Date.now()}`,
          question: text,
          response,
        },
        ...prev,
      ].slice(0, 12));
      setQuestion("");
    } catch (err) {
      const message = axios.isAxiosError(err)
        ? (err.response?.data?.detail as string) ||
          (err.response?.data?.question as string) ||
          "تعذر تنفيذ سؤال التحليلات."
        : "تعذر تنفيذ سؤال التحليلات.";
      setError(String(message));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={pageStyle}>
      <header style={heroStyle}>
        <div>
          <div style={brandEyebrowStyle}>وثاق · Wethaq</div>
          <h1 style={titleStyle}>تحليلات محادثية</h1>
          <p style={subtitleStyle}>
            اسأل بلغة طبيعية عن بيانات ERP المرحّلة — إجابات مبنية على أدوات قراءة فقط
            (لوحة التحكم، المبيعات، المخزون، التقارير المالية). مسار RAG للمستندات منفصل
            وغير مُحتسب كعمل جديد هنا.
          </p>
        </div>
        <div style={badgeStackStyle}>
          <span style={infoBadgeStyle}>بدون SQL حر</span>
          <span style={infoBadgeStyle}>تأريض عبر الأدوات</span>
          <span style={infoBadgeStyle}>Ollama اختياري</span>
        </div>
      </header>

      <div style={layoutStyle}>
        <section style={chatColumnStyle}>
          <form onSubmit={(event) => handleAsk(event)} style={formStyle}>
            <label htmlFor="analytics-question" style={labelStyle}>
              سؤالك
            </label>
            <textarea
              id="analytics-question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder="مثال: أفضل العملاء حسب المبيعات المرحّلة"
              rows={4}
              style={textareaStyle}
            />
            <div style={actionsStyle}>
              <button type="submit" disabled={loading || !question.trim()} style={primaryButtonStyle}>
                {loading ? "جارٍ التحليل…" : "اسأل"}
              </button>
            </div>
          </form>

          {error && <div style={errorStyle}>{error}</div>}

          <div style={examplesStyle}>
            <div style={sectionLabelStyle}>أمثلة</div>
            <div style={chipsStyle}>
              {EXAMPLE_QUESTIONS.map((example) => (
                <button
                  key={example}
                  type="button"
                  style={chipStyle}
                  onClick={() => handleAsk(undefined, example)}
                  disabled={loading}
                >
                  {example}
                </button>
              ))}
            </div>
          </div>

          {history.length > 0 && (
            <div style={historyStyle}>
              <div style={sectionLabelStyle}>سجل مختصر</div>
              {history.map((turn) => (
                <button
                  key={turn.id}
                  type="button"
                  style={historyItemStyle}
                  onClick={() => setLatest(turn.response)}
                >
                  <div style={historyQStyle}>{turn.question}</div>
                  <div style={historyMetaStyle}>
                    {turn.response.intent?.tool || turn.response.status} · {turn.response.latency_ms} ms
                  </div>
                </button>
              ))}
            </div>
          )}

          {tools.length > 0 && (
            <details style={toolsDetailsStyle}>
              <summary style={sectionLabelStyle}>كتالوج الأدوات ({tools.length})</summary>
              <ul style={toolsListStyle}>
                {tools.map((tool) => (
                  <li key={tool.name}>
                    <strong>{tool.name}</strong>
                    {tool.stretch ? " · stretch" : ""} — {tool.description}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <section>
          <AnalyticsResultPanel response={latest} />
        </section>
      </div>
    </div>
  );
}

const pageStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 20,
};

const heroStyle: CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  gap: 20,
  flexWrap: "wrap",
  padding: "22px 24px",
  borderRadius: 22,
  background:
    "radial-gradient(circle at top right, rgba(240,180,41,0.18), transparent 40%), linear-gradient(135deg, #E7F4F5 0%, #F7FBFC 55%, #EEF6F7 100%)",
  border: `1px solid ${brand.border}`,
};

const brandEyebrowStyle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  letterSpacing: "0.04em",
  color: brand.primaryDark,
  marginBottom: 8,
};

const titleStyle: CSSProperties = {
  margin: 0,
  fontSize: 30,
  color: brand.ink,
  fontFamily: '"IBM Plex Sans Arabic", "Segoe UI", sans-serif',
};

const subtitleStyle: CSSProperties = {
  margin: "10px 0 0",
  maxWidth: 720,
  color: brand.muted,
  lineHeight: 1.7,
  fontSize: 14,
};

const badgeStackStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
  alignItems: "flex-end",
};

const infoBadgeStyle: CSSProperties = {
  padding: "6px 12px",
  borderRadius: 999,
  background: "rgba(255,255,255,0.75)",
  border: `1px solid ${brand.border}`,
  color: brand.primaryDark,
  fontSize: 12,
  fontWeight: 600,
};

const layoutStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
  gap: 18,
};

const chatColumnStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 14,
};

const formStyle: CSSProperties = {
  background: "rgba(255,255,255,0.88)",
  border: `1px solid ${brand.border}`,
  borderRadius: 18,
  padding: 16,
};

const labelStyle: CSSProperties = {
  display: "block",
  marginBottom: 8,
  color: brand.ink,
  fontWeight: 600,
  fontSize: 13,
};

const textareaStyle: CSSProperties = {
  width: "100%",
  resize: "vertical",
  borderRadius: 12,
  border: `1px solid ${brand.border}`,
  padding: 12,
  fontSize: 14,
  fontFamily: "inherit",
  color: brand.ink,
  background: "#fff",
  boxSizing: "border-box",
};

const actionsStyle: CSSProperties = {
  marginTop: 12,
  display: "flex",
  justifyContent: "flex-end",
};

const primaryButtonStyle: CSSProperties = {
  border: "none",
  borderRadius: 12,
  padding: "10px 18px",
  background: brand.primary,
  color: "#fff",
  fontWeight: 700,
  cursor: "pointer",
};

const errorStyle: CSSProperties = {
  padding: 12,
  borderRadius: 12,
  background: "rgba(180,35,24,0.08)",
  color: "#B42318",
  fontSize: 13,
};

const examplesStyle: CSSProperties = {
  background: "rgba(255,255,255,0.7)",
  borderRadius: 16,
  border: `1px solid ${brand.border}`,
  padding: 14,
};

const sectionLabelStyle: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  color: brand.muted,
  marginBottom: 8,
  cursor: "pointer",
};

const chipsStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 8,
};

const chipStyle: CSSProperties = {
  border: `1px solid ${brand.border}`,
  background: brand.soft,
  color: brand.primaryDark,
  borderRadius: 999,
  padding: "7px 11px",
  fontSize: 12,
  cursor: "pointer",
  textAlign: "right",
};

const historyStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
};

const historyItemStyle: CSSProperties = {
  textAlign: "right",
  border: `1px solid ${brand.border}`,
  background: "#fff",
  borderRadius: 12,
  padding: "10px 12px",
  cursor: "pointer",
};

const historyQStyle: CSSProperties = {
  color: brand.ink,
  fontSize: 13,
  marginBottom: 4,
};

const historyMetaStyle: CSSProperties = {
  color: brand.muted,
  fontSize: 11,
};

const toolsDetailsStyle: CSSProperties = {
  background: "rgba(255,255,255,0.65)",
  borderRadius: 14,
  border: `1px solid ${brand.border}`,
  padding: 12,
};

const toolsListStyle: CSSProperties = {
  margin: "8px 0 0",
  paddingInlineStart: 18,
  color: brand.muted,
  fontSize: 12,
  lineHeight: 1.6,
};

export default ConversationalAnalyticsPage;
