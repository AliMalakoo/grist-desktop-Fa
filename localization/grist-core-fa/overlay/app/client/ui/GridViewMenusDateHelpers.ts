import GridView from "app/client/components/GridView";
import { makeT } from "app/client/lib/localization";
import { ColumnRec } from "app/client/models/entities/ColumnRec";
import { testId, theme } from "app/client/ui2018/cssVars";
import {
  cssMenuItemCmd,
  ISubMenuOptions,
  menuDivider,
  menuGroup,
  menuItem,
  menuItemSubmenu,
} from "app/client/ui2018/menus";
import { RecalcWhen } from "app/common/gristTypes";
import { removePrefix } from "app/common/gutil";
import {
  formatJalaliMoment,
  gregorianToJalali,
  JalaliDate,
  jalaliFormatOptions,
  jalaliMonthLength,
  jalaliToUnixDays,
  jalaliWeekdayIndex,
  shouldUseJalali,
  unixDaysToJalali,
} from "app/common/jalali";
import { tokens } from "app/common/ThemePrefs";

import { dom, styled } from "grainjs";
import moment from "moment-timezone";
import * as weasel from "popweasel";

const t = makeT("GridViewMenusDateHelpers");

// Formula constants - uses $Column as placeholder for column ID. Exported for the tests, which
// check the Jalali counterparts below against these keys.
export const FORMULAS = {
  // Year formulas
  YEAR: "YEAR($Column) if $Column else None",

  // Month formulas
  MONTH_FULL_WITH_YEAR: '$Column.strftime("%B %Y") if $Column else None',
  MONTH_SORTABLE: '$Column.strftime("%Y-%m") if $Column else None',
  MONTH_SHORT_WITH_YEAR: '$Column.strftime("%b %Y") if $Column else None',
  MONTH_NAME_ONLY: '$Column.strftime("%B") if $Column else None',
  MONTH_NUMBER_ONLY: "MONTH($Column) if $Column else None",

  // Quarter formulas

  // Q1 2024
  QUARTER_DEFAULT: '"Q{}".format((MONTH($Column) - 1) // 3 + 1) + " " + str(YEAR($Column)) if $Column else None',
  // 2024-Q1
  QUARTER_SORTABLE: '"{}-Q{}".format(YEAR($Column), (MONTH($Column) - 1) // 3 + 1) if $Column else None',

  // Week formulas

  // Week 1. WEEKNUM() wants a date: handed the datetime of a DateTime column it raises TypeError,
  // so normalize first. DTIME(...).date() leaves a Date column exactly as it was.
  WEEK_DEFAULT: '"Week {}".format(WEEKNUM(DTIME($Column).date())) if $Column else None',
  // 2024-W01
  WEEK_SORTABLE: '"{}-W{:02d}".format(YEAR($Column), WEEKNUM(DTIME($Column).date())) if $Column else None',

  // Day formulas
  DAY_OF_MONTH: "DAY($Column) if $Column else None",
  FULL_DATE: "DATE(YEAR($Column), MONTH($Column), DAY($Column)) if $Column else None",
  DAY_OF_WEEK_FULL: '$Column.strftime("%A") if $Column else None',
  DAY_OF_WEEK_ABBREVIATED: '$Column.strftime("%a") if $Column else None',
  DAY_OF_WEEK_NUMERIC: "WEEKDAY($Column, 2) if $Column else None",

  // Boundary formulas - Start of
  START_OF_YEAR: "DATE(YEAR($Column), 1, 1) if $Column else None",
  START_OF_QUARTER: "DATE(YEAR($Column), ((MONTH($Column)-1)//3)*3 + 1, 1) if $Column else None",
  START_OF_MONTH: "DATE(YEAR($Column), MONTH($Column), 1) if $Column else None",
  START_OF_WEEK: "DATEADD($Column, days=-WEEKDAY($Column, 3)) if $Column else None",
  START_OF_DAY: "DATE(YEAR($Column), MONTH($Column), DAY($Column)) if $Column else None",
  // DTIME() here and in the two END_OF_* formulas below: a Date column holds a datetime.date, which
  // has no hour/minute to .replace(), so the bare call raised TypeError.
  START_OF_HOUR: "DTIME($Column).replace(minute=0, second=0, microsecond=0) if $Column else None",

  // Boundary formulas - End of
  END_OF_YEAR: "DATE(YEAR($Column), 12, 31) if $Column else None",
  END_OF_QUARTER: "EOMONTH(DATE(YEAR($Column), ((MONTH($Column)-1)//3)*3 + 3, 1), 0) if $Column else None",
  END_OF_MONTH: "EOMONTH($Column, 0) if $Column else None",
  END_OF_WEEK: "DATEADD($Column, days=7-WEEKDAY($Column, 3)-1) if $Column else None",
  // The last instant of the same day. Upstream called DATETIME(), which the formula engine does not
  // define, so the column always showed a NameError; DTIME() keeps the document timezone, which a
  // datetime.combine() rewrite would have silently dropped (it produced naive, i.e. UTC, instants).
  END_OF_DAY: "DTIME($Column).replace(hour=23, minute=59, second=59, microsecond=999999) if $Column else None",
  END_OF_HOUR: "DTIME($Column).replace(minute=59, second=59, microsecond=999999) if $Column else None",

  // Time formulas
  HOUR_24: '$Column.strftime("%H") if $Column else None',
  // lstrip to remove leading zero (-I doesn't work on windows)
  HOUR_12: '$Column.strftime("%I %p").lstrip("0") if $Column else None',
  TIME_BUCKET: "if not $Column:\n  return None\n" +
    "hour = HOUR($Column)\n" +
    'if hour < 12:\n  return "Morning"\n' +
    'if hour < 18:\n  return "Afternoon"\n' +
    'return "Evening"',
  MINUTE: "MINUTE($Column) if $Column else None",
  AM_PM: '$Column.strftime("%p") if $Column else None',

  // Relative formulas
  DAYS_UNTIL: 'DATEDIF(TODAY(), $Column, "D") if $Column else None',
  DAYS_SINCE: 'DATEDIF($Column, TODAY(), "D") if $Column else None',
  MONTHS_UNTIL: 'DATEDIF(TODAY(), $Column, "M") if $Column else None',
  MONTHS_SINCE: 'DATEDIF($Column, TODAY(), "M") if $Column else None',
  YEARS_UNTIL: 'DATEDIF(TODAY(), $Column, "Y") if $Column else None',
  YEARS_SINCE: 'DATEDIF($Column, TODAY(), "Y") if $Column else None',
  IS_WEEKEND: "WEEKDAY($Column, 2) >= 6 if $Column else None",
} as const;

