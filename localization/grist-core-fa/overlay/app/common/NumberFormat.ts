/**
 * Here are the most relevant formats we want to support.
 *   -1234.56     Plain
 *   -1,234.56    Number (with separators)
 *   12.34%       Percent
 *   1.23E3       Scientific
 *   $(1,234.56)  Accounting
 *   (1,234.56)   Financial
 *   -$1,234.56   Currency
 *
 * We implement a button-based UI, using one selector button to choose mode:
 *    none  = NumMode undefined (plain number, no thousand separators)
 *    `$`   = NumMode 'currency'
 *    `,`   = NumMode 'decimal' (plain number, with thousand separators)
 *    `%`   = NumMode 'percent'
 *    `Exp` = NumMode 'scientific'
 * A second toggle button is `(-)` for Sign, to use parentheses rather than "-" for negative
 * numbers. It is Ignored and disabled when mode is 'scientific'.
 */

import { DocumentSettings } from "app/common/DocumentSettings";
import { clamp } from "app/common/gutil";
import { StringUnion } from "app/common/StringUnion";
import { FormatOptions } from "app/common/ValueFormatter";

import * as LocaleCurrency from "locale-currency";

// Options for number formatting.
export const NumMode = StringUnion("currency", "decimal", "percent", "scientific");
export type NumMode = typeof NumMode.type;
export type NumSign = "parens";

export interface NumberFormatOptions extends FormatOptions {
  numMode?: NumMode | null;
  numSign?: NumSign | null;
  decimals?: number | null;      // aka minimum fraction digits
  maxDecimals?: number | null;
  currency?: string | null;
}

/**
 * Iranian currency units that Grist gives a word for rather than a symbol:
 * - "IRR" is the Iranian Rial, whose narrow symbol in the fa data is the Arabic-script
 *   word ریال glued to the number with an invisible mark.
 * - "IRT" is not an ISO 4217 code at all; we use it for the Iranian Toman, which is
 *   unknown to Intl entirely.
 *
 * In Persian cells the word belongs on the LEFT side of the number, separated by a single
 * space. Intl cannot express that in an ltr paragraph, and its fa output puts the word in
 * logical order before the number (which renders on the right in rtl pages). So for these
 * two currencies we format the number on its own and append the label with a space; the
 * cell's direction (see Rtl.css) and the bidirectional algorithm put the word on the left.
 */
export const PERSIAN_CURRENCY_LABELS: Record<string, string> = {
  IRR: "ریال",
  IRT: "تومان",
};

export function getPersianCurrencyLabel(currency?: string | null): string | undefined {
  return currency ? PERSIAN_CURRENCY_LABELS[currency] : undefined;
}

export function getCurrency(options: NumberFormatOptions, docSettings: DocumentSettings): string {
  return options.currency || docSettings.currency || LocaleCurrency.getCurrency(docSettings.locale ?? "en-US");
}

export function buildNumberFormat(options: NumberFormatOptions, docSettings: DocumentSettings): Intl.NumberFormat {
  const currency = getCurrency(options, docSettings);
  const persianLabel = (options.numMode === "currency") ? getPersianCurrencyLabel(currency) : undefined;
  const nfOptions: Intl.NumberFormatOptions = parseNumMode(options.numMode, currency);
  if (persianLabel) {
    // The currency word is appended by the formatter (see PERSIAN_CURRENCY_LABELS), so Intl
    // only has to group the digits. (Kept out of parseNumMode: the number parser relies on
    // parseNumMode's currency style to find the currency symbol it should look for.)
    nfOptions.style = undefined;
    nfOptions.currency = undefined;
    nfOptions.currencyDisplay = undefined;
    nfOptions.useGrouping = true;
  }
  // numSign is implemented outside of Intl.NumberFormat since the latter's similar 'currencySign'
  // option is not well-supported, and doesn't apply to non-currency formats.

  if (options.decimals !== undefined && options.decimals !== null) {
    // Should be at least 0
    nfOptions.minimumFractionDigits = clamp(Number(options.decimals), 0, 20);
  }

  // maximumFractionDigits must not be less than the minimum, so we need to know the minimum
  // implied by numMode.
  const tmp = new Intl.NumberFormat(docSettings.locale, nfOptions).resolvedOptions();

  if (options.maxDecimals !== undefined && options.maxDecimals !== null) {
    // Should be at least 0 and at least minimumFractionDigits.
    nfOptions.maximumFractionDigits = clamp(Number(options.maxDecimals), tmp.minimumFractionDigits || 0, 20);
  } else if (!options.numMode) {
    // For the default format, keep max digits at 10 as we had before.
    nfOptions.maximumFractionDigits = clamp(10, tmp.minimumFractionDigits || 0, 20);
  }

  if (persianLabel &&
      (options.decimals === undefined || options.decimals === null) &&
      (options.maxDecimals === undefined || options.maxDecimals === null)) {
    // Persian currency units are written without fraction digits by default (the fa CLDR data
    // does the same for IRR, and Intl would otherwise fall back to two digits for the
    // unknown IRT).
    nfOptions.minimumFractionDigits = 0;
    nfOptions.maximumFractionDigits = 0;
  }

  return new Intl.NumberFormat(docSettings.locale, nfOptions);
}

// Safari 13 and some other browsers don't support narrowSymbol option:
// https://github.com/mdn/browser-compat-data/issues/8985
// https://caniuse.com/?search=currencyDisplay
const currencyDisplay = (function() {
  try {
    new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol" });
    return "narrowSymbol";
  } catch (err) {
    return "symbol";
  }
})();

export function parseNumMode(numMode?: NumMode | null, currency?: string): Intl.NumberFormatOptions {
  switch (numMode) {
    case "currency": return { style: "currency", currency, currencyDisplay };
    case "decimal": return { useGrouping: true };
    case "percent": return { style: "percent" };
    // TODO 'notation' option (and therefore numMode 'scientific') works on recent Firefox and
    // Chrome, not on Safari or Node 10.
    case "scientific": return { notation: "scientific" } as Intl.NumberFormatOptions;
    default: return { useGrouping: false };
  }
}
