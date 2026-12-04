/**
 * Tests for the Time column type support: the clock parser used on typed entry, paste, imports
 * and the data-engine's string parsing, the formatter used for display and for conversion,
 * and the seconds-since-midnight representation (which is allowed to exceed a day).
 *
 * Parsing is checked in every digit system a Persian user may paste from, with the bidi marks
 * that ride along from chat clients, with Persian meridiem markers (ق.ظ/ب.ظ), and with the
 * failure modes that must not silently produce a plausible-looking value.
 */
import { TableDataAction } from "app/common/DocActions";
import { DocData } from "app/common/DocData";
import { DocumentSettings } from "app/common/DocumentSettings";
import { parseDateTime } from "app/common/parseDate";
import {
  clockFormatOptions,
  DEFAULT_CLOCK_FORMAT,
  formatTimeOfDay,
  parseTimeOfDay,
} from "app/common/timeOfDay";
import { createConverter } from "app/common/ValueConverter";
import {
  createFormatter,
} from "app/common/ValueFormatter";
import {
  createParserRaw,
} from "app/common/ValueParser";
import { parseUserAction } from "app/common/ValueParser";

import { assert } from "chai";

const enSettings: DocumentSettings = { locale: "en-US" };
const faSettings: DocumentSettings = { locale: "fa-IR" };