/** The name of one of the helpers above; a menu item asks for its formula by this key. */
type FormulaKey = keyof typeof FORMULAS;

// ---------------------------------------------------------------------------
// Jalali counterparts
// ---------------------------------------------------------------------------
//
// A Date column in a Persian document is read in the Jalali (هجری شمسی) calendar: the grid shows
// بهمن ۱۴۰۴ and the editor picks Jalali dates, so a helper column built from it has to count the
// same way. The formulas below are the counterparts of the ones above, written with the J*
// functions of sandbox/grist/functions/jalali.py, which take years, quarters, months and weeks on
// the Jalali scale and name months and weekdays in Persian.
//
// Only what really differs gets an entry here. A day, an hour and a minute are the same length in
// both calendars, so "start of day", "end of hour" and "minute" keep the formula above; and "full
// date" keeps it too, because its value is one and the same date however it is written down -- what
// changes is how the column shows it, which is the display layer's business.

export const JALALI_FORMULAS: { [key in FormulaKey]?: string } = {
  // Year, month and quarter, counted from Nowruz.
  YEAR: "JYEAR($Column) if $Column else None",
  MONTH_FULL_WITH_YEAR: 'JMONTHNAME($Column) + " " + str(JYEAR($Column)) if $Column else None',
  MONTH_SORTABLE: '"{}-{:02d}".format(JYEAR($Column), JMONTH($Column)) if $Column else None',
  MONTH_SHORT_WITH_YEAR: 'JMONTHNAME($Column, True) + " " + str(JYEAR($Column)) if $Column else None',
  MONTH_NAME_ONLY: "JMONTHNAME($Column) if $Column else None",
  MONTH_NUMBER_ONLY: "JMONTH($Column) if $Column else None",
  QUARTER_DEFAULT: '"Q{}".format(JQUARTER($Column)) + " " + str(JYEAR($Column)) if $Column else None',
  QUARTER_SORTABLE: '"{}-Q{}".format(JYEAR($Column), JQUARTER($Column)) if $Column else None',

  // Weeks are counted from Saturday, and the week holding 1 Farvardin is week 1.
  WEEK_DEFAULT: '"هفته {}".format(JWEEKNUM($Column)) if $Column else None',
  WEEK_SORTABLE: '"{}-W{:02d}".format(JYEAR($Column), JWEEKNUM($Column)) if $Column else None',

  // Days, and the weekday names a Persian reader expects.
  DAY_OF_MONTH: "JDAY($Column) if $Column else None",
  DAY_OF_WEEK_FULL: "JWEEKDAYNAME($Column) if $Column else None",
  DAY_OF_WEEK_ABBREVIATED: "JWEEKDAYNAME($Column, True) if $Column else None",
  DAY_OF_WEEK_NUMERIC: "JWEEKDAY($Column) if $Column else None",
  // The weekend is Thursday and Friday, which JWEEKDAY numbers 6 and 7 out of شنبه = 1.
  IS_WEEKEND: "JWEEKDAY($Column) >= 6 if $Column else None",

  // Boundaries of the Jalali year, quarter, month and week.
  START_OF_YEAR: "JSTARTOFYEAR($Column) if $Column else None",
  START_OF_QUARTER: "JSTARTOFQUARTER($Column) if $Column else None",
  START_OF_MONTH: "JSTARTOFMONTH($Column) if $Column else None",
  START_OF_WEEK: "JSTARTOFWEEK($Column) if $Column else None",
  END_OF_YEAR: "JENDOFYEAR($Column) if $Column else None",
  END_OF_QUARTER: "JENDOFQUARTER($Column) if $Column else None",
  END_OF_MONTH: "JENDOFMONTH($Column) if $Column else None",
  END_OF_WEEK: "JENDOFWEEK($Column) if $Column else None",

  // Months and years are of different lengths in the two calendars, so counting them differs too.
  // Days are not, and "days until" stays the formula above.
  MONTHS_UNTIL: 'JDATEDIF(TODAY(), $Column, "M") if $Column else None',
  MONTHS_SINCE: 'JDATEDIF($Column, TODAY(), "M") if $Column else None',
  YEARS_UNTIL: 'JDATEDIF(TODAY(), $Column, "Y") if $Column else None',
  YEARS_SINCE: 'JDATEDIF($Column, TODAY(), "Y") if $Column else None',

  // The clock is shared by both calendars; only the words around it are Persian, matching the way a
  // Jalali DateTime column already reads its time (ق.ظ and ب.ظ for am and pm).
  HOUR_12: '("{} {}".format((HOUR($Column) + 11) % 12 + 1, "ب.ظ" if HOUR($Column) >= 12 else "ق.ظ"))' +
    " if $Column else None",
  AM_PM: '"ب.ظ" if HOUR($Column) >= 12 else "ق.ظ"',
  TIME_BUCKET: "if not $Column:\n  return None\n" +
    "hour = HOUR($Column)\n" +
    'if hour < 12:\n  return "صبح"\n' +
    'if hour < 18:\n  return "بعدازظهر"\n' +
    'return "عصر"',
};

