import type { ApiError } from "./api";
import type { TFn } from "./types";

/*
 * The backend answers some rules in English and some in Arabic, whatever the page language is. The ones a person can
 * meet are translated here, by pattern; `{1}`, `{2}` in the dictionary are the parts the pattern caught.
 */
const KNOWN: [RegExp, string][] = [
  // Django REST framework
  [/^This field (is required|may not be null|may not be blank|cannot be blank|cannot be null)\.$/, "srv.required"],
  [/^Enter a valid email address\.$/, "srv.email"],
  [/^Enter a valid URL\.$/, "srv.url"],
  [/^A valid (number|integer) is required\.$/, "srv.number"],
  [/^Date has wrong format/, "srv.date"],
  [/^Ensure this (?:field|value) has (?:no more than|at most) (\d+) characters/, "srv.maxLength"],
  [/^Ensure that there are no more than (\d+) digits/, "srv.maxDigits"],
  [/^Ensure that there are no more than 2 decimal places/, "srv.decimals"],
  [/^Ensure this value is greater than or equal to/, "srv.positive"],
  [/^Invalid pk|object does not exist/, "srv.missing"],
  [/^This sales rep belongs to another branch/, "srv.rep.branch"],
  [/^This sales rep is closed/, "srv.rep.closed"],
  [/^A sales rep with this name/, "srv.rep.name"],
  [/^This user is already a sales rep/, "srv.rep.user"],
  [/^This sales rep is on documents/, "srv.rep.used"],
  [/^There is a target for this month/, "srv.target.twice"],
  [/^A company with this name already exists/, "srv.company.name"],
  [/already exists\.?$/, "srv.exists"],
  [/^User does not have permission|^You do not have permission/, "srv.forbidden"],
  [/does not have access to this branch|outside the user's branch access/, "srv.otherBranch"],
  [/^Request was throttled\. Expected available in (\d+) second/, "srv.throttled"],
  // Passwords
  [/^This password is too short\. It must contain at least (\d+)/, "srv.pw.short"],
  [/^This password is too common/, "srv.pw.common"],
  [/^This password is entirely numeric/, "srv.pw.numeric"],
  [/^The password is too similar/, "srv.pw.similar"],
  [/^The current password is not correct/, "srv.pw.current"],
  // Users, branches, categories
  [/deactivate your own account/, "srv.user.self"],
  [/cannot assign the system_admin type/, "srv.user.systemAdmin"],
  [/^مدير الفرع يجب/, "srv.user.managerBranch"],
  [/^Branch must belong/, "srv.user.branch"],
  [/^Only a system administrator can change/, "srv.company.legal"],
  [/^You cannot take the administration away/, "srv.user.selfSystem"],
  // System administration
  [/^The currency cannot change after/, "sys.currency.fixed"],
  [/^The last day must not be before/, "srv.year.order"],
  [/^Another financial year has some of these days/, "srv.year.shared"],
  [/^The next number must be (\d+) or higher/, "srv.number.taken"],
  [/category still has products/, "srv.category.products"],
  [/category still has subcategories/, "srv.category.children"],
  [/لا يمكن أن يكون التصنيف/, "srv.category.loop"],
  // Documents
  [/^Select a branch/, "srv.branchRequired"],
  [/^Selected warehouse belongs to another branch/, "srv.warehouseBranch"],
  [/^Insufficient stock for product '\[[^\]]*\] (.+)'(?: in source warehouse)?\. Available: ([\d.]+), Required: ([\d.]+)/, "srv.stock"],
  [/^Cannot post an empty/, "srv.empty"],
  [/^The credit limit of '(.+)' would be exceeded\. Limit: ([\d.]+), Owed: (-?[\d.]+), Invoice: ([\d.]+)/, "srv.creditLimit"],
  [/^The due date is before/, "credit.due.before"],
  [/^The accounting period is closed until ([\d-]+)/, "srv.closed"],
  [/^A day in the future cannot be closed/, "close.future"],
  [/^One of the two warehouses must be in your branch/, "srv.transferBranch"],
  [/changed meanwhile\. Read it again/, "srv.changed"],
  [/total must be greater than zero|بإجمالي صفر/, "srv.zeroTotal"],
  [/^Warehouse is required to post/, "srv.warehouseRequired"],
  [/^Shipping and clearance cannot be negative/, "srv.landed.negative"],
  [/^Shipping and clearance cannot be allocated/, "srv.landed.noValue"],
  [/^Landed-cost rounding difference ([-\d.]+) exceeds the limit ([\d.]+)\.$/, "srv.landed.limit"],
  [/^Account (\d+) \(Purchase Expenses\) is missing or not postable/, "srv.landed.account"],
  [/^Only draft|^يمكن ترحيل|can only be added to draft|to a non-draft/, "srv.notDraft"],
  [/is already cancelled|^Only posted/, "srv.notPosted"],
  [/^الخدمات لا تنشئ/, "srv.service"],
  [/^يجب أن تكون الكمية/, "srv.quantity"],
  [/^لا يمكن أن يكون سعر الوحدة|^لا يمكن أن تكون تكلفة/, "srv.positive"],
  [/^لا يمكن التحويل إلى نفس المخزن/, "srv.sameWarehouse"],
  [/^This document belongs to an invoice/, "srv.stx.invoice"],
  [/^This document belongs to a stock count/, "srv.stx.count"],
  [/^Enter the counted quantities first/, "srv.cnt.empty"],
  [/^The discount is more than the value of the lines/, "vat.discount.over"],
  // Purchase decisions
  [/^The period starts in the past\. Today is ([\d-]+)\.$/, "srv.dec.past"],
  [/^The period ends before it starts\.$/, "dec.end.before"],
  [/^The period must end within 26 weeks, by ([\d-]+)\.$/, "srv.dec.far"],
  [/^The same product is there twice\.$/, "dec.product.twice"],
  [/^'(.+)' is a service and is not kept in stock\.$/, "srv.dec.service"],
  [/^'(.+)' has no average cost yet/, "srv.dec.cost"],
  [/^The quantities cost ([\d.]+), more than the budget of ([\d.]+)\.$/, "srv.dec.budget"],
  [/^Choose an expense account/, "srv.exp.account"],
  [/^Choose a cash or bank account/, "srv.exp.from"],
  [/^القيد غير متوازن: إجمالي المدين \(([\d.]+)\) لا يساوي إجمالي الدائن \(([\d.]+)\)/, "srv.je.unbalanced"],
  [/^Only ([\d.]+) of '(.+)' can still be returned/, "srv.ret.left"],
  [/^Goods of this invoice were returned/, "srv.ret.cancel"],
  [/^The return is before the date/, "ret.before"],
  [/belongs to a return/, "srv.ret.stock"],
  [/^The tax invoice needs more about '(.+)'/, "srv.zatca.customer"],
  [/^'(.+)' has no VAT, and the invoice must say why/, "srv.zatca.reason"],
  [/^This invoice was issued to ZATCA/, "srv.zatca.cancel"],
  [/^ZATCA could not be reached/, "srv.zatca.down"],
  [/^An invoice was made from this document/, "srv.ord.invoiced"],
  [/^Only (.+) of '(.+)' is left/, "srv.ord.left"],
  // Another request was first
  [/^Somebody else (?:saved the same|deleted or used this) record/, "srv.sameMoment"],
  [/^Row (\d+): this record was deleted/, "srv.row.deleted"],
  [/^This document was deleted/, "srv.deleted"],
  [/^This line was moved/, "srv.line.moved"],
  // Owners
  [/^The document has changed\. Refresh/, "srv.changed"],
  [/^There is an owner with this name/, "srv.own.name"],
  [/^The agreed capital is less/, "srv.own.agreed"],
  [/^Only ([\d.-]+) of the agreed capital is left/, "srv.own.left"],
  [/^This owner has paid in ([\d.]+) of capital/, "srv.own.paid"],
  [/^The account has (-?[\d.]+), which is less/, "srv.own.cash"],
  [/^Part of this capital was paid back/, "srv.own.back"],
  [/percentages add up to/, "own.shares.not100"],
  [/^There are shares that start on this day/, "srv.own.day"],
  [/^Profit until ([\d-]+) was divided already \((.+)\)/, "srv.own.divided"],
  [/^Profit was divided with these shares/, "srv.own.used"],
  [/^Choose a period that is over/, "srv.own.over"],
  [/^No shares are known on ([\d-]+)/, "srv.own.none"],
  [/^The shares changed on ([\d-]+)\. Divide the profit until ([\d-]+) first/, "srv.own.changed"],
  [/^The day of the entry is before the end/, "srv.own.date"],
  [/^Only ([\d.]+) of profit is left/, "srv.own.available"],
  [/^The shares have changed since/, "srv.own.since"],
  [/^This owner has shares or movements/, "srv.own.records"],
  // Files and pictures
  [/^The file is larger than (\d+) MB/, "srv.file.size"],
  [/^Choose a PDF, a picture/, "srv.file.type"],
  [/^The file is damaged/, "srv.file.damaged"],
  [/^A record holds at most (\d+) files/, "srv.file.many"],
  [/^This is not a JPG, PNG or WebP/, "srv.pic.type"],
  [/^The picture is too large/, "srv.pic.large"],
  // Employees and payroll
  [/^The payroll of ([\d-]+) is approved\. Choose a later month/, "srv.sal.used"],
  [/^The payroll of ([\d-]+) is approved for this employee/, "srv.emp.paid"],
  [/^A payroll was approved with this salary/, "srv.sal.stays"],
  [/^The last day is before the first one/, "srv.emp.left"],
  [/^This employee has a payroll or an advance/, "srv.emp.records"],
  [/^Part of this advance was paid back/, "srv.adv.back"],
  [/^Only ([\d.]+) of this advance is left/, "srv.adv.left"],
  [/^This is before the advance was paid/, "srv.adv.before"],
  [/^The instalment is more than the advance/, "srv.adv.instalment"],
  [/^The first instalment is before the advance/, "srv.adv.first"],
  [/^This month has not started yet/, "srv.run.early"],
  [/^This branch has a payroll for this month already/, "srv.run.twice"],
  [/^No employee with a salary worked in this branch/, "srv.run.nobody"],
  [/^(.+): write what the addition or the deduction is for/, "srv.run.noteOf"],
  [/^(.+): the deductions are more than the salary/, "srv.run.below"],
  [/^(.+): only ([\d.]+) of the advances is left/, "srv.run.owes"],
  [/^The salaries were due on ([\d-]+)\./, "srv.run.due"],
  [/^A later payroll took instalments of the same advances/, "srv.run.later"],
  // Import from Excel
  [/^This is not an Excel file/, "srv.imp.type"],
  [/^The file is (?:larger than|too large)/, "srv.imp.size"],
  [/^The first row must hold the titles of the template\. Missing: (.+)\.$/, "srv.imp.titles"],
  [/^The column '(.+)' is there twice/, "srv.imp.titleTwice"],
  [/^The file has more than (\d+) rows/, "srv.imp.rows"],
  [/^The file has no rows/, "srv.imp.empty"],
  [/^Choose one of: (.+)$/, "srv.imp.oneOf"],
  [/^Enter a whole number/, "srv.imp.whole"],
  [/^'(.+)' is already here\. To change it, write its code: (.+)$/, "srv.imp.here"],
  [/^The same value is in row (\d+)/, "srv.imp.twice"],
  [/^There is no unit '(.+)'/, "srv.imp.unit"],
  [/^There is no category '(.+)'/, "srv.imp.category"],
  [/^There is no product with the code '(.+)'/, "srv.imp.code"],
  [/^There is no product named '(.+)'/, "srv.imp.name"],
  [/^More than one product is named '(.+)'/, "srv.imp.names"],
  [/^'(.+)' is a service, and has no stock/, "srv.imp.service"],
  [/^Quantity must be greater than zero/, "srv.quantity"],
  // The document assistant
  [/^Only PDF and DOCX files are allowed/, "srv.doc.type"],
  [/^File size cannot exceed (\d+) MB/, "srv.file.size"],
  [/^No extractable text was found|^PDF text extraction failed/, "srv.doc.noText"],
  [/^I could not find this information in the uploaded document/, "srv.doc.notFound"],
  // Payments
  [/^The refund is more than the balance that can be refunded \(([\d.]+)\)/, "srv.refund"],
  [/^رصيد الحساب المالي \(([-\d.]+)\) لا يكفي لصرف المبلغ المطلوب \(([\d.]+)\)/, "srv.cash"],
  [/^Amount exceeds the payment's unallocated balance \(([\d.]+)\)/, "srv.alloc.payment"],
  [/^Amount exceeds the invoice's outstanding balance \(([\d.]+)\)/, "srv.alloc.invoice"],
  [/^حساب السند يجب/, "srv.cashAccount"],
  [/^يجب أن يكون المبلغ/, "srv.amount"],
  [/^سند القبض يجب/, "srv.receiptCustomer"],
  [/^سند الصرف يجب/, "srv.paymentSupplier"],
];

/** A server message in the page language. One that is not known is shown as it came: a reason in the other language beats none. */
export function serverText(t: TFn, message: string): string {
  for (const [pattern, key] of KNOWN) {
    const m = pattern.exec(message.trim());
    if (m) return t(key, Object.fromEntries(m.slice(1).map((part, i) => [String(i + 1), part ?? ""])));
  }
  return message;
}

/** Why a request failed, in words: the server's reason when it gave one, else what the status means. */
export function errorText(t: TFn, e: unknown): string {
  const error = e as Partial<ApiError> | null;
  const status = error?.status;
  if (status === 403) return t("srv.forbidden");
  if (error?.detail && status !== undefined && status < 500 && status !== 404) return serverText(t, error.detail);
  if (status === 404) return t("srv.gone");
  if (status === undefined) return t("srv.network");
  return t("srv.failed");
}

