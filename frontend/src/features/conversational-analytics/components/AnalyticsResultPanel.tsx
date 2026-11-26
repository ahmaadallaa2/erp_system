import type { CSSProperties } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { AnalyticsAskResponse } from "../types/analytics";

const brand = {
  primary: "#0E7C86",
  primaryDark: "#0A5C63",
  accent: "#F0B429",
  surface: "rgba(255, 255, 255, 0.88)",
  ink: "#12313A",
  muted: "#5B7480",
  border: "rgba(14, 124, 134, 0.18)",
  danger: "#B42318",
};

type Props = {
  response: AnalyticsAskResponse | null;
};

function AnalyticsResultPanel({ response }: Props) {
  if (!response) {
    return (
      <div style={emptyPanelStyle}>
        <h3 style={panelTitleStyle}>النتائج والرسوم</h3>
        <p style={mutedStyle}>
          اطرح سؤالاً تشغيلياً — مثل ملخص لوحة التحكم، أفضل العملاء، أرصدة المخازن، أو قائمة الدخل —
          وستظهر هنا المؤشرات والجداول والرسوم المبنية فقط على أدوات التحليل المعتمدة.
        </p>
      </div>
    );
  }

  const viz = response.visualization;

  return (
    <div style={panelStyle}>
      <div style={panelHeaderStyle}>
        <h3 style={panelTitleStyle}>النتائج</h3>
        <span style={statusPillStyle(response.answered)}>{response.status}</span>
      </div>

      <p style={explanationStyle}>{response.explanation}</p>

      {response.explanation_meta?.llm_fallback && (
        <p style={metaNoteStyle}>
          تم استخدام شرح منظم بدون Ollama (الخدمة غير متاحة أو معطّلة).
        </p>
      )}

      {viz?.disclaimer && <p style={disclaimerStyle}>{viz.disclaimer}</p>}

      {viz?.kpis && viz.kpis.length > 0 && (
        <div style={kpiGridStyle}>
          {viz.kpis.map((kpi) => (
            <div key={kpi.key} style={kpiCardStyle}>
              <div style={kpiLabelStyle}>{kpi.label}</div>
              <div style={kpiValueStyle}>{formatValue(kpi.value)}</div>
            </div>
          ))}
        </div>
      )}

      {viz?.chart_type === "bar" && viz.series?.length > 0 && (
        <div style={chartWrapStyle}>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={viz.series}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(18,49,58,0.08)" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="value" fill={brand.primary} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {viz?.chart_type === "line" && viz.series?.length > 0 && (
        <div style={chartWrapStyle}>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={viz.series}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(18,49,58,0.08)" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Line
                type="monotone"
                dataKey="value"
                stroke={brand.primaryDark}
                strokeWidth={2.5}
                dot={{ r: 3, fill: brand.accent }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {viz?.table && viz.table.columns.length > 0 && (
        <div style={tableWrapStyle}>
          <table style={tableStyle}>
            <thead>
              <tr>
                {viz.table.columns.map((column) => (
                  <th key={column} style={thStyle}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {viz.table.rows.slice(0, 40).map((row, index) => (
                <tr key={`row-${index}`}>
                  {row.map((cell, cellIndex) => (
                    <td key={`cell-${index}-${cellIndex}`} style={tdStyle}>
                      {formatValue(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={traceStyle}>
        <div>
          <strong>الأداة:</strong> {response.intent?.tool || "—"}
        </div>
        <div>
          <strong>الزمن:</strong> {response.latency_ms} ms
        </div>
        <div>
          <strong>التأريض:</strong> {String(response.provenance?.no_free_sql ? "أدوات فقط (بدون SQL حر)" : "—")}
        </div>
      </div>
    </div>
  );
}

function formatValue(value: string | number | boolean | null | undefined) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "نعم" : "لا";
  return String(value);
}

function statusPillStyle(answered: boolean): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    padding: "4px 10px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 600,
    background: answered ? "rgba(14,124,134,0.12)" : "rgba(180,35,24,0.1)",
    color: answered ? brand.primaryDark : brand.danger,
  };
}

const panelStyle: CSSProperties = {
  background: brand.surface,
  border: `1px solid ${brand.border}`,
  borderRadius: 18,
  padding: 20,
  minHeight: 420,
  boxShadow: "0 18px 40px rgba(18, 49, 58, 0.06)",
};

const emptyPanelStyle: CSSProperties = {
  ...panelStyle,
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
};

const panelHeaderStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  marginBottom: 12,
};

const panelTitleStyle: CSSProperties = {
  margin: 0,
  color: brand.ink,
  fontSize: 18,
  fontFamily: '"IBM Plex Sans Arabic", "Segoe UI", sans-serif',
};

const explanationStyle: CSSProperties = {
  margin: "0 0 14px",
  color: brand.ink,
  lineHeight: 1.7,
  fontSize: 14,
};

const mutedStyle: CSSProperties = {
  color: brand.muted,
  lineHeight: 1.7,
  fontSize: 14,
};

const metaNoteStyle: CSSProperties = {
  margin: "0 0 12px",
  color: brand.muted,
  fontSize: 12,
};

const disclaimerStyle: CSSProperties = {
  margin: "0 0 12px",
  padding: "10px 12px",
  borderRadius: 12,
  background: "rgba(240, 180, 41, 0.12)",
  color: brand.ink,
  fontSize: 12,
  lineHeight: 1.6,
};

const kpiGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
  gap: 10,
  marginBottom: 16,
};

const kpiCardStyle: CSSProperties = {
  padding: "12px 14px",
  borderRadius: 14,
  background: "linear-gradient(160deg, rgba(14,124,134,0.08), rgba(255,255,255,0.9))",
  border: `1px solid ${brand.border}`,
};

const kpiLabelStyle: CSSProperties = {
  fontSize: 12,
  color: brand.muted,
  marginBottom: 6,
};

const kpiValueStyle: CSSProperties = {
  fontSize: 20,
  fontWeight: 700,
  color: brand.primaryDark,
};

const chartWrapStyle: CSSProperties = {
  width: "100%",
  marginBottom: 16,
  background: "rgba(255,255,255,0.7)",
  borderRadius: 14,
  padding: "8px 4px",
};

const tableWrapStyle: CSSProperties = {
  overflowX: "auto",
  marginBottom: 14,
  borderRadius: 12,
  border: `1px solid ${brand.border}`,
};

const tableStyle: CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: 12,
};

const thStyle: CSSProperties = {
  textAlign: "right",
  padding: "8px 10px",
  background: "rgba(14,124,134,0.08)",
  color: brand.ink,
  whiteSpace: "nowrap",
};

const tdStyle: CSSProperties = {
  textAlign: "right",
  padding: "8px 10px",
  borderTop: `1px solid ${brand.border}`,
  color: brand.ink,
};

const traceStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 14,
  fontSize: 12,
  color: brand.muted,
};

export default AnalyticsResultPanel;
