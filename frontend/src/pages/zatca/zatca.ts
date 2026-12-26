import { api } from "../../lib/api";

export type SendStatus = "waiting" | "accepted" | "warned" | "rejected";
export const SEND_STATUSES: SendStatus[] = ["waiting", "accepted", "warned", "rejected"];

/** A sales invoice or a credit note as it was issued to ZATCA. */
export interface EInvoice {
  id: number;
  number: string;
  kind: "invoice" | "return";
  document: string;
  customer_name: string;
  total_amount: string;
  /** A standard one is cleared by ZATCA first; a simplified one is reported within a day. */
  subtype: "standard" | "simplified";
  counter: number;
  issued_at: string;
  status: SendStatus;
  sent_at: string | null;
  tries: number;
  messages: string[];
}

/** The QR code for the printed sheet; empty when the invoice needs none. */
export interface QrCode {
  qr: string;
  image: string;
  document: EInvoice | null;
}
export const NO_CODE: QrCode = { qr: "", image: "", document: null };

export const DOCUMENTS_PATH = "/zatca/documents/";
export const loadQr = (kind: "invoice" | "return", id: string) => api.get<QrCode>(`/zatca/qr/?kind=${kind}&id=${id}`);
export const sendOne = (id: number) => api.post<EInvoice>(`${DOCUMENTS_PATH}${id}/send/`);

export const ADDRESS = ["street", "building_number", "district", "city", "postal_code"] as const;
export const ENVIRONMENTS = ["simulation", "production", "sandbox"] as const;

/** The e-invoicing unit of the company. Its keys stay on the server. */
export type Unit = Record<(typeof ADDRESS)[number] | "unit_name" | "branch_name" | "industry", string> & {
  environment: (typeof ENVIRONMENTS)[number];
  linked_at: string | null;
  certificate_expires: string | null;
  counter: number;
  missing: string[];
  waiting: number;
  rejected: number;
};
