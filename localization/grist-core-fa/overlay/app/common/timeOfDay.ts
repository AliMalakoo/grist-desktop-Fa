/**
 * Time of day (ساعت) for the Time column type.
 *
 * A Time value is stored as the number of seconds since midnight, as a plain float. The value
 * is allowed to exceed 24 hours, so a Time column can also hold accumulations such as
 * "26:30" (e.g. the sum of daily hours), and negative values are permitted for the same reason.
 *
 * Unlike Date/DateTime, a Time carries no timezone -- it is a clock reading (or a duration),
 * nothing else. Arithmetic mirrors Grist's dates, measured in minutes rather than days:
 * Time + 60 is one hour later, Time + Time adds two durations, and Time - Time yields the
 * difference in minutes.
 */

import { toLatinDigits, toPersianDigits } from "app/common/jalali";

/** The preset formats offered for a Time column. Any of these renders and parses cleanly. */
export const clockFormatOptions = [
  "HH:mm",
  "HH:mm:ss",
  "H:mm",
  "h:mma",
  "h:mm a",
  "h:mm:ss a",
];

export const DEFAULT_CLOCK_FORMAT = "HH:mm";

const BIDI_CONTROL_RE = /[\u061C\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));

// One number of hours, then optional ":MM", optional ":SS[.fraction]", optional meridiem.
// Hours may exceed 23 (duration arithmetic overflows), but once a meridiem is given the hour
// must be a clock hour. Separators are forgiving: ":", "." and "٫" all work, Persian and
// Arabic-Indic digits are converted before matching.
const TIME_RE = new RegExp(
  "^([+-]?)" +                    // sign
  "(\\d{1,4})" +                  // hours
  "(?:\\s*[:.]\\s*(\\d{1,2})" +   // minutes
  "(?:\\s*[:.]\\s*(\\d{1,2})" +   // seconds
  "(?:\\s*[.,]\\s*(\\d{1,3}))?" + // fractional seconds
  ")?" +
  ")?" +
  "\\s*([aApP]\\.?\\s?[mM]\\.?|ق\\.?ظ|ب\\.?ظ|صبح|عصر)?$",
  "u");

function meridiemOf(marker: string | undefined): "am" | "pm" | undefined {
  if (!marker) { return undefined; }
  const flat = marker.replace(/[.\s]/g, "").toLowerCase();
  if (/^(a|am|قظ|صبح)$/.test(flat)) { return "am"; }
  if (/^(p|pm|بظ|عصر)$/.test(flat)) { return "pm"; }
  return undefined;
}

/**
 * Reads a time of day (or a duration such as "26:30") from a string, returning seconds.
 * Accepts Latin, Arabic-Indic and Persian digits, an optional sign, optional seconds with an
 * optional fraction, and an optional meridiem ("2:30pm", "2:30 ب.ظ", "ق.ظ", ...).
 * Returns undefined when the input is not a time we understand.
 */
export function parseTimeOfDay(input: string): number | undefined {
  if (!input) { return undefined; }
  const text = toLatinDigits(String(input).replace(BIDI_CONTROL_RE, ""))
    .replace(/\u066B/g, ".")      // Arabic decimal separator: "14٫30" is a valid reading
    .replace(/\u060C/g, " ")      // Arabic comma
    .replace(/\u06D4/g, "")       // Urdu full stop: sentence-final punctuation, drop it
    .trim();
  if (!text) { return undefined; }
  const m = TIME_RE.exec(text.replace(/\s+/g, " "));
  if (!m) { return undefined; }
  const [, sign, hourStr, minStr, secStr, fracStr, meridiemStr] = m;
  let hours = Number(hourStr);
  const minutes = minStr === undefined ? 0 : Number(minStr);
  const seconds = secStr === undefined ? 0 : Number(secStr);
  const fraction = fracStr === undefined ? 0 : Number(`0.${fracStr}`);
  const meridiem = meridiemOf(meridiemStr);
  if (minutes > 59 || seconds > 59) { return undefined; }
  if (meridiem) {
    if (hours > 12) { return undefined; }
    if (meridiem === "pm") { if (hours < 12) { hours += 12; } } else if (hours === 12) { hours = 0; }
  }
  let total = hours * 3600 + minutes * 60 + seconds + fraction;
  if (sign === "-") { total = -total; }
  return total;
}

/**
 * Formats seconds as a clock reading, following a moment-like format string. Supported tokens:
 * HH, H (24-hour, hours not truncated for durations), hh, h (12-hour), mm, ss, a ("am"/"pm",
 * or ق.ظ/ب.ظ when `persian` is set). Anything else in the format string is rendered verbatim.
 * When `persian` is set the digits are Persian as well.
 */
export function formatTimeOfDay(seconds: number, format: string, persianDigits: boolean): string {
  if (!Number.isFinite(seconds)) { return String(seconds); }
  const absSeconds = Math.abs(Math.round(seconds));
  const sign = seconds < 0 ? "-" : "";
  const h24 = Math.floor(absSeconds / 3600);
  const minutes = Math.floor((absSeconds % 3600) / 60);
  const secs = absSeconds % 60;
  const meridiem = (h24 % 24) < 12 ? "am" : "pm";
  const h12raw = h24 % 12;
  const h12 = h12raw === 0 ? 12 : h12raw;
  const meridiemText = persianDigits ?
    (meridiem === "am" ? "ق.ظ" : "ب.ظ") :
    meridiem;
  const tokenValue = (token: string): string => {
    switch (token) {
      case "HH": return pad2(h24);
      case "H": return String(h24);
      case "hh": return pad2(h12);
      case "h": return String(h12);
      case "mm": return pad2(minutes);
      case "ss": return pad2(secs);
      case "a": return meridiemText;
      default: return token;
    }
  };
  const rendered = format.replace(/HH|hh|H|h|mm|ss|a/g, tokenValue);
  const out = sign + rendered;
  return persianDigits ? toPersianDigits(out) : out;
}
