/*
 * Decimal text, as the API sends and expects it. Amounts are never computed as floats: a total shown while typing is
 * counted in whole cents, with the rounding of the server (half up), and the saved total always comes from the API.
 */

/** "١٬٢٥٠٫٥" or "1,250.5" as "1250.5": Arabic digits and separators, group separators and spaces removed. */
export function toDecimalText(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/[,٬\s]/g, "");
}

/** True for a plain number that the API can store: up to `whole` digits before the point and two after it. */
export function isDecimal(text: string, whole = 10): boolean {
  return new RegExp(`^\\d{1,${whole}}(\\.\\d{1,2})?$`).test(text);
}

/** "12.5" as 1250n. The text must be a valid decimal. */
export function toCents(text: string): bigint {
  const [whole, part = ""] = text.replace("-", "").split(".");
  const cents = BigInt(whole || "0") * 100n + BigInt((part + "00").slice(0, 2));
  return text.startsWith("-") ? -cents : cents;
}

/** Quantity × price in cents, rounded half up like the server. Null while one of them is not a number yet. */
export function lineCents(quantity: string, price: string): bigint | null {
  if (!isDecimal(quantity) || !isDecimal(price)) return null;
  return (toCents(quantity) * toCents(price) + 50n) / 100n;
}

/** Decimal text for display: "1234.5" as "1,234.50". Works on the text, so no digit is lost. */
export function decimalText(value: string | bigint, digits = 2): string {
  const cents = typeof value === "bigint" ? value : toCents(value);
  const abs = cents < 0n ? -cents : cents;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const part = (abs % 100n).toString().padStart(2, "0");
  return (cents < 0n ? "-" : "") + whole + (digits ? "." + part : part === "00" ? "" : "." + part.replace(/0$/, ""));
}

/** A quantity without needless zeros: "5.00" as "5", "2.50" as "2.5". */
export const quantityText = (value: string): string => decimalText(value, 0);

/** A stored value for an input: "5.00" as "5", "2.50" as "2.5", without group separators. */
export const inputText = (value: string | null | undefined): string => (value ? quantityText(value).replace(/,/g, "") : "");
