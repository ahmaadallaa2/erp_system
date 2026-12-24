import type { Lang } from "../../lib/types";
import type { AnswerView, Turn } from "./types";

/* DESIGN FIXTURES, for the dev preview only (/ask?preview=<frame>, import.meta.env.DEV).
   They copy the sample content of the Figma frames (Arabic and English) so each state can be checked
   against its frame. They are never used in production builds and never shown as real company data. */

const MONTHS = {
  ar: ["مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر"],
  en: ["May", "Jun", "Jul", "Aug", "Sep", "Oct"],
};
const OCT_SERIES = [700000, 880000, 760000, 980000, 1100000, 1240000];

function salesOctober(lang: Lang): AnswerView {
  const ar = lang === "ar";
  const points = MONTHS[lang].map((label, i) => ({ label, value: OCT_SERIES[i], highlight: i === OCT_SERIES.length - 1 }));
  return {
    title: ar ? "إجمالي المبيعات" : "Total sales",
    subtitle: ar ? "المبيعات · أكتوبر 2026 · كل الفروع" : "Sales · October 2026 · All branches",
    main: { value: 1240000, format: "currency", delta: { pct: 12.4, vsLabel: ar ? "عن الشهر السابق" : "vs previous month" } },
    stats: [
      { label: ar ? "عدد الفواتير" : "Invoices", value: 128, format: "integer" },
      { label: ar ? "متوسط الفاتورة" : "Average invoice", value: 9687.5, format: "currency" },
    ],
    chart: { kind: "bar", points },
    table: {
      columns: [
        { key: "m", title: ar ? "الشهر" : "Month", width: 160 },
        { key: "n", title: ar ? "عدد الفواتير" : "Invoices", numeric: true, width: 170 },
        { key: "v", title: ar ? "إجمالي المبيعات" : "Total sales", numeric: true, emphasis: true, width: 220 },
        { key: "d", title: ar ? "التغير عن الشهر السابق" : "Change vs previous month", numeric: true, delta: true, width: 234 },
      ],
      rows: [
        [ar ? "أكتوبر 2026" : "October 2026", "128", "1,240,000.00", "+12.4%"],
        [ar ? "سبتمبر 2026" : "September 2026", "117", "1,103,000.00", "+12.6%"],
        [ar ? "أغسطس 2026" : "August 2026", "102", "980,000.00", "+28.9%"],
        [ar ? "يوليو 2026" : "July 2026", "79", "760,000.00", "\u221213.6%"],
        [ar ? "يونيو 2026" : "June 2026", "91", "880,000.00", "+25.7%"],
        [ar ? "مايو 2026" : "May 2026", "73", "700,000.00", "\u2014"],
      ].map(([m, n, v, d]) => ({ m, n, v, d })),
      total: { m: ar ? "الإجمالي" : "Total", n: "590", v: "5,663,000.00", d: "\u2014" },
      highlightRow: 0,
      sortedBy: "m",
    },
    sources: {
      dataSource: ar ? "فواتير المبيعات المرحّلة" : "Posted sales invoices",
      period: ar ? "⁦2026-10-01⁩ إلى ⁦2026-10-31⁩" : "2026-10-01 to 2026-10-31",
      scope: ar ? "الشركة · كل الفروع" : "Company · All branches",
      records: ar ? "128 فاتورة" : "128 invoices",
      filters: ar ? "الفواتير الملغاة مستبعدة" : "Cancelled invoices excluded",
      updatedAt: ar ? "[وقت الخادم]" : "[server time]",
      formulas: [
        ar ? "إجمالي المبيعات = مجموع قيم الفواتير المرحّلة في الفترة" : "Total sales = sum of posted invoice values in the period",
        ar ? "متوسط الفاتورة = إجمالي المبيعات ÷ عدد الفواتير  ⁦(1,240,000.00 ÷ 128 = 9,687.50)⁩" : "Average invoice = total sales ÷ number of invoices  (1,240,000.00 ÷ 128 = 9,687.50)",
        ar ? "التغير = (أكتوبر − سبتمبر) ÷ سبتمبر  ⁦(12.4%)⁩" : "Change = (October − September) ÷ September  (12.4%)",
      ],
      link: { label: ar ? "عرض الفواتير الـ 128 في شاشة المبيعات" : "View the 128 invoices in the Sales screen", href: "/sales" },
      reference: ar ? "[رقم]" : "[number]",
    },
    updatedAt: ar ? "[وقت الخادم]" : "[server time]",
    currency: "SAR",
    suggestions: ar ? ["أكبر 5 عملاء", "قارن بسبتمبر", "من عليه أكبر مبلغ؟"] : ["Top 5 customers", "Compare with September", "Who owes the most?"],
  };
}

