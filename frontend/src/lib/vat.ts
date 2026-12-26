import { loadContext } from "./context";
import { useRemote } from "./useRemote";

export type TaxCategory = "S" | "Z" | "E";
/** Why a product has no VAT, by the codes of ZATCA. */
export const TAX_REASONS: Record<"Z" | "E", string[]> = {
  Z: ["VATEX-SA-32", "VATEX-SA-33", "VATEX-SA-35", "VATEX-SA-36", "VATEX-SA-EDU", "VATEX-SA-HEA"],
  E: ["VATEX-SA-29", "VATEX-SA-29-7", "VATEX-SA-30"],
};
export const TAX_CATEGORIES: TaxCategory[] = ["S", "Z", "E"];

export interface Vat {
  registered: boolean;
  /** Percent, as decimal text. */
  rate: string;
}
const NONE: Vat = { registered: false, rate: "0" };

const load = async (): Promise<Vat> => {
  const { company } = await loadContext();
  return { registered: company?.vat_registered ?? false, rate: company?.vat_rate ?? "0" };
};

/** Whether the company charges VAT, and how much. Not registered until the answer arrives. */
export const useVat = (): Vat => useRemote<Vat>(load, NONE).data;
