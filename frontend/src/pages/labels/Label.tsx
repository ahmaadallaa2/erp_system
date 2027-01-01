import { code128 } from "../../lib/barcode";
import { decimalText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Goods, Options } from "./label";
import "./labels.css";

/** One label, in its real size. */
export function Label({ goods, price, company, options }: { goods: Goods; price: bigint; company: string; options: Options }) {
  const { t } = useI18n();
  const has = (part: Options["parts"][number]) => options.parts.includes(part);
  const code = has("barcode") ? code128(goods.code) : null;
  const lines = options.parts.filter((p) => p !== "barcode").length;
  // The text takes what the bars leave, and is never larger than what is easy to read.
  const size = Math.min(4, (options.height - 2.4) / (lines * 1.35 + (code ? 2.6 : 0)));
  return (
    <div className="label" style={{ inlineSize: `${options.width}mm`, blockSize: `${options.height}mm`, fontSize: `${size.toFixed(2)}mm` }}>
      {has("company") && <p dir="auto">{company}</p>}
      {has("name") && <p className="label__name" dir="auto"><bdi>{goods.name}</bdi>{goods.other && !has("price") && <> / <bdi>{goods.unit}</bdi></>}</p>}
      {has("code") && <p className="num" dir="ltr">{goods.sku}</p>}
      {code && (
        <svg className="label__bars" viewBox={`0 0 ${code.width} 10`} preserveAspectRatio="none" shapeRendering="crispEdges" role="img" aria-label={goods.code}>
          {code.bars.map(([at, width]) => <rect key={at} x={at} y="0" width={width} height="10" />)}
        </svg>
      )}
      {has("digits") && <p className="label__digits num" dir="ltr">{goods.code}</p>}
      {has("price") && <p className="label__price"><span className="num">{decimalText(price)}</span> {currencyLabel(t)}</p>}
      {has("price") && goods.other && <p className="label__unit"><bdi>{goods.unit}</bdi></p>}
    </div>
  );
}
