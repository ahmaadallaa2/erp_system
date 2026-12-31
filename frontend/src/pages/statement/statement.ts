export interface StatementRow {
  date: string;
  entry: string;
  reference: string;
  source: { type: "sales_invoice" | "purchase_invoice" | "payment" | "invoice_return"; id: string } | null;
  description: string;
  debit: string;
  credit: string;
  balance: string;
}

/** The movements of a customer or a supplier. The balance is what a customer owes, or what a supplier is owed. */
export interface Statement {
  /** The user reads one branch, so this is not the whole balance. */
  branch_only: boolean;
  /** What was bought from them is left out: the user does not read purchases. */
  sales_only: boolean;
  opening: string;
  debit: string;
  credit: string;
  closing: string;
  rows: StatementRow[];
}

/** Unpaid invoices by the days since they were due. */
export interface Ages {
  not_due: string;
  d30: string;
  d60: string;
  d90: string;
  older: string;
  total: string;
  unallocated: string;
}

export interface Ageing {
  as_of: string;
  rows: (Ages & { id: string; name: string; code: string; phone: string })[];
  totals: Ages;
}
