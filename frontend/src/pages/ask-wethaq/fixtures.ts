import type { Lang } from "../../lib/types";
import type { AskResponse, VizSpec } from "./contract";

/* SAMPLE REPLIES, for the development preview only (/ask?preview=<name>, import.meta.env.DEV). They have the shape of the
   contract and go through the same mapper as a real reply. They are not in a production build, and they are never shown
   as the data of a company: the preview says what it is. */

export interface PreviewTurn {
  question: string;
  /** Without a reply the question is still running. */
  reply?: AskResponse;
  slow?: boolean;
  /** A failure that comes without a reply of the agent. */
  unavailable?: boolean;
}

const RANGE = { start_date: "2026-10-01", end_date: "2026-10-31" };
const YEAR = { start_date: "2026-01-01", end_date: "2026-11-15" };

function base(lang: Lang): AskResponse {
  return {
    turn_id: "00000000-0000-4000-8000-000000000001",
    conversation_id: "00000000-0000-4000-8000-0000000000c0",
    outcome: "answered",
    language: lang,
    answer: null,
    explanation_source: null,
    viz: null,
    clarification: null,
    candidates: [],
    reason_code: null,
    document_count: null,
    provenance: null,
    timings_ms: { total: 23110, llm: 20480, tools: 410 },
  };
}

type Params = Record<string, string | number | { id: string; name: string }>;

function provenance(lang: Lang, tool: string, params: Params, period: { start_date: string; end_date: string } | null, branch: string | null = null) {
  return {
    tools: [{ name: tool, params: { ...(period ?? {}), ...params } }],
    data_source: lang === "ar" ? "فواتير المبيعات المرحّلة" : "Posted sales invoices",
    currency: "SAR",
    timezone: "Asia/Riyadh",
    period,
    scope: { company: lang === "ar" ? "شركة تجريبية" : "Sample company", branch },
    data_as_of: "2026-11-15T09:30:00Z",
  };
}

interface Series {
  mark: VizSpec["mark"];
  intent: VizSpec["intent"];
  title: string;
  x: string;
  y: string;
  format: string;
  rows: [string, string | null][];
  kpis?: VizSpec["kpis"];
}

function viz(lang: Lang, s: Series): VizSpec {
  const unit = s.format === "currency" ? "SAR" : null;
  return {
    version: "1",
    intent: s.intent,
    mark: s.mark,
    language: lang,
    direction: lang === "ar" ? "rtl" : "ltr",
    title: s.title,
    x: { field: "label", type: s.intent === "trend" ? "temporal" : "nominal", title: s.x },
    y: { field: "value", type: "quantitative", format: s.format, unit, title: s.y },
    kpis: s.kpis ?? [],
    table: {
      columns: [{ field: "label", title: s.x }, { field: "value", title: s.y, format: s.format }],
      rows: s.rows.map(([label, value]) => ({ label, value })),
    },
    source: { tool_call_seq: 1 },
  };
}

const MONTHS = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];

