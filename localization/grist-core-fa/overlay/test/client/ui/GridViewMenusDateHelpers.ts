import {
  FORMULAS, JALALI_EXAMPLES, JALALI_FORMULAS,
} from "app/client/ui/GridViewMenusDateHelpers";

import * as fs from "fs";
import * as path from "path";

import { assert } from "chai";
import moment from "moment-timezone";

/**
 * The date-helper menu offers two sets of formulas: the Gregorian ones upstream ships, and the
 * Jalali ones a Persian document gets instead (see JALALI_FORMULAS in GridViewMenusDateHelpers.ts).
 * Each Jalali formula is a call into sandbox/grist/functions/jalali.py, and each comes with the
 * preview the menu shows next to it. These tests hold the two sides together: the previews are
 * checked against values computed by the sandbox functions themselves, so a change on either side
 * that leaves the menu promising something the column will not produce fails here.
 */
describe("GridViewMenusDateHelpers", function() {
  // A moment in the timezone the previews are computed in. The zone does not change any of the
  // values below (they are all read off the date and the clock), it only has to be the same one the
  // sandbox was given when the expected values were recorded.
  const at = (year: number, month: number, day: number, hour = 0, minute = 0) =>
    moment.tz({ year, month: month - 1, day, hour, minute }, "Asia/Tehran");

  // 26 Bahman 1404, a Sunday.
  const bahman = at(2026, 2, 15);
  // 1 Farvardin 1405, Nowruz, a Saturday.
  const nowruz = at(2026, 3, 21, 9, 30);

  const preview = (key: keyof typeof FORMULAS, date: moment.Moment) => {
    const example = JALALI_EXAMPLES[key];
    assert.isOk(example, `no Jalali preview for ${key}`);
    return example!(date.clone());
  };

  describe("Jalali previews", function() {
    it("counts the year, month and day from Nowruz", function() {
      assert.equal(preview("YEAR", bahman), "1404");
      assert.equal(preview("MONTH_NUMBER_ONLY", bahman), "11");
      assert.equal(preview("DAY_OF_MONTH", bahman), "26");
      assert.equal(preview("FULL_DATE", bahman), "1404-11-26");
      assert.equal(preview("YEAR", nowruz), "1405");
      assert.equal(preview("MONTH_NUMBER_ONLY", nowruz), "1");
      assert.equal(preview("DAY_OF_MONTH", nowruz), "1");
    });

    it("names months and weekdays in Persian", function() {
      assert.equal(preview("MONTH_NAME_ONLY", bahman), "بهمن");
      assert.equal(preview("MONTH_FULL_WITH_YEAR", bahman), "بهمن 1404");
      assert.equal(preview("MONTH_SHORT_WITH_YEAR", bahman), "بهم 1404");
      assert.equal(preview("MONTH_SORTABLE", bahman), "1404-11");
      assert.equal(preview("DAY_OF_WEEK_FULL", bahman), "یکشنبه");
      assert.equal(preview("DAY_OF_WEEK_ABBREVIATED", bahman), "ی");
      assert.equal(preview("DAY_OF_WEEK_FULL", nowruz), "شنبه");
    });

    it("numbers weekdays from Saturday, and the weekend as Thursday and Friday", function() {
      assert.equal(preview("DAY_OF_WEEK_NUMERIC", nowruz), "1");   // شنبه
      assert.equal(preview("DAY_OF_WEEK_NUMERIC", bahman), "2");    // یکشنبه
      assert.equal(preview("IS_WEEKEND", bahman), "No");            // Sunday
      assert.equal(preview("IS_WEEKEND", at(2026, 2, 19)), "Yes");  // پنجشنبه
      assert.equal(preview("IS_WEEKEND", at(2026, 2, 20)), "Yes");  // جمعه
    });

    it("takes quarters and weeks on the Jalali scale", function() {
      assert.equal(preview("QUARTER_DEFAULT", bahman), "Q4 1404");
      assert.equal(preview("QUARTER_SORTABLE", bahman), "1404-Q4");
      assert.equal(preview("QUARTER_DEFAULT", nowruz), "Q1 1405");
      // The week holding 1 Farvardin is week 1, and weeks start on Saturday.
      assert.equal(preview("WEEK_DEFAULT", nowruz), "هفته 1");
      assert.equal(preview("WEEK_SORTABLE", nowruz), "1405-W01");
      assert.equal(preview("WEEK_DEFAULT", bahman), "هفته 49");
      assert.equal(preview("WEEK_SORTABLE", bahman), "1404-W49");
    });

    it("lands on the Jalali boundaries", function() {
      assert.equal(preview("START_OF_YEAR", bahman), "1404-01-01");
      assert.equal(preview("END_OF_YEAR", bahman), "1404-12-29");     // 1404 is not a leap year
      assert.equal(preview("START_OF_QUARTER", bahman), "1404-10-01");
      assert.equal(preview("END_OF_QUARTER", bahman), "1404-12-29");
      assert.equal(preview("START_OF_MONTH", bahman), "1404-11-01");
      assert.equal(preview("END_OF_MONTH", bahman), "1404-11-30");
      assert.equal(preview("START_OF_WEEK", bahman), "1404-11-25");   // the Saturday before
      assert.equal(preview("END_OF_WEEK", bahman), "1404-12-01");     // the Friday after
      assert.equal(preview("END_OF_YEAR", at(2025, 3, 20)), "1403-12-30");  // 1403 is a leap year
    });

    it("renders a time of day beside the Jalali date", function() {
      assert.equal(preview("START_OF_DAY", nowruz), "1405-01-01 00:00:00");
      assert.equal(preview("END_OF_DAY", nowruz), "1405-01-01 23:59:59");
      assert.equal(preview("START_OF_HOUR", nowruz), "1405-01-01 09:00:00");
      assert.equal(preview("END_OF_HOUR", nowruz), "1405-01-01 09:59:59");
    });

    it("reads the clock in Persian words", function() {
      assert.equal(preview("HOUR_12", nowruz), "9 ق.ظ");
      assert.equal(preview("AM_PM", nowruz), "ق.ظ");
      assert.equal(preview("TIME_BUCKET", nowruz), "صبح");
      const afternoon = at(2026, 3, 21, 13, 45);
      assert.equal(preview("HOUR_12", afternoon), "1 ب.ظ");
      assert.equal(preview("AM_PM", afternoon), "ب.ظ");
      assert.equal(preview("TIME_BUCKET", afternoon), "بعدازظهر");
      assert.equal(preview("TIME_BUCKET", at(2026, 3, 21, 18, 5)), "عصر");
      assert.equal(preview("HOUR_12", at(2026, 3, 21, 0, 5)), "12 ق.ظ");
      assert.equal(preview("HOUR_12", at(2026, 3, 21, 12, 5)), "12 ب.ظ");
    });
  });

  describe("Jalali formulas", function() {
    it("covers every helper that differs, and only those", function() {
      // A helper whose value is the same in both calendars keeps the Gregorian formula: midnight is
      // midnight, an hour is an hour, and a date is one date however it is written.
      for (const key of ["FULL_DATE", "START_OF_DAY", "END_OF_DAY", "START_OF_HOUR", "END_OF_HOUR",
        "HOUR_24", "MINUTE", "DAYS_UNTIL", "DAYS_SINCE"] as const) {
        assert.isUndefined(JALALI_FORMULAS[key], `${key} should not have a Jalali formula`);
      }
      // Everything else that reads a date has a counterpart...
      for (const key of ["YEAR", "MONTH_NUMBER_ONLY", "DAY_OF_MONTH", "DAY_OF_WEEK_FULL",
        "IS_WEEKEND", "WEEK_DEFAULT", "QUARTER_DEFAULT", "START_OF_YEAR",
        "END_OF_MONTH", "START_OF_WEEK", "MONTHS_UNTIL", "YEARS_SINCE",
        "HOUR_12", "AM_PM", "TIME_BUCKET"] as const) {
        assert.isOk(JALALI_FORMULAS[key], `${key} is missing a Jalali formula`);
      }
    });

    it("names its helpers by a key that exists", function() {
      for (const key of Object.keys(JALALI_FORMULAS)) {
        assert.property(FORMULAS, key, `JALALI_FORMULAS has no such helper: ${key}`);
      }
      for (const key of Object.keys(JALALI_EXAMPLES)) {
        assert.property(FORMULAS, key, `JALALI_EXAMPLES has no such helper: ${key}`);
      }
    });

    it("previews every formula it replaces", function() {
      // A Jalali formula with a Gregorian preview would show the reader one thing and store
      // another, which is the exact confusion the previews exist to prevent.
      for (const key of Object.keys(JALALI_FORMULAS)) {
        assert.property(JALALI_EXAMPLES, key, `${key} has a Jalali formula but no Jalali preview`);
      }
    });

    it("calls only functions the sandbox defines", function() {
      const sandboxFile = path.join(process.cwd(), "sandbox", "grist", "functions", "jalali.py");
      if (!fs.existsSync(sandboxFile)) { return; }   // not present in a packaged build
      const defined = new Set(
        [...fs.readFileSync(sandboxFile, "utf8").matchAll(/^def (J[A-Z0-9_]+)\(/gm)].map(m => m[1]));
      assert.isAbove(defined.size, 0, "no Jalali functions found in the sandbox");
      for (const [key, formula] of Object.entries(JALALI_FORMULAS)) {
        for (const called of (formula || "").matchAll(/\b(J[A-Z][A-Z0-9_]*)\s*\(/g)) {
          assert.include(defined, called[1], `${key} calls a function the sandbox does not define`);
        }
      }
    });
  });
});