describe("timeOfDay", function() {
  describe("parseTimeOfDay", function() {
    it("should parse plain 24-hour clock readings", function() {
      assert.equal(parseTimeOfDay("00:00"), 0);
      assert.equal(parseTimeOfDay("14:30"), 52200);
      assert.equal(parseTimeOfDay("09:15"), 33300);
      assert.equal(parseTimeOfDay("23:59"), 86340);
      assert.equal(parseTimeOfDay("14"), 50400);
      assert.equal(parseTimeOfDay("14:30:45"), 52245);
      assert.equal(parseTimeOfDay("14:30:45.5"), 52245.5);
    });

    it("should parse Persian, Arabic-Indic and fullwidth digits", function() {
      assert.equal(parseTimeOfDay("۱۴:۳۰"), 52200);
      assert.equal(parseTimeOfDay("۰۹:۱۵:۲۰"), 33320);
      assert.equal(parseTimeOfDay("١٤:٣٠"), 52200);
      assert.equal(parseTimeOfDay("１４:３０"), 52200);
    });

    it("should ignore the bidi marks that ride along with pasted text", function() {
      assert.equal(parseTimeOfDay("\u202E۱۴:۳۰\u202C"), 52200);
      assert.equal(parseTimeOfDay("\u200F14:30\u200F"), 52200);
      assert.equal(parseTimeOfDay("\u200E۱۴:۳۰\u200E"), 52200);
    });

    it("should accept meridiem markers, Latin and Persian", function() {
      assert.equal(parseTimeOfDay("2:30pm"), 52200);
      assert.equal(parseTimeOfDay("2:30 PM"), 52200);
      assert.equal(parseTimeOfDay("2:30 p.m."), 52200);
      assert.equal(parseTimeOfDay("2:30 ب.ظ"), 52200);
      assert.equal(parseTimeOfDay("۲:۳۰ ب.ظ"), 52200);
      assert.equal(parseTimeOfDay("11:30 ق.ظ"), 41400);
      assert.equal(parseTimeOfDay("12:00 ق.ظ"), 0);      // midnight
      assert.equal(parseTimeOfDay("12:00 ب.ظ"), 43200);   // noon
      assert.equal(parseTimeOfDay("12:30 ق.ظ"), 1800);    // just after midnight
      assert.equal(parseTimeOfDay("8:15 صبح"), 29700);
      assert.equal(parseTimeOfDay("8:15 عصر"), 72900);
    });

    it("should allow hours past 23 and negatives for duration arithmetic", function() {
      assert.equal(parseTimeOfDay("26:30"), 95400);
      assert.equal(parseTimeOfDay("-01:30"), -5400);
    });

    it("should tolerate dots and Arabic decimal separators", function() {
      assert.equal(parseTimeOfDay("14.30"), 52200);
      assert.equal(parseTimeOfDay("14٫30"), 52200);
      assert.equal(parseTimeOfDay("14،30"), undefined);   // comma is not a separator
    });

    it("should refuse readings that are not times", function() {
      for (const input of ["", "abc", "14:60", "12:61:00", "25:30 ب.ظ", "13:00 ب.ظ", "12:30:99"]) {
        assert.equal(parseTimeOfDay(input), undefined, JSON.stringify(input));
      }
    });
  });

  describe("formatTimeOfDay", function() {
    it("should render the presets the dropdown offers", function() {
      assert.equal(formatTimeOfDay(52200, "HH:mm", false), "14:30");
      assert.equal(formatTimeOfDay(52200, "HH:mm:ss", false), "14:30:00");
      assert.equal(formatTimeOfDay(52200, "H:mm", false), "14:30");
      assert.equal(formatTimeOfDay(52200, "h:mma", false), "2:30pm");
      assert.equal(formatTimeOfDay(52200, "h:mm a", false), "2:30 pm");
      assert.equal(formatTimeOfDay(52200, "h:mm:ss a", false), "2:30:00 pm");
    });

    it("should render Persian digits and meridiem when asked", function() {
      assert.equal(formatTimeOfDay(52200, "HH:mm", true), "۱۴:۳۰");
      assert.equal(formatTimeOfDay(52200, "h:mma", true), "۲:۳۰ب.ظ");
      assert.equal(formatTimeOfDay(52200, "h:mm a", true), "۲:۳۰ ب.ظ");
      assert.equal(formatTimeOfDay(0, "h:mm a", true), "۱۲:۰۰ ق.ظ");
      assert.equal(formatTimeOfDay(43200, "h:mm a", true), "۱۲:۰۰ ب.ظ");
    });

    it("should not wrap durations past a day, and should show negatives", function() {
      assert.equal(formatTimeOfDay(95400, "HH:mm", false), "26:30");
      assert.equal(formatTimeOfDay(-5400, "HH:mm", false), "-01:30");
    });

    it("should round-trip every preset", function() {
      // Note: 12-hour clocks wrap at 24 hours like a real clock, and formats without seconds
      // cannot round-trip a value that has them, so each is checked against what it can show.
      for (const seconds of [0, 1800, 52200, 86399]) {
        for (const format of clockFormatOptions) {
          const rendered = formatTimeOfDay(seconds, format, false);
          const expected = format.includes("ss") ? seconds : seconds - (seconds % 60);
          assert.equal(parseTimeOfDay(rendered), expected, `format ${format}`);
        }
      }
      // 24-hour formats do render durations past a day, and parsing takes them back.
      assert.equal(formatTimeOfDay(95400, "HH:mm", false), "26:30");
      assert.equal(parseTimeOfDay("26:30"), 95400);
    });

    it("should use HH:mm as the built-in default", function() {
      assert.equal(DEFAULT_CLOCK_FORMAT, "HH:mm");
    });
  });

  describe("form submission parsing", function() {
    // This is the path a public form takes: the browser posts raw strings as colValues, and
    // the server parses them against each column's type on the way in (parseStrings).
    function makeDocData() {
      const metaTables: { [tableId: string]: TableDataAction } = {
        _grist_DocInfo: ["TableData", "_grist_DocInfo", [1], {
          documentSettings: ['{"locale":"fa-IR"}'],
        }],
        _grist_Tables: ["TableData", "_grist_Tables", [1], {
          tableId: ["Table1"],
        }],
        _grist_Tables_column: ["TableData", "_grist_Tables_column", [5], {
          parentId: [1],
          parentPos: [1],
          colId: ["A"],
          type: ["Time"],
          widgetOptions: ["{}"],
        }],
      };
      return new DocData(
        () => { throw new Error("Unexpected fetch"); },
        metaTables,
      );
    }

    it("should parse string values against the column's parser", function() {
      const docData = makeDocData();
      const parsed = parseUserAction(
        ["BulkAddRecord", "Table1", [null, null, null], { A: ["۱۴:۳۰", "2:30 ب.ظ", "not a time"] }],
        docData,
      ) as any;
      assert.deepEqual(parsed[3].A, [52200, 52200, "not a time"]);
    });

    it("should leave non-string values alone", function() {
      const docData = makeDocData();
      const parsed = parseUserAction(
        ["AddRecord", "Table1", null, { A: 52200 }],
        docData,
      ) as any;
      assert.equal(parsed[3].A, 52200);
    });
  });

  describe("Time columns end to end", function() {
    it("should format a raw seconds value with the column's format", function() {
      assert.equal(createFormatter("Time", {}, enSettings).formatAny(52200), "14:30");
      assert.equal(createFormatter("Time", { timeFormat: "h:mma" }, enSettings).formatAny(52200), "2:30pm");
      assert.equal(createFormatter("Time", {}, faSettings).formatAny(52200), "۱۴:۳۰");
      assert.equal(createFormatter("Time", { timeFormat: "h:mma" }, faSettings).formatAny(52200), "۲:۳۰ب.ظ");
    });

    it("should parse what the user typed into a seconds value", function() {
      const parser = createParserRaw("Time", {}, faSettings);
      assert.equal(parser.cleanParse("۱۴:۳۰"), 52200);
      assert.equal(parser.cleanParse("۲:۳۰ ب.ظ"), 52200);
      assert.equal(parser.cleanParse("14:30"), 52200);
    });

    it("should convert DateTime values to a time of day in the source timezone", function() {
      const value = parseDateTime("2020-10-31 12:34:56", { timezone: "UTC" });
      const formatter = createFormatter("DateTime:UTC", {}, enSettings);
      const parser = createParserRaw("Time", {}, enSettings);
      assert.equal(createConverter(formatter, parser).convert(value), 12 * 3600 + 34 * 60 + 56);
    });

    it("should convert Numeric and Time values straight through", function() {
      const numeric = createFormatter("Numeric", {}, enSettings);
      const time = createFormatter("Time", {}, enSettings);
      const parser = createParserRaw("Time", {}, enSettings);
      assert.equal(createConverter(numeric, parser).convert(52200), 52200);
      assert.equal(createConverter(time, parser).convert(52200), 52200);
    });

    it("should convert from Text, including Persian digits", function() {
      const text = createFormatter("Text", {}, faSettings);
      const parser = createParserRaw("Time", {}, faSettings);
      assert.equal(createConverter(text, parser).convert("۱۴:۳۰"), 52200);
      assert.equal(createConverter(text, parser).convert("2:30 ب.ظ"), 52200);
    });
  });
});