/** Frame B: an answered question with two earlier answers below it (newest first). */
function frameB(lang: Lang): Turn[] {
  const ar = lang === "ar";
  return [
    { id: "b1", question: ar ? "كم بلغت مبيعات أكتوبر؟" : "What were October's sales?", status: "done", result: { outcome: "answered", answer: salesOctober(lang) } },
    { id: "b2", question: ar ? "كم بلغت مبيعات سبتمبر؟" : "What were September's sales?", status: "done", summary: ar ? "1,103,000.00 ر.س" : "1,103,000.00 SAR" },
    { id: "b3", question: ar ? "أكبر 5 عملاء هذا العام" : "Top 5 customers this year", status: "done", summary: ar ? "5 صفوف" : "5 rows" },
  ];
}


/** Frame C: the agent asks which "Ahmed" was meant. */
function frameC(lang: Lang): Turn[] {
  const ar = lang === "ar";
  const city = ar ? "[المدينة]" : "[City]";
  return [{
    id: "c1", question: ar ? "كم يدين لنا أحمد؟" : "How much does Ahmed owe us?", status: "done",
    result: {
      outcome: "clarification",
      prompt: ar ? "وجدت أكثر من نتيجة باسم «أحمد». أيّها تقصد؟" : "I found more than one match for \u201cAhmed\u201d. Which one do you mean?",
      candidates: [
        { id: "p1", label: ar ? "أحمد علي" : "Ahmed Ali", meta: (ar ? "عميل · " : "Customer · ") + city },
        { id: "p2", label: ar ? "أحمد علي للتجارة" : "Ahmed Ali Trading", meta: (ar ? "عميل · " : "Customer · ") + city },
        { id: "p3", label: ar ? "أحمد صالح" : "Ahmed Saleh", meta: (ar ? "مورّد · " : "Supplier · ") + city },
      ],
    },
  }];
}

/** Frame D: the answer is being prepared. */
function frameD(lang: Lang): Turn[] {
  return [{ id: "d1", question: lang === "ar" ? "كم بلغت مبيعات أكتوبر؟" : "What were October's sales?", status: "loading" }];
}

/** Frame E: no tool can answer. */
function frameE(lang: Lang): Turn[] {
  const ar = lang === "ar";
  return [{
    id: "e1", question: ar ? "[سؤال لا يستطيع وثاق الإجابة عنه]" : "[A question Wethaq cannot answer]", status: "done",
    result: {
      outcome: "not_available",
      suggestions: ar ? ["إجمالي مبيعات هذا الشهر", "من عليه أكبر مبلغ؟", "ما الأصناف الناقصة في المخزون؟"] : ["Total sales this month", "Who owes the most?", "Which items are low?"],
    },
  }];
}

/** Frame F: a write request is refused. */
function frameF(lang: Lang): Turn[] {
  const ar = lang === "ar";
  return [{
    id: "f1", question: ar ? "احذف الفاتورة [رقم]" : "Delete invoice [number]", status: "done",
    result: {
      outcome: "refused",
      message: ar ? "اسأل وثاق للقراءة فقط. لإنشاء فاتورة أو تعديلها أو إلغائها، استخدم شاشة المبيعات." : "Ask Wethaq is read-only. To create, edit or cancel an invoice, use the Sales screen.",
      action: { label: ar ? "اذهب إلى المبيعات" : "Go to Sales", href: "/sales" },
    },
  }];
}

/** Frame G: the request failed. */
function frameG(lang: Lang): Turn[] {
  const ar = lang === "ar";
  return [{ id: "g1", question: ar ? "كم بلغت مبيعات أكتوبر؟" : "What were October's sales?", status: "done", result: { outcome: "failed", reference: ar ? "[رقم]" : "[number]" } }];
}

/** Frame I: frame B with the table open. */
function frameI(lang: Lang): Turn[] {
  const turns = frameB(lang);
  const first = turns[0];
  if (first.result?.outcome === "answered") first.result = { outcome: "answered", answer: { ...first.result.answer, defaultView: "table" } };
  return turns;
}