// What each of those formulas will produce for the date the menu previews, written exactly the way
// the formula writes it: the example is the promise the menu makes about the column it creates.
// Digits stay ASCII here because that is what a formula returns -- the Persian digits a Jalali date
// column shows are added by the display layer, not stored in the value. An entry that returns null
// (a date outside the range the Jalali tables cover) leaves the Gregorian example in place.

export const JALALI_EXAMPLES: { [key in FormulaKey]?: (date: moment.Moment) => string | null } = {
  YEAR: date => jalaliRender(date, "YYYY"),
  MONTH_FULL_WITH_YEAR: date => jalaliRender(date, "MMMM YYYY"),
  MONTH_SORTABLE: date => jalaliRender(date, "YYYY-MM"),
  MONTH_SHORT_WITH_YEAR: date => jalaliRender(date, "MMM YYYY"),
  MONTH_NAME_ONLY: date => jalaliRender(date, "MMMM"),
  MONTH_NUMBER_ONLY: date => withJalaliParts(date, p => String(p.jm)),
  QUARTER_DEFAULT: date => withJalaliParts(date, p => `Q${p.quarter} ${p.jy}`),
  QUARTER_SORTABLE: date => withJalaliParts(date, p => `${p.jy}-Q${p.quarter}`),
  WEEK_DEFAULT: date => withJalaliParts(date, p => `هفته ${jalaliWeekNum(p)}`),
  WEEK_SORTABLE: date => withJalaliParts(date, p => `${p.jy}-W${pad2(jalaliWeekNum(p))}`),
  DAY_OF_MONTH: date => withJalaliParts(date, p => String(p.jd)),
  FULL_DATE: date => jalaliRender(date, "YYYY-MM-DD"),
  DAY_OF_WEEK_FULL: date => jalaliRender(date, "dddd"),
  DAY_OF_WEEK_ABBREVIATED: date => jalaliRender(date, "ddd"),
  DAY_OF_WEEK_NUMERIC: date => withJalaliParts(date, p => String(p.weekday + 1)),
  IS_WEEKEND: date => withJalaliParts(date, p => p.weekday >= 5 ? "Yes" : "No"),

  START_OF_YEAR: date => jalaliBoundaryExample(date, "year", false, "YYYY-MM-DD"),
  START_OF_QUARTER: date => jalaliBoundaryExample(date, "quarter", false, "YYYY-MM-DD"),
  START_OF_MONTH: date => jalaliBoundaryExample(date, "month", false, "YYYY-MM-DD"),
  START_OF_WEEK: date => jalaliBoundaryExample(date, "week", false, "YYYY-MM-DD"),
  END_OF_YEAR: date => jalaliBoundaryExample(date, "year", true, "YYYY-MM-DD"),
  END_OF_QUARTER: date => jalaliBoundaryExample(date, "quarter", true, "YYYY-MM-DD"),
  END_OF_MONTH: date => jalaliBoundaryExample(date, "month", true, "YYYY-MM-DD"),
  END_OF_WEEK: date => jalaliBoundaryExample(date, "week", true, "YYYY-MM-DD"),

  // Midnight and the top of the hour fall where they always do; only their rendering changes.
  START_OF_DAY: date => jalaliRender(date.clone().startOf("day"), "YYYY-MM-DD HH:mm:ss"),
  END_OF_DAY: date => jalaliRender(date.clone().endOf("day"), "YYYY-MM-DD HH:mm:ss"),
  START_OF_HOUR: date => jalaliRender(date.clone().startOf("hour"), "YYYY-MM-DD HH:mm:ss"),
  END_OF_HOUR: date => jalaliRender(date.clone().endOf("hour"), "YYYY-MM-DD HH:mm:ss"),

  MONTHS_SINCE: date => withJalaliDiff(date, moment(), "M"),
  MONTHS_UNTIL: date => withJalaliDiff(moment(), date, "M"),
  YEARS_SINCE: date => withJalaliDiff(date, moment(), "Y"),
  YEARS_UNTIL: date => withJalaliDiff(moment(), date, "Y"),

  HOUR_12: (date) => {
    const hour = date.hour();
    return `${(hour + 11) % 12 + 1} ${hour >= 12 ? "ب.ظ" : "ق.ظ"}`;
  },
  AM_PM: date => date.hour() >= 12 ? "ب.ظ" : "ق.ظ",
  TIME_BUCKET: (date) => {
    const hour = date.hour();
    return hour < 12 ? "صبح" : hour < 18 ? "بعدازظهر" : "عصر";
  },
};

