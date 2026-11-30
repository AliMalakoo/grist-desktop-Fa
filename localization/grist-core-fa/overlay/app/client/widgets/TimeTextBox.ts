/**
 * TimeTextBox - The widget for displaying Time (ساعت) columns. A plain text field, plus the one
 * thing the Time type adds to the right sidebar: a dropdown of preset clock formats. There is
 * no "custom format" entry -- the presets cover 24- and 12-hour clocks, with and without
 * seconds -- but the document's language still decides whether digits render Persian and
 * whether a 12-hour format writes ق.ظ/ب.ظ.
 */
import { GristDoc } from "app/client/components/GristDoc";
import { ViewFieldRec } from "app/client/models/entities/ViewFieldRec";
import { reportError } from "app/client/models/errors";
import { cssLabel, cssRow } from "app/client/ui/RightPanelStyles";
import { testId } from "app/client/ui2018/cssVars";
import { select } from "app/client/ui2018/menus";
import { NTextBox } from "app/client/widgets/NTextBox";
import { clockFormatOptions } from "app/common/timeOfDay";

import { DomContents, fromKo } from "grainjs";
import * as ko from "knockout";

export class TimeTextBox extends NTextBox {
  private _timeFormat: ko.PureComputed<string | null>;

  constructor(field: ViewFieldRec, options: object = {}) {
    super(field, options as any);

    // The stored option is the moment-style format string itself. Null means "mixed" when
    // several columns with different formats are selected at once, hence the nullable computed.
    const timeFormat = this.field.config.options.prop("timeFormat");
    this._timeFormat = this.autoDispose(ko.pureComputed({
      owner: this,
      read: (): string | null => timeFormat() ?? null,
      write: (val: string | null) => {
        if (val) { timeFormat.setAndSave(val).catch(reportError); }
      },
    }));
  }

  public buildConfigDom(gristDoc: GristDoc): DomContents {
    const disabled = this.field.config.options.disabled("timeFormat");
    const base = super.buildConfigDom(gristDoc);
    return [
      cssLabel("Time Format"),
      cssRow(
        select(
          fromKo(this._timeFormat),
          clockFormatOptions,
          { disabled: fromKo(disabled), defaultLabel: "Mixed format" },
        ),
        testId("Widget_timeFormat"),
      ),
      ...(Array.isArray(base) ? base : [base]),
    ] as any;
  }
}