/** Frame J: frame B with the sources panel open and no earlier answers. */
function frameJ(lang: Lang): Turn[] {
  const first = frameB(lang)[0];
  if (first.result?.outcome === "answered") first.result = { outcome: "answered", answer: { ...first.result.answer, defaultSourcesOpen: true } };
  return [first];
}

/** Frame K: the tools ran but January 2026 has no posted invoices. */
function frameK(lang: Lang): Turn[] {
  const ar = lang === "ar";
  return [{
    id: "k1", question: ar ? "كم بلغت مبيعات يناير 2026؟" : "What were January 2026's sales?", status: "done",
    result: {
      outcome: "answered",
      answer: {
        title: ar ? "إجمالي المبيعات" : "Total sales",
        subtitle: ar ? "المبيعات · يناير 2026 · كل الفروع" : "Sales · January 2026 · All branches",
        stats: [],
        table: { columns: [], rows: [] },
        empty: {
          message: ar
            ? "لم نجد فواتير مرحّلة في هذه الفترة، لذلك لا يوجد رقم لعرضه. جرّب فترة أخرى من الأسئلة التالية:"
            : "We found no posted invoices in this period, so there is no number to show. Try another period from these questions:",
        },
        suggestions: ar ? ["مبيعات هذا الشهر", "مبيعات هذا العام", "كم بلغت مبيعات أكتوبر؟"] : ["Sales this month", "Sales this year", "What were October's sales?"],
      },
    },
  }];
}

/** Frame L: an answer whose number went down (July), with the same earlier answers as frame B. */
function frameL(lang: Lang): Turn[] {
  const ar = lang === "ar";
  const turns = frameB(lang);
  const first = turns[0];
  if (first.result?.outcome !== "answered") return turns;
  const base = first.result.answer;
  first.question = ar ? "كم بلغت مبيعات يوليو؟" : "What were July's sales?";
  first.result = {
    outcome: "answered",
    answer: {
      ...base,
      subtitle: ar ? "المبيعات · يوليو 2026 · كل الفروع" : "Sales · July 2026 · All branches",
      main: { value: 760000, format: "currency", delta: { pct: -13.6, vsLabel: ar ? "عن الشهر السابق" : "vs previous month" } },
      stats: [
        { label: ar ? "عدد الفواتير" : "Invoices", value: 79, format: "integer" },
        { label: ar ? "متوسط الفاتورة" : "Average invoice", value: 9620.25, format: "currency" },
      ],
      chart: base.chart && { kind: "bar", points: base.chart.points.map((p, i) => ({ ...p, highlight: i === 2 })) },
      table: { ...base.table, highlightRow: 3 },
    },
  };
  return turns;
}

/** Frame O: still loading after a while. */
function frameO(lang: Lang): Turn[] {
  return [{ id: "o1", question: lang === "ar" ? "كم بلغت مبيعات أكتوبر؟" : "What were October's sales?", status: "loading", slow: true }];
}

/** Frame N rules on a real answer: a three-line question and a number too wide for 40px. */
function frameN(lang: Lang): Turn[] {
  const ar = lang === "ar";
  const first = frameB(lang)[0];
  if (first.result?.outcome !== "answered") return [first];
  first.question = ar
    ? "كم بلغت مبيعات فرع الرياض ومبيعات فرع جدة معًا خلال الربع الأخير من هذا العام، وكم كانت نسبة الفرق بينهما مقارنة بنفس الفترة من العام الماضي، مع استبعاد الفواتير الملغاة؟"
    : "What were the combined sales of the Riyadh and Jeddah branches in the last quarter of this year, and what was the difference between them compared with the same period last year, excluding cancelled invoices?";
  first.result = { outcome: "answered", answer: { ...first.result.answer, main: { value: 12345678901, format: "currency", delta: { pct: 12.4, vsLabel: ar ? "عن الشهر السابق" : "vs previous month" } } } };
  return [first];
}

export const PREVIEW_FRAMES: Record<string, (lang: Lang) => Turn[]> = {
  B: frameB,
  C: frameC,
  D: frameD,
  E: frameE,
  F: frameF,
  G: frameG,
  I: frameI,
  J: frameJ,
  K: frameK,
  L: frameL,
  O: frameO,
  N: frameN,
};