/** A date taken apart on the Jalali scale, with the two derived numbers the previews need. */
interface JalaliParts {
  jy: number;
  jm: number;
  jd: number;
  /** Weekday counted from Saturday: 0 = شنبه ... 6 = جمعه. */
  weekday: number;
  /** Quarter of the Jalali year, 1 to 4. */
  quarter: number;
}

type JalaliBoundaryUnit = "year" | "quarter" | "month" | "week";

function pad2(n: number): string { return n < 10 ? `0${n}` : String(n); }

/** The Jalali parts of a moment, or null for a date the Jalali tables cannot represent. */
function jalaliPartsOf(date: moment.Moment): JalaliParts | null {
  try {
    const j = gregorianToJalali(date.year(), date.month() + 1, date.date());
    return { ...j, weekday: jalaliWeekdayIndex(j.jy, j.jm, j.jd), quarter: Math.floor((j.jm - 1) / 3) + 1 };
  } catch (err) {
    return null;
  }
}

/** Runs `render` on the Jalali parts of a date, or answers null if it has none. */
function withJalaliParts(date: moment.Moment, render: (parts: JalaliParts) => string): string | null {
  const parts = jalaliPartsOf(date);
  return parts ? render(parts) : null;
}

/**
 * Renders a moment as a Jalali date, keeping the time tokens to moment. ASCII digits, so that the
 * preview shows the characters the formula will store.
 */
function jalaliRender(date: moment.Moment, format: string): string | null {
  return formatJalaliMoment(date, format, jalaliFormatOptions({ digits: "latin" }));
}

/**
 * The week of the Jalali year, counted as JWEEKNUM() in the sandbox counts it: weeks start on
 * Saturday, and the week holding 1 Farvardin is week 1.
 */
function jalaliWeekNum(parts: JalaliParts): number {
  const dayOfYear = jalaliToUnixDays(parts.jy, parts.jm, parts.jd) - jalaliToUnixDays(parts.jy, 1, 1) + 1;
  const firstWeekday = jalaliWeekdayIndex(parts.jy, 1, 1);
  return Math.floor((dayOfYear + firstWeekday - 1) / 7) + 1;
}

/**
 * The Jalali date that opens or closes the given unit around `parts`: JSTARTOFMONTH() and friends
 * land on it, and the preview below renders it.
 */
function jalaliBoundary(parts: JalaliParts, unit: JalaliBoundaryUnit, end: boolean): JalaliDate {
  const { jy, jm, jd, weekday } = parts;
  switch (unit) {
    case "year": return end ? { jy, jm: 12, jd: jalaliMonthLength(jy, 12) } : { jy, jm: 1, jd: 1 };
    case "quarter": {
      const firstMonth = Math.floor((jm - 1) / 3) * 3 + 1;
      const lastMonth = firstMonth + 2;
      return end ? { jy, jm: lastMonth, jd: jalaliMonthLength(jy, lastMonth) } : { jy, jm: firstMonth, jd: 1 };
    }
    case "month": return end ? { jy, jm, jd: jalaliMonthLength(jy, jm) } : { jy, jm, jd: 1 };
    default: {    // "week": the Saturday that opens it, or the Friday that closes it.
      const j = unixDaysToJalali(jalaliToUnixDays(jy, jm, jd) + (end ? 6 - weekday : -weekday));
      return { jy: j.jy, jm: j.jm, jd: j.jd };
    }
  }
}

/**
 * The preview of a boundary helper: the Jalali date the formula will land on, rendered as the
 * column will show it. The moment keeps the timezone of the date being previewed, so a DateTime
 * column previews in its own zone just as the Gregorian example does.
 */
function jalaliBoundaryExample(
  date: moment.Moment, unit: JalaliBoundaryUnit, end: boolean, format: string,
): string | null {
  const parts = jalaliPartsOf(date);
  if (!parts) { return null; }
  const boundary = jalaliBoundary(parts, unit, end);
  const days = jalaliToUnixDays(boundary.jy, boundary.jm, boundary.jd) -
    jalaliToUnixDays(parts.jy, parts.jm, parts.jd);
  return jalaliRender(date.clone().startOf("day").add(days, "days"), format);
}

/**
 * Whole Jalali months or years between two dates, counted as JDATEDIF() in the sandbox counts them,
 * so that the preview of "months since" agrees with the column it creates.
 */
function withJalaliDiff(from: moment.Moment, to: moment.Moment, unit: "M" | "Y"): string | null {
  const a = jalaliPartsOf(from);
  const b = jalaliPartsOf(to);
  if (!a || !b) { return null; }
  if (unit === "M") {
    return String((b.jy - a.jy) * 12 + (b.jm - a.jm) - (a.jd <= b.jd ? 0 : 1));
  }
  const reached = a.jm < b.jm || (a.jm === b.jm && a.jd <= b.jd);
  return String((b.jy - a.jy) - (reached ? 0 : 1));
}

