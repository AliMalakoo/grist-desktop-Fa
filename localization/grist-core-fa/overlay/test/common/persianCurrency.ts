import { currencies } from "app/common/Locales";
import NumberParse from "app/common/NumberParse";
import { createFormatter, NumericFormatter } from "app/common/ValueFormatter";

import { assert } from "chai";

describe("Persian currency integration", function() {
  for (const currency of ["IRR", "IRT"]) {
    const label = currency === "IRR" ? "ریال" : "تومان";
    it(`lists ${currency} exactly once`, function() {
      assert.lengthOf(currencies.filter(c => c.code === currency), 1);
    });
    for (const locale of ["fa-IR", "en-US", "az-IR"]) {
      it(`formats and reparses ${currency} in ${locale}`, function() {
        const settings = { locale, currency };
        const options = { numMode: "currency" as const };
        const formatter = new NumericFormatter("Numeric", options, settings);
        const parser = NumberParse.fromSettings(settings, options);
        const digits = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(1234567);
        assert.equal(formatter.formatAny(1234567), `${digits} ${label}`);
        assert.equal(parser.parse(formatter.formatAny(1234567))?.result, 1234567);
        assert.equal(parser.parse(new Intl.NumberFormat(locale,
          { style: "currency", currency, maximumFractionDigits: 0 }).format(1234567))?.result, 1234567);
        for (const numSign of [undefined, "parens" as const]) {
          const decimals = new NumericFormatter("Numeric", { ...options, numSign, decimals: 2 }, settings);
          for (const n of [-1234.5, 0, 1234.5]) {
            assert.equal(parser.parse(decimals.formatAny(n))?.result, n, decimals.formatAny(n));
          }
        }
      });
    }
  }

  it("keeps the Time type and the ordinary USD currency formatter", function() {
    assert.equal(createFormatter("Time", { timeFormat: "HH:mm" }, { locale: "en-US" })
      .formatAny(14 * 3600 + 30 * 60), "14:30");
    assert.equal(new NumericFormatter("Numeric", { numMode: "currency", currency: "USD" },
      { locale: "en-US" }).formatAny(1234.5), "$1,234.50");
  });
});
