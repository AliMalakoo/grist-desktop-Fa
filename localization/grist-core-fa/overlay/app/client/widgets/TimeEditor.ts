/**
 * TimeEditor - Editor for the Time (ساعت) column type. A plain text field: times are short,
 * and the Persian users this fork serves are used to typing them. Accepts the same forms the
 * paste parser does -- "14:30", "2:30pm", "2:30 ب.ظ", Persian digits, seconds optional, and
 * hours past 24 (e.g. "26:30" for accumulated durations).
 */
import { FieldOptions } from "app/client/widgets/NewBaseEditor";
import { NTextEditor } from "app/client/widgets/NTextEditor";
import { peekDocSettingsLocale, shouldUseJalali } from "app/common/jalali";
import { DEFAULT_CLOCK_FORMAT, formatTimeOfDay, parseTimeOfDay } from "app/common/timeOfDay";

interface TimeWidgetOptions { timeFormat?: string, jalali?: boolean | null }

export class TimeEditor extends NTextEditor {
  constructor(options: FieldOptions) {
    // Swap in a formatted string in place of the raw seconds for the text input. options.state
    // (a draft) still wins, as usual.
    const widgetOpts = options.field.widgetOptionsJson.peek() as TimeWidgetOptions | undefined;
    const timeFormat = widgetOpts?.timeFormat ?? DEFAULT_CLOCK_FORMAT;
    let { editValue } = options;
    if (editValue === undefined && options.state === undefined && typeof options.cellValue === "number") {
      const jalali = shouldUseJalali(widgetOpts?.jalali, peekDocSettingsLocale(options.field.documentSettings));
      editValue = formatTimeOfDay(options.cellValue, timeFormat, jalali);
    }
    super({ ...options, editValue });
    this.textInput.setAttribute("placeholder", formatTimeOfDay(52200, timeFormat, false));
  }

  public getCellValue() {
    const text = this.textInput.value;
    const seconds = parseTimeOfDay(text);
    // On failure, return the text and let it become AltText -- the same fallback DateEditor uses.
    return seconds === undefined ? text : seconds;
  }
}