// Menu configuration, later on the menu is built out of it.
const CONFIGURATION: Record<string, Section> = {
  quickPicks: {
    header: () => t("Quick Picks"),
    items: [
      {
        label: () => t("Year"),
        example: (date: moment.Moment) => date.year().toString(),
        columnLabel: (col: ColumnRec) => `${col.label()} ${t("Year")}`,
        formula: "YEAR",
        type: "Int",
      },
      {
        label: () => t("Month"),
        example: (date: moment.Moment) => date.format("YYYY-MM"),
        columnLabel: (col: ColumnRec) => `${col.label()} ${t("Month")}`,
        formula: "MONTH_SORTABLE",
        type: "Text",
      },
      {
        label: () => t("Quarter"),
        example: (date: moment.Moment) => `${date.year()}-Q${Math.floor((date.month() - 1) / 3) + 1}`,
        columnLabel: (col: ColumnRec) => `${col.label()} ${t("Quarter")}`,
        formula: "QUARTER_SORTABLE",
        type: "Text",
      },
      {
        label: () => t("Day of week"),
        example: (date: moment.Moment) => date.format("dddd"),
        columnLabel: (col: ColumnRec) => `${col.label()} ${t("Day of week")}`,
        formula: "DAY_OF_WEEK_FULL",
        type: "Text",
      },
    ],
  },
  calendar: {
    header: () => t("Calendar"),
    items: [
      {
        label: () => t("Year"),
        example: (date: moment.Moment) => date.year().toString(),
        columnLabel: (col: ColumnRec) => `${col.label()} ${t("Year")}`,
        formula: "YEAR",
        type: "Int",
      } as PlainItem,
      {
        label: () => t("Quarter"),
        items: [
          {
            label: () => t("Default"),
            example: (date: moment.Moment) => `Q${Math.floor((date.month() - 1) / 3) + 1} ${date.year()}`,
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Quarter")}`,
            formula: "QUARTER_DEFAULT",
            type: "Text",
            default: true,
          },
          {
            label: () => t("Sortable"),
            example: (date: moment.Moment) => `${date.year()}-Q${Math.floor((date.month() - 1) / 3) + 1}`,
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Quarter")}`,
            formula: "QUARTER_SORTABLE",
            type: "Text",
          },
        ],
      } as SubmenuItem,
      {
        label: () => t("Month"),
        items: [
          {
            label: () => t("Full name with year"),
            example: (date: moment.Moment) => date.format("MMMM YYYY"),
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Month")}`,
            formula: "MONTH_FULL_WITH_YEAR",
            default: true,
            type: "Text",
          },
          {
            label: () => t("Sortable"),
            example: (date: moment.Moment) => date.format("YYYY-MM"),
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Month")}`,
            formula: "MONTH_SORTABLE",
            type: "Text",
          },
          {
            label: () => t("Short with year"),
            example: (date: moment.Moment) => date.format("MMM YYYY"),
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Month")}`,
            formula: "MONTH_SHORT_WITH_YEAR",
            type: "Text",
          },
          {
            label: () => t("Name only"),
            example: (date: moment.Moment) => date.format("MMMM"),
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Month")}`,
            formula: "MONTH_NAME_ONLY",
            type: "Text",
          },
          {
            label: () => t("Number only"),
            example: (date: moment.Moment) => date.format("MM"),
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Month")}`,
            formula: "MONTH_NUMBER_ONLY",
            type: "Int",
          },
        ],
      },
      {
        label: () => t("Week of year"),
        items: [
          {
            label: () => t("Default"),
            example: (date: moment.Moment) => `Week ${date.isoWeek()}`,
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Week")}`,
            formula: "WEEK_DEFAULT",
            default: true,
            type: "Text",
          },
          {
            label: () => t("Sortable"),
            example: (date: moment.Moment) => `${date.format("YYYY")}-W${date.format("WW")}`,
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Week")}`,
            formula: "WEEK_SORTABLE",
            type: "Text",
          },
        ],
      },
      {
        label: () => t("Day"),
        items: [
          {
            label: () => t("Day of month"),
            example: (date: moment.Moment) => date.format("DD"),
            columnLabel: (col: ColumnRec) => `${col.label()} Day of month`,
            formula: "DAY_OF_MONTH",
            type: "Int",
          },
          {
            label: () => t("Full date"),
            example: (date: moment.Moment) => date.format("YYYY-MM-DD"),
            columnLabel: (col: ColumnRec) => `${col.label()} Full date`,
            formula: "FULL_DATE",
            type: "Date",
          },
          {
            label: () => t("Day of week (full)"),
            example: (date: moment.Moment) => date.format("dddd"),
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Day of week")}`,
            formula: "DAY_OF_WEEK_FULL",
            type: "Text",
            default: true,
          },
          {
            label: () => t("Day of week (abbrev)"),
            example: (date: moment.Moment) => date.format("ddd"),
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Day of week")}`,
            formula: "DAY_OF_WEEK_ABBREVIATED",
            type: "Text",
          },
          {
            label: () => t("Day of week (numeric)"),
            example: (date: moment.Moment) => date.isoWeekday().toString(),
            columnLabel: (col: ColumnRec) => `${col.label()} ${t("Day of week")}`,
            formula: "DAY_OF_WEEK_NUMERIC",
            type: "Int",
          },
          {
            label: () => t("Is weekend?"),
            example: (date: moment.Moment) => date.day() === 0 || date.day() === 6 ? "Yes" : "No",
            columnLabel: (col: ColumnRec) => `${col.label()} Is weekend?`,
            formula: "IS_WEEKEND",
            type: "Bool",
          },
        ],
      },
    ],
  },
  intervals: {
    header: () => t("Intervals"),
    items: [
      {
        label: () => t("Start of"),
        items: [
          {
            label: () => t("Year"),
            example: (date: moment.Moment) => date.clone().startOf("year").format("YYYY-MM-DD"),
            columnLabel: (col: ColumnRec) => `${col.label()} Start of Year`,
            formula: "START_OF_YEAR",
            type: "Date",
          },
          {
            label: () => t("Quarter"),
            example: (date: moment.Moment) => date.clone().startOf("quarter").format("YYYY-MM-DD"),
            columnLabel: (col: ColumnRec) => `${col.label()} Start of Quarter`,
            formula: "START_OF_QUARTER",
            type: "Date",
          },
          {
            label: () => t("Month"),
            example: (date: moment.Moment) => date.clone().startOf("month").format("YYYY-MM-DD"),
            columnLabel: (col: ColumnRec) => `${col.label()} Start of Month`,
            formula: "START_OF_MONTH",
            type: "Date",
          },
          {
            label: () => t("Week"),
            example: (date: moment.Moment) => date.clone().startOf("isoWeek").format("YYYY-MM-DD"),
            columnLabel: (col: ColumnRec) => `${col.label()} Start of Week`,
            formula: "START_OF_WEEK",
            type: "Date",
          },
          {
            label: () => t("Day"),
            example: (date: moment.Moment) => date.clone().startOf("day").format("YYYY-MM-DD HH:mm:ss"),
            columnLabel: (col: ColumnRec) => `${col.label()} Start of Day`,
            formula: "START_OF_DAY",
            type: "DateTime",
          },
          {
            label: () => t("Hour"),
            example: (date: moment.Moment) => date.clone().startOf("hour").format("YYYY-MM-DD HH:mm:ss"),
            columnLabel: (col: ColumnRec) => `${col.label()} Start of Hour`,
            formula: "START_OF_HOUR",
            type: "DateTime",
          },
        ],
      },
      {
        label: () => t("End of"),
        items: [
          {
            label: () => t("Year"),
            example: (date: moment.Moment) => date.clone().endOf("year").format("YYYY-MM-DD"),
            columnLabel: (col: ColumnRec) => `${col.label()} End of Year`,
            formula: "END_OF_YEAR",
            type: "Date",
          },
          {
            label: () => t("Quarter"),
            example: (date: moment.Moment) => date.clone().endOf("quarter").format("YYYY-MM-DD"),
            columnLabel: (col: ColumnRec) => `${col.label()} End of Quarter`,
            formula: "END_OF_QUARTER",
            type: "Date",
          },
          {
            label: () => t("Month"),
            example: (date: moment.Moment) => date.clone().endOf("month").format("YYYY-MM-DD"),
            columnLabel: (col: ColumnRec) => `${col.label()} End of Month`,
            formula: "END_OF_MONTH",
            type: "Date",
          },
          {
            label: () => t("Week"),
            example: (date: moment.Moment) => date.clone().endOf("isoWeek").format("YYYY-MM-DD"),
            columnLabel: (col: ColumnRec) => `${col.label()} End of Week`,
            formula: "END_OF_WEEK",
            type: "Date",
          },
          {
            label: () => t("Day"),
            example: (date: moment.Moment) => date.clone().endOf("day").format("YYYY-MM-DD HH:mm:ss"),
            columnLabel: (col: ColumnRec) => `${col.label()} End of Day`,
            formula: "END_OF_DAY",
            type: "DateTime",
          },
          {
            label: () => t("Hour"),
            example: (date: moment.Moment) => date.clone().endOf("hour").format("YYYY-MM-DD HH:mm:ss"),
            columnLabel: (col: ColumnRec) => `${col.label()} End of Hour`,
            formula: "END_OF_HOUR",
            type: "DateTime",
          },
        ],
      },
      {
        label: () => t("Relative"),
        items: [
          {
            label: () => t("Days since"),
            example: (date: moment.Moment) => moment().diff(date, "days").toString(),
            columnLabel: (col: ColumnRec) => `${col.label()} Days since`,
            formula: "DAYS_SINCE",
            type: "Int",
          },
          {
            label: () => t("Days until"),
            example: (date: moment.Moment) => moment(date).diff(moment(), "days").toString(),
            columnLabel: (col: ColumnRec) => `${col.label()} Days until`,
            formula: "DAYS_UNTIL",
            type: "Int",
          },
          {
            label: () => t("Months since"),
            example: (date: moment.Moment) => moment().diff(date, "months").toString(),
            columnLabel: (col: ColumnRec) => `${col.label()} Months since`,
            formula: "MONTHS_SINCE",
            type: "Int",
          },
          {
            label: () => t("Months until"),
            example: (date: moment.Moment) => moment(date).diff(moment(), "months").toString(),
            columnLabel: (col: ColumnRec) => `${col.label()} Months until`,
            formula: "MONTHS_UNTIL",
            type: "Int",
          },
          {
            label: () => t("Years since"),
            example: (date: moment.Moment) => moment().diff(date, "years").toString(),
            columnLabel: (col: ColumnRec) => `${col.label()} Years since`,
            formula: "YEARS_SINCE",
            type: "Int",
          },
          {
            label: () => t("Years until"),
            example: (date: moment.Moment) => moment(date).diff(moment(), "years").toString(),
            columnLabel: (col: ColumnRec) => `${col.label()} Years until`,
            formula: "YEARS_UNTIL",
            type: "Int",
          },
        ],
      },
    ],
  },
  time: {
    header: () => t("Time"),
    items: [
      {
        label: () => t("Hour"),
        items: [
          {
            label: () => t("24-hour format"),
            example: (date: moment.Moment) => date.format("HH"),
            columnLabel: (col: ColumnRec) => `${col.label()} Hour`,
            formula: "HOUR_24",
            type: "Text",
            default: true,
          },
          {
            label: () => t("12-hour format"),
            example: (date: moment.Moment) => date.format("h A"),
            columnLabel: (col: ColumnRec) => `${col.label()} Hour`,
            formula: "HOUR_12",
            type: "Text",
          },
          {
            label: () => t("Time bucket"),
            example: (date: moment.Moment) =>
              date.hour() < 12 ? "Morning" : date.hour() < 18 ? "Afternoon" : "Evening",
            columnLabel: (col: ColumnRec) => `${col.label()} Hour`,
            formula: "TIME_BUCKET",
            type: "Text",
          },
        ],
      },
      {
        label: () => t("Minute"),
        example: (date: moment.Moment) => date.format("mm"),
        columnLabel: (col: ColumnRec) => `${col.label()} Minute`,
        formula: "MINUTE",
        type: "Int",
      },
      {
        label: () => t("AM/PM"),
        example: (date: moment.Moment) => date.format("A"),
        columnLabel: (col: ColumnRec) => `${col.label()} AM/PM`,
        formula: "AM_PM",
        type: "Text",
      },
    ],
  },
};

