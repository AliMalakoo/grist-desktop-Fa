import { FieldOptions } from "app/client/widgets/NewBaseEditor";
import { NTextEditor } from "app/client/widgets/NTextEditor";
import { peekDocSettingsLocale } from "app/common/jalali";

export class NumericEditor extends NTextEditor {
  constructor(protected options: FieldOptions) {
    if (options.editValue === undefined && typeof options.cellValue === "number") {
      // If opening a number for editing, we render it using the basic string representation (e.g.
      // no currency symbols or groupings), but it's important to use the right locale so that the
      // number can be parsed back (e.g. correct decimal separator).
      // Corrupt document settings must not take the numeric editor down either; an absent
      // locale is fine for NumberFormat (it just uses the runtime default).
      const locale = peekDocSettingsLocale(options.field.documentSettings);
      const fmt = new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 20 });
      const editValue = fmt.format(options.cellValue);
      options = { ...options, editValue };
    }
    super(options);
  }
}