export const PREVIEWS: Record<string, (lang: Lang) => PreviewTurn[]> = {
  /** One figure with its change, and two beside it. */
  kpi: (lang) => {
    const ar = lang === "ar";
    return [{
      question: ar ? "كم بلغت مبيعات أكتوبر؟" : "What were October's sales?",
      reply: {
        ...base(lang),
        answer: ar
          ? "بلغت المبيعات المرحّلة في أكتوبر 1,240,000.00 ر.س من 128 فاتورة. هذا أعلى من سبتمبر بنسبة 12.4%."
          : "Posted sales in October were 1,240,000.00 SAR from 128 invoices. That is 12.4% above September.",
        explanation_source: "llm",
        document_count: 128,
        viz: {
          ...viz(lang, { mark: "kpi", intent: "kpi", title: ar ? "مبيعات أكتوبر 2026" : "Sales, October 2026", x: ar ? "البند" : "Item", y: ar ? "القيمة" : "Value", format: "currency", rows: [[ar ? "إجمالي المبيعات" : "Total sales", "1240000.00"], [ar ? "متوسط الفاتورة" : "Average invoice", "9687.50"]] }),
          x: null,
          y: null,
          kpis: [
            { label: ar ? "إجمالي المبيعات" : "Total sales", value: "1240000.00", format: "currency", unit: "SAR", delta: { pct: "12.4", polarity: "up_good", label: ar ? "عن الشهر السابق" : "vs previous month" } },
            { label: ar ? "عدد الفواتير" : "Invoices", value: "128", format: "integer" },
            { label: ar ? "متوسط الفاتورة" : "Average invoice", value: "9687.50", format: "currency", unit: "SAR" },
          ],
        },
        provenance: provenance(lang, "sales_summary", { metric: "revenue", group_by: "none" }, RANGE),
      },
    }];
  },
  /** A few categories: upright bars, with an earlier answer below. */
  bar: (lang) => {
    const ar = lang === "ar";
    return [
      {
        question: ar ? "مبيعات كل فرع في أكتوبر" : "Sales by branch in October",
        reply: {
          ...base(lang),
          answer: ar ? "حقق فرع الرياض أعلى مبيعات في أكتوبر، يليه فرع جدة ثم فرع الدمام." : "Riyadh had the highest sales in October, followed by Jeddah and Dammam.",
          explanation_source: "template",
          document_count: 128,
          viz: viz(lang, { mark: "bar", intent: "composition", title: ar ? "المبيعات حسب الفرع" : "Sales by branch", x: ar ? "الفرع" : "Branch", y: ar ? "الإيراد" : "Revenue", format: "currency", rows: ar ? [["الرياض", "640000.00"], ["جدة", "410000.00"], ["الدمام", "190000.00"]] : [["Riyadh", "640000.00"], ["Jeddah", "410000.00"], ["Dammam", "190000.00"]] }),
          provenance: provenance(lang, "sales_summary", { metric: "revenue", group_by: "branch" }, RANGE),
        },
      },
      ...PREVIEWS.kpi(lang),
    ];
  },
  /** Many categories with long names: bars that lie down. */
  ranked: (lang) => {
    const ar = lang === "ar";
    const names = ar
      ? ["مؤسسة النور للتجارة والمقاولات العامة", "شركة الأفق للأجهزة", "أسواق الواحة", "مجموعة البيت الحديث للأثاث والديكور", "مركز الخليج", "شركة المدار", "دار السلام للتوريدات", "مؤسسة الريان", "الشركة الوطنية للصيانة", "محلات الصفا"]
      : ["Al Noor Trading and General Contracting Est.", "Ofoq Appliances", "Al Waha Markets", "Modern Home Furniture and Decor Group", "Gulf Centre", "Al Madar Co.", "Dar Al Salam Supplies", "Al Rayyan Est.", "National Maintenance Company", "Al Safa Stores"];
    return [{
      question: ar ? "أكبر 10 عملاء في الرياض هذا العام" : "Top 10 customers in Riyadh this year",
      reply: {
        ...base(lang),
        answer: ar ? "أكبر عميل هذا العام هو مؤسسة النور للتجارة والمقاولات العامة." : "The largest customer this year is Al Noor Trading and General Contracting Est.",
        explanation_source: "llm",
        document_count: 812,
        viz: viz(lang, { mark: "bar", intent: "comparison", title: ar ? "أكبر 10 عملاء" : "Top 10 customers", x: ar ? "العميل" : "Customer", y: ar ? "الإيراد" : "Revenue", format: "currency", rows: names.map((n, i) => [n, (940000 - i * 83500.25).toFixed(2)]) }),
        provenance: provenance(lang, "sales_summary", { metric: "revenue", group_by: "customer", top_n: 10, product_id: { id: "00000000-0000-4000-8000-0000000000p1", name: "Split AC 18000 BTU" } }, YEAR, ar ? "الرياض" : "Riyadh"),
      },
    }];
  },
  /** A trend with months below zero and one month without a value. */
  line: (lang) => {
    const ar = lang === "ar";
    const values = ["82000.00", "61500.00", "-18250.00", "-42000.00", "12000.00", "55000.00", null, "91000.00", "78000.00", "104500.00", "36000.00"];
    return [{
      question: ar ? "صافي الربح شهريًا هذا العام" : "Net profit by month this year",
      reply: {
        ...base(lang),
        answer: ar ? "سجّل شهرا مارس وأبريل خسارة، وكان أكتوبر أعلى الشهور ربحًا." : "March and April show a loss, and October had the highest profit.",
        explanation_source: "llm",
        viz: viz(lang, { mark: "line", intent: "trend", title: ar ? "صافي الربح الشهري" : "Monthly net profit", x: ar ? "الشهر" : "Month", y: ar ? "صافي الربح" : "Net profit", format: "currency", rows: MONTHS.map((m, i) => [m, values[i]]) }),
        provenance: { ...provenance(lang, "income_statement", {}, YEAR), data_source: ar ? "القيود المرحّلة" : "Posted journal entries" },
      },
    }];
  },
  /** Bars below the baseline. */
  negative: (lang) => {
    const ar = lang === "ar";
    return [{
      question: ar ? "صافي الربح في آخر 3 شهور" : "Net profit in the last 3 months",
      reply: {
        ...base(lang),
        viz: viz(lang, { mark: "bar", intent: "trend", title: ar ? "صافي الربح" : "Net profit", x: ar ? "الشهر" : "Month", y: ar ? "صافي الربح" : "Net profit", format: "currency", rows: [["2026-08", "24500.00"], ["2026-09", "-61000.00"], ["2026-10", "-8200.50"]] }),
        provenance: provenance(lang, "income_statement", {}, { start_date: "2026-08-01", end_date: "2026-10-31" }),
      },
    }];
  },
  /** A table only, in quantities, as they are now. */
  table: (lang) => {
    const ar = lang === "ar";
    return [{
      question: ar ? "ما الأصناف الناقصة في المخزون؟" : "Which items are low?",
      reply: {
        ...base(lang),
        viz: {
          ...viz(lang, { mark: "table", intent: "table", title: ar ? "أصناف وصلت إلى حد الطلب" : "Items at or below the reorder point", x: "", y: "", format: "quantity", rows: [] }),
          x: null,
          y: null,
          table: {
            columns: [
              { field: "warehouse", title: ar ? "المخزن" : "Warehouse" },
              { field: "product", title: ar ? "الصنف" : "Product" },
              { field: "quantity", title: ar ? "الكمية" : "Quantity", format: "quantity" },
              { field: "reorder_point", title: ar ? "حد الطلب" : "Reorder point", format: "quantity" },
              { field: "estimated_value", title: ar ? "القيمة التقديرية" : "Estimated value", format: "currency" },
            ],
            rows: [
              { warehouse: "Riyadh Main", product: "Split AC 18000 BTU", quantity: "4.00", reorder_point: "12.00", estimated_value: "7400.00" },
              { warehouse: "Jeddah Main", product: "Arctiva Blender 1000 W", quantity: "0.00", reorder_point: "8.00", estimated_value: null },
            ],
          },
        },
        provenance: { ...provenance(lang, "warehouse_balances", {}, null), tools: [{ name: "warehouse_balances", params: { low_stock: true } }], data_source: ar ? "أرصدة المخزون" : "Stock balances" },
      },
    }];
  },
  /** The tools ran and the period has no documents. */
  empty: (lang) => {
    const ar = lang === "ar";
    return [{
      question: ar ? "كم بلغت مبيعات يناير 2030؟" : "What were January 2030's sales?",
      reply: {
        ...base(lang),
        document_count: 0,
        viz: viz(lang, { mark: "kpi", intent: "kpi", title: ar ? "المبيعات" : "Sales", x: ar ? "البند" : "Item", y: ar ? "القيمة" : "Value", format: "currency", rows: [], kpis: [{ label: ar ? "إجمالي المبيعات" : "Total sales", value: "0.00", format: "currency", unit: "SAR" }] }),
        provenance: provenance(lang, "sales_summary", { metric: "revenue", group_by: "none" }, { start_date: "2030-01-01", end_date: "2030-01-31" }),
      },
    }];
  },
  clarification: (lang) => {
    const ar = lang === "ar";
    return [{
      question: ar ? "كم يدين لنا أحمد؟" : "How much does Ahmed owe us?",
      reply: {
        ...base(lang),
        outcome: "clarification",
        reason_code: "entity_ambiguous",
        clarification: ar ? "وجدت أكثر من نتيجة باسم «أحمد». أيّها تقصد؟" : "I found more than one match for “Ahmed”. Which one do you mean?",
        candidates: [
          { id: "c1", type: "customer", code: "CUST-00014", name: ar ? "أحمد علي" : "Ahmed Ali", is_active: true },
          { id: "c2", type: "customer", code: "CUST-00102", name: ar ? "أحمد علي للتجارة" : "Ahmed Ali Trading", is_active: false },
          { id: "c3", type: "supplier", code: "SUPP-00031", name: ar ? "أحمد صالح" : "Ahmed Saleh", is_active: true },
        ],
      },
    }];
  },
  period: (lang) => [{
    question: lang === "ar" ? "كم المبيعات؟" : "How much are sales?",
    reply: { ...base(lang), outcome: "clarification", reason_code: "missing_period", clarification: lang === "ar" ? "عن أي فترة تسأل؟ مثال: هذا الشهر." : "Which period do you mean? For example, this month." },
  }],
  not_available: (lang) => [{ question: lang === "ar" ? "ما هامش ربح كل صنف؟" : "What is the margin of each product?", reply: { ...base(lang), outcome: "not_available", reason_code: "out_of_scope" } }],
  refused: (lang) => [{ question: lang === "ar" ? "احذف آخر فاتورة" : "Delete the last invoice", reply: { ...base(lang), outcome: "refused", reason_code: "write_request" } }],
  permission: (lang) => [{ question: lang === "ar" ? "ما صافي الربح هذا الشهر؟" : "What is this month's net profit?", reply: { ...base(lang), outcome: "refused", reason_code: "permission_denied" } }],
  failed: (lang) => [{ question: lang === "ar" ? "كم بلغت مبيعات أكتوبر؟" : "What were October's sales?", reply: { ...base(lang), outcome: "failed", reason_code: "llm_unavailable" } }],
  unavailable: (lang) => [{ question: lang === "ar" ? "كم بلغت مبيعات أكتوبر؟" : "What were October's sales?", unavailable: true }],
  loading: (lang) => [{ question: lang === "ar" ? "كم بلغت مبيعات أكتوبر؟" : "What were October's sales?" }],
  slow: (lang) => [{ question: lang === "ar" ? "كم بلغت مبيعات أكتوبر؟" : "What were October's sales?", slow: true }],
};