// Helper function to get formula with actual column ID
const getFormula = (formulaTemplate: string, colId: string): string => {
  return formulaTemplate.replace(/\$Column/g, `$${colId}`);
};

/**
 * Whether the dates of a column are read in the Jalali calendar. A helper column takes its calendar
 * from the column it is built from: one that shows بهمن ۱۴۰۴ gets helpers that count the same way,
 * and one that shows February 2026 keeps the Gregorian helpers. As everywhere else in Grist's Jalali
 * support, the column's own widget option decides first, then the document locale, then the language
 * of the interface.
 */
const readsJalali = (col: ColumnRec): boolean => shouldUseJalali(col.widgetOptionsJson.peek()?.jalali);

/** The formula an item should create for this column: its Jalali counterpart, or the one above. */
const formulaOf = (option: PlainItem, col: ColumnRec): string => {
  return (readsJalali(col) && JALALI_FORMULAS[option.formula]) || FORMULAS[option.formula];
};

/** What the item will produce for the previewed date, in the calendar the column reads. */
const exampleOf = (option: PlainItem, col: ColumnRec, current: moment.Moment): string | null => {
  const jalali = readsJalali(col) ? JALALI_EXAMPLES[option.formula] : undefined;
  return (jalali?.(current)) || (option.example ? option.example(current) : null);
};

/**
 * Leaf in the menu (item without subitems).
 */
interface PlainItem {
  /** Which helper this item creates, by its key in FORMULAS (and in the Jalali tables above). */
  formula: FormulaKey;
  type: string;
  columnLabel: (col: ColumnRec) => string;
  label: () => string;
  default?: boolean; // if true, clicking on the parent item will create this item
  example?: (date: moment.Moment) => string;
}

/**
 * Submenu item, it can be clicked (so invoked) if it has a default item.
 */
interface SubmenuItem {
  label: () => string;
  items: PlainItem[];
}

/**
 * Section content, either a plain item or a submenu item.
 */
type SectionItem = PlainItem | SubmenuItem;

/**
 * Section in the menu, with a header and items.
 */
interface Section {
  header: () => string;
  items: SectionItem[];
}

/**
 * Builds a submenu for adding columns with date helpers from existing Date/DateTime columns.
 */
export function buildDateHelpersMenuItems(gridView: GridView, index?: number) {
  const { viewSection } = gridView;

  // We will only show Date and DateTime columns (not fields, so hidden ones are out too).
  const dateColumns = viewSection.columns().filter((col: ColumnRec) =>
    // First filter is just for the types.
    col.pureType() === "Date" || col.pureType() === "DateTime",
  );

  // If there are no available date columns, don't show the menu at all.
  if (dateColumns.length === 0) {
    return null;
  }

  // Helper to get the value of a column in the current row, falling back to current time.
  // This is used to show an example of the formula output.
  // If there is no current row, or no value in the current row, we use current time.
  // We also take care of timezone for DateTime columns, but only for the preview, the final
  // formula might not take this into account (we don't have python support for that).
  const valueInColumn = (colId: string) => {
    try {
      const col = gridView.viewSection.columns().find(c => c.colId() === colId);
      if (!col) {
        return moment();
      }
      const timezone = (col.pureType() === "DateTime" ? removePrefix(col.type(), "DateTime:") : null) || "UTC";
      const rowModel = gridView.viewData.at(gridView.cursor.rowIndex.peek() || 0);
      if (!rowModel || !(colId in rowModel)) {
        // Always use current time as fallback for consistency
        return moment.tz(moment(), timezone);
      }
      const timestamp = (rowModel as any)[colId].peek();
      if (typeof timestamp !== "number") {
        return moment.tz(moment(), timezone);
      }
      // If no value in selected row, use current time for consistency
      const date = timestamp ? moment.tz(timestamp * 1000, timezone) : moment.tz(moment(), timezone);
      return date;
    } catch (ex) {
      console.warn(`Can not read current value of column: ${ex}`);
      // Always use current time as fallback for consistency
      return moment();
    }
  };

  /**
   * Menu item handler, creates a formula column based on the option and the column.
   */
  const handler = (option: PlainItem, col: ColumnRec) => async () => {
    const columnLabel = option.columnLabel(col);
    // Copy the column type to preserve timezone if any.
    let type = col.pureType() === "DateTime" && option.type === "DateTime" ? col.type() : option.type;
    if (type === "DateTime") {
      type += `:UTC`; // Default to UTC, user can change it later if needed.
    }
    await gridView.insertColumn(columnLabel, {
      colInfo: {
        label: columnLabel,
        type,
        isFormula: true,
        formula: getFormula(formulaOf(option, col), col.colId()),
        recalcWhen: RecalcWhen.DEFAULT,
        recalcDeps: null,
      },
      index,
      skipPopup: true,
    });
  };

  // Helper to render the label from the configuration (that is either string or function)
  const renderLabel = (option: SectionItem) => {
    return dom("span",
      typeof option.label === "function" ? option.label() : option.label,
      testId("date-helpers-item-label"),
    );
  };

  // Helper to render the example from the configuration (if any)
  const renderExample = (option: SectionItem, col: ColumnRec, current: moment.Moment) => {
    if (!("formula" in option)) {
      return null;
    }
    const example = exampleOf(option, col, current);
    if (example === null) {
      return null;
    }
    return [
      cssExample(
        example,
        testId("date-helpers-item-example"),
      ),
      cssMinWidth.cls(""),
      cssMenuItemCmd.cls(""),
    ];
  };

  // Helper function to create a menu item from an option
  const createMenuItem = (option: PlainItem, col: ColumnRec, current: moment.Moment) => {
    return menuItem(
      handler(option, col),
      renderLabel(option),
      renderExample(option, col, current),
    ) as HTMLElement;
  };

  // Helper to create test ID out of menu labels. The idea here is simple, each test id looks like:
  // date-helpers-item-{section}-{first-level}-{second-level} where the last part is optional.
  // Each part is lowercased, spaces replaced with dashes, and all other non-alphanumeric characters
  // removed. This should give us stable and readable test IDs. Those ids are defined statically above, so
  // they are not user/data dependent.
  const makeTestPart = (s: string) => s.replace(/\s+/g, "-").toLowerCase().replace(/[^0-9a-z-]/g, "");
  const itemTestId = (sectionName: string, firstLevel: string, secondLevel?: string) => {
    let result = `date-helpers-item-${makeTestPart(sectionName)}-${makeTestPart(firstLevel)}`;
    if (secondLevel) {
      result += `-${makeTestPart(secondLevel)}`;
    }
    return testId(result);
  };

  // Main renderer of a section from the configuration we have.
  const processSection = (section: Section, col: ColumnRec, needsDivider: boolean, current: moment.Moment) => {
    const items: Element[] = [];
    const groupItems: Element[] = [];

    if (needsDivider) {
      items.push(menuDivider());
    }

    const isDateTime = col.pureType() === "DateTime";

    // Process items - they can be direct items or submenu items
    for (const item of section.items) {
      // Check if this item has sub-items (making it a submenu)
      if ("items" in item) {
        // This is a submenu item
        const submenuLabel = item.label();
        // Filter out DateTime-only items if column is Date
        const filteredItems = isDateTime ?
          item.items :
          item.items.filter(opt => !opt.type.startsWith("DateTime"));

        if (filteredItems.length === 0) {
          continue; // Skip empty submenus
        }

        const defaultItem = filteredItems.find(subItem => subItem.default);
        const options: ISubMenuOptions = {};
        if (defaultItem) {
          options.action = handler(defaultItem, col);
        }
        groupItems.push(
          menuItemSubmenu(
            () => filteredItems.map(option =>
              dom.update(
                createMenuItem(option, col, current),
                itemTestId(section.header(), submenuLabel, option.label()),
              ),
            ),
            options,
            submenuLabel,
            itemTestId(section.header(), submenuLabel),
          ),
        );
      } else {
        // This is a direct menu item
        // Skip DateTime-only items if column is Date
        if (!isDateTime && item.type.startsWith("DateTime")) {
          continue;
        }
        groupItems.push(dom.update(
          createMenuItem(item, col, current),
          itemTestId(section.header(), item.label()),
        ));
      }
    }

    items.push(menuGroup(section.header, ...groupItems));
    return items;
  };

  return menuItemSubmenu(
    () => dateColumns.map((col: ColumnRec) =>
      menuItemSubmenu(
        () => {
          const menuItems: any[] = [];
          // Iterate over all sections in the config
          Object.entries(CONFIGURATION).forEach(([key, section], sectionIndex) => {
            // Skip time section for Date columns
            if (key === "time" && col.pureType.peek() === "Date") {
              return;
            }
            // First section doesn't need a divider
            const needsDivider = sectionIndex > 0;
            menuItems.push(...processSection(section, col, needsDivider, valueInColumn(col.colId.peek())));
          });
          return menuItems;
        },
        {},
        col.label(),
        testId(`date-helpers-column-${col.colId()}`),
      ),
    ),
    {},
    t("Date helpers…"),
    testId("new-columns-menu-date-helpers"),
  );
}

const cssMinWidth = styled("div", `
  min-width: 220px; /* picked by hand to make sure examples are not too close to the label */
`);

const cssExample = styled("div", `
  border: 1px solid ${theme.cardButtonBorder};
  border-radius: 4px;
  color: ${theme.menuItemIconFg};
  display: block;
  font-family: ${tokens.fontFamilyData};
  margin-left: 16px;
  margin-right: -12px;
  padding: 2px 4px;

  .${weasel.cssMenuItem.className}-sel > & {
    border-color: ${theme.menuItemSelectedFg};
    color: ${theme.menuItemIconSelectedFg};
  }
`);
