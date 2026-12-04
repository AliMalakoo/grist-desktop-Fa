import { GristDoc } from "app/client/components/GristDoc";
import { makeTestId } from "app/client/lib/domUtils";
import { makeT } from "app/client/lib/localization";
import { ColumnRec, ViewSectionRec } from "app/client/models/DocModel";
import { WidgetColumnMapping } from "app/client/models/entities/ViewSectionRec";
import { cssLabel, cssRow } from "app/client/ui/RightPanelStyles";
import { buttonSelect } from "app/client/ui2018/buttonSelect";
import { theme, vars } from "app/client/ui2018/cssVars";
import { IOptionFull, select } from "app/client/ui2018/menus";
import { saveModal } from "app/client/ui2018/modals";
import { ColumnToMapImpl } from "app/common/ColumnToMap";
import { isDateOnlyType } from "app/common/gristTypes";

import { Computed, dom, Observable, styled, UseCB } from "grainjs";
import moment from "moment-timezone";

const t = makeT("CalendarConfigModal");
const testId = makeTestId("test-calendar-setup-");

// Sentinel value used in the slot dropdowns to mean "make a new column for me". A string (not a
// number) on purpose: negative numbers are valid rowIds in some parts of Grist, so a numeric
// sentinel could collide with a real column; a string can't.
const CREATE_NEW = "create-new";

// Date-vs-DateTime is a single choice that drives both the type of any created start/end
// column and the default calendar view (see _perspectiveFor below).
type DateMode = "date" | "datetime";

// A slot select holds either a real column rowId (a positive number), the CREATE_NEW sentinel,
// or 0 for "none" (only the optional slots can be 0).
type SlotValue = number | typeof CREATE_NEW;

/**
 * Blocking setup dialog shown when a calendar widget is first added before its columns are
 * mapped. It lets the user pick or create the columns the calendar reads -- the start and end of
 * each event, the time of day when the date columns hold none, the title, and the category the
 * events are grouped and colored by -- and writes both the column mapping and the default view
 * back to the section.
 *
 * The mapping is stored the same way the right-panel picker stores it: as colRefs (rowIds)
 * under `viewSection.customDef.columnsMapping` (see CustomSectionConfig.ts). Column creation
 * goes through `viewSection.insertColumn`, and the whole thing is bundled so a single undo
 * reverts the new columns, the mapping and the view together.
 */
export function buildCalendarSetupModal(section: ViewSectionRec, gristDoc: GristDoc): void {
  saveModal((ctl, owner) => {
    // Date-only vs date+time. Defaults to date+time (week view), the common calendar case.
    const dateMode = Observable.create<DateMode>(owner, "datetime");

    // A summary table only accepts formula columns, and a column created here would get an empty
    // formula (so an empty calendar). Offer existing columns only; the user adds formula columns
    // (e.g. MIN($group.Date)) in the grid first.
    const isSummary = section.table.peek().summarySourceTable.peek() !== 0;

    // A locked table forbids adding columns, so - as with a summary - offer existing columns only.
    const canCreateColumns = !isSummary && !section.table.peek().disableAddRemoveColumns.peek();

    // Slot selections. Start/Title default to "create new"; the optional slots default to "none"
    // (0). A time slot stays "none" until the reader asks for one: a start column created here in
    // date+time mode is a DateTime, which already holds its own time of day, so a Time column
    // beside it would only contradict it.
    const firstSlot = canCreateColumns ? CREATE_NEW : 0;
    const startVal = Observable.create<SlotValue>(owner, firstSlot);
    const endVal = Observable.create<SlotValue>(owner, 0);
    const titleVal = Observable.create<SlotValue>(owner, firstSlot);
    const groupVal = Observable.create<SlotValue>(owner, 0);
    const startTimeVal = Observable.create<SlotValue>(owner, 0);
    const endTimeVal = Observable.create<SlotValue>(owner, 0);

    const dateCol = new ColumnToMapImpl({ name: "startDate", type: "Date,DateTime", strictType: true });
    const textCol = new ColumnToMapImpl({ name: "title", type: "Text", strictType: true });
    const timeCol = new ColumnToMapImpl({ name: "startTime", type: "Time", strictType: true });
    const choiceCol = new ColumnToMapImpl({ name: "type", type: "Choice,ChoiceList", strictType: true });

    // Existing columns of the section's table, by type group, as dropdown options.
    const dateColumns = Computed.create(owner, use =>
      use(section.columns).filter(col => dateCol.canByMapped(use(col.pureType))));
    const textColumns = Computed.create(owner, use =>
      use(section.columns).filter(col => textCol.canByMapped(use(col.pureType))));
    const timeColumns = Computed.create(owner, use =>
      use(section.columns).filter(col => timeCol.canByMapped(use(col.pureType))));
    const choiceColumns = Computed.create(owner, use =>
      use(section.columns).filter(col => choiceCol.canByMapped(use(col.pureType))));

    const createNewOption: IOptionFull<SlotValue>[] = !canCreateColumns ? [] :
      [{ value: CREATE_NEW, label: t("Create new column"), icon: "Plus" }];
    const noneOption: IOptionFull<SlotValue>[] = [{ value: 0, label: t("None") }];
    const columnOptions = (columns: Observable<ColumnRec[]>) =>
      Computed.create(owner, (use): IOptionFull<SlotValue>[] => [
        ...createNewOption,
        ...noneOption,
        ...use(columns).map(
          col => ({ value: col.getRowId(), label: use(col.label), icon: "FieldColumn" as const })),
      ]);
    const dateOptions = (includeNone: boolean) => Computed.create(owner, (use): IOptionFull<SlotValue>[] => [
      ...createNewOption,
      ...(includeNone ? noneOption : []),
      ...use(dateColumns).map(col => ({ value: col.getRowId(), label: use(col.label), icon: "FieldColumn" as const })),
    ]);
    const titleOptions = Computed.create(owner, (use): IOptionFull<SlotValue>[] => [
      ...createNewOption,
      ...noneOption,
      ...use(textColumns).map(col => ({ value: col.getRowId(), label: use(col.label), icon: "FieldColumn" as const })),
    ]);
    const timeOptions = columnOptions(timeColumns);
    const groupOptions = columnOptions(choiceColumns);

    // An existing Start column suggests the mode: a Date column reads as date-only, a DateTime as
    // date+time. It no longer decides it -- the toggle stays usable, because a Date column can
    // carry a time of day through a Time column beside it, and because a reader who wants the
    // week view should not have to change a column's type to get it.
    owner.autoDispose(startVal.addListener((val) => {
      const col = colFor(section, val);
      if (col) { dateMode.set(isDateOnlyType(col.pureType.peek()) ? "date" : "datetime"); }
    }));

    // Whether a slot's date column can hold no time of day: an existing Date column can't (and so
    // offers a Time column beside it); a DateTime column can; a column created here follows the
    // mode. Null for a slot with no column, which needs no time either.
    const resolvesDateOnly = (use: UseCB, val: SlotValue): boolean | null => {
      if (val === 0) { return null; }
      if (val === CREATE_NEW) { return use(dateMode) === "date"; }
      const col = colFor(section, val);
      return col ? isDateOnlyType(use(col.pureType)) : null;
    };

    // A time slot is offered only where it can mean something: beside a date column that holds no
    // time of day, in the mode that wants times. Everywhere else it would either repeat what a
    // DateTime column already says or contradict the date-only choice.
    const startTimeVisible = Computed.create(owner, use =>
      use(dateMode) === "datetime" && resolvesDateOnly(use, use(startVal)) === true);
    const endTimeVisible = Computed.create(owner, use =>
      use(dateMode) === "datetime" && resolvesDateOnly(use, use(endVal)) === true);

    // Whether the events a slot describes happen at a time of day: a DateTime column says so
    // itself, a Date column says so through the Time column mapped beside it.
    const slotHasTime = (use: UseCB, dateVal: SlotValue, timeVal: SlotValue): boolean | null => {
      const dateOnly = resolvesDateOnly(use, dateVal);
      if (dateOnly === null) { return null; }
      return dateOnly ? (timeVal !== 0) : true;
    };

    // Mixed-flavor guard: if Start and End disagree about carrying a time (one a DateTime, the
    // other a bare Date), the grid can't draw them consistently, so block save with an inline
    // message. This covers a new column vs an existing one too, since a new column's type follows
    // the date/time toggle, and a Date column with a Time column beside it counts as timed.
    const mixedTypeError = Computed.create(owner, (use) => {
      const start = slotHasTime(use, use(startVal), use(startTimeVal));
      const end = slotHasTime(use, use(endVal), use(endTimeVal));
      if (start === null || end === null) { return ""; }
      if (start !== end) {
        return t("Start and end must be the same date type.");
      }
      return "";
    });

    // Whether the start of an event carries a time of day, which decides the view the calendar
    // opens in: the week view for timed events, the month view for events that last whole days.
    const startHasTime = Computed.create(owner, use =>
      slotHasTime(use, use(startVal), use(startTimeVal)));

    const noDateColumns = Computed.create(owner, use => isSummary && use(dateColumns).length === 0);
    const noTextColumns = Computed.create(owner, use => isSummary && use(textColumns).length === 0);

    // Only Start is required: unset means the "none" slot value 0. CREATE_NEW and any real
    // rowId both count as set.
    const saveDisabled = Computed.create(owner, use =>
      use(startVal) === 0 || Boolean(use(mixedTypeError)));

    async function resolveColumn(val: SlotValue, type: string, label: string): Promise<number | null> {
      if (val === 0) { return null; }
      if (val === CREATE_NEW) {
        const info = await section.insertColumn(null, { colInfo: { type, label }, nestInActiveBundle: true });
        return info.colRef;
      }
      return val;
    }

    async function saveFunc() {
      const mode = dateMode.get();
      // A bare "DateTime" makes the engine default to America/New_York; created columns must carry
      // the doc timezone (same convention as TypeConversion.addColTypeSuffix) so the grid, formulas
      // and exports agree with what the calendar renders.
      //
      // The doc timezone can be missing: _grist_DocInfo.timezone defaults to the empty string for
      // documents whose row was never filled in, and an empty (or invented) zone would create a
      // "DateTime:" column of a broken type -- its dates and times then render wrong in the grid
      // and in this very calendar, which is the date-and-time trouble this setup dialog must not
      // cause. Fall back to UTC so a created date+time column is always a valid, well-defined type.
      const docTz = gristDoc.docInfo.timezone.peek();
      const tz = (docTz && moment.tz.zone(docTz)) ? docTz : "UTC";
      const dateType = mode === "date" ? "Date" : `DateTime:${tz}`;
      // insertColumn passes nestInActiveBundle:true, so with this outer bundle active each new
      // column folds into the single "Configure calendar" action. One undo then backs out the
      // columns, the mapping and the view together, and a failed mapping write leaves no orphans.
      await gristDoc.docData.bundleActions("Configure calendar", async () => {
        const startRef = await resolveColumn(startVal.get(), dateType, t("Start"));
        const endRef = await resolveColumn(endVal.get(), dateType, t("End"));
        const titleRef = await resolveColumn(titleVal.get(), "Text", t("Title"));
        const groupRef = await resolveColumn(groupVal.get(), "Choice", t("Grouping"));
        // A hidden time slot is not offered and must not be written, whatever it was left holding
        // from when it was visible.
        const startTimeRef = startTimeVisible.get() ?
          await resolveColumn(startTimeVal.get(), "Time", t("Start time")) : null;
        const endTimeRef = endTimeVisible.get() ?
          await resolveColumn(endTimeVal.get(), "Time", t("End time")) : null;
        const existing = section.customDef.columnsMapping.peek() || {};
        const mapping: WidgetColumnMapping = { ...existing, startDate: startRef };
        setSlot(mapping, "endDate", endRef);
        setSlot(mapping, "title", titleRef);
        setSlot(mapping, "type", groupRef);
        setSlot(mapping, "startTime", startTimeRef);
        setSlot(mapping, "endTime", endTimeRef);
        await section.customDef.columnsMapping.setAndSave(mapping);
        await section.optionsObj.prop("calendarViewPerspective").setAndSave(perspectiveFor(startHasTime.get()));
      });
    }

    return {
      title: t("Set up calendar"),
      saveLabel: t("Add calendar"),
      width: "fixed-wide",
      saveDisabled,
      saveFunc,
      body: dom("div",
        cssHelpText(t("Pick the columns that hold your event dates and titles, or create new ones.")),
        cssLabel(t("Dates")),
        cssRow(
          buttonSelect<DateMode>(dateMode, [
            { value: "date", label: t("Date only") },
            { value: "datetime", label: t("Date + time") },
          ], testId("mode")),
        ),
        cssLabel(t("Start")),
        cssRow(select(startVal, dateOptions(false), { defaultLabel: t("Select a column") }), testId("start")),
        dom.maybe(noDateColumns, () => cssRow(cssError(
          t("This summary table has no date column. Add a formula column such as MIN($group.Date) first."),
          testId("summary-hint"),
        ))),
        // The time of day, for a start column that holds a date and nothing else.
        dom.maybe(startTimeVisible, () => [
          cssLabel(t("Start time")),
          cssRow(
            select(startTimeVal, timeOptions, { defaultLabel: t("None") }),
            testId("start-time"),
          ),
          cssRow(cssHint(t("When in the day the event starts."))),
        ]),
        cssLabel(t("End (optional)")),
        cssRow(select(endVal, dateOptions(true), { defaultLabel: t("None") }), testId("end")),
        dom.maybe(endTimeVisible, () => [
          cssLabel(t("End time")),
          cssRow(
            select(endTimeVal, timeOptions, { defaultLabel: t("None") }),
            testId("end-time"),
          ),
          cssRow(cssHint(t("When in the day the event ends."))),
        ]),
        cssLabel(t("Title (optional)")),
        cssRow(select(titleVal, titleOptions, { defaultLabel: t("None") }), testId("title")),
        dom.maybe(noTextColumns, () => cssRow(cssError(
          t("This summary table has no text column. Events will show without labels."),
          testId("summary-title-hint"),
        ))),
        // The column events are grouped and colored by: each of its choices paints the events that
        // carry it (see getCalendarColumns in CalendarWrapper.ts).
        cssLabel(t("Grouping (optional)")),
        cssRow(select(groupVal, groupOptions, { defaultLabel: t("None") }), testId("grouping")),
        cssRow(cssHint(t("A choice column. Each choice colors the events it is set on."))),
        dom.maybe(mixedTypeError, msg => cssError(msg, testId("error"))),
      ),
    };
  }, { noClickAway: true });
}

// Writes one slot of the mapping, dropping the key when the slot is unset: an absent key means
// "not mapped", while a null would be read as a mapping to nothing.
function setSlot(mapping: WidgetColumnMapping, key: keyof WidgetColumnMapping, colRef: number | null) {
  if (colRef) {
    mapping[key] = colRef;
  } else {
    delete mapping[key];
  }
}

// Timed events get the week view, where the hour grid means something; events that last whole days
// get the month view, where a day is a box and a box is what an all-day event needs.
function perspectiveFor(hasTime: boolean | null): "month" | "week" {
  return hasTime ? "week" : "month";
}

// True when a slot value points at a real, existing column (a positive rowId), as opposed to
// "none" (0) or the "create new" sentinel (a string).
function isRealColumn(val: SlotValue): val is number {
  return typeof val === "number" && val > 0;
}

// Returns the existing ColumnRec for a slot value, or null for "none"/"create new".
function colFor(section: ViewSectionRec, val: SlotValue): ColumnRec | null {
  return isRealColumn(val) ? section.columns.peek().find(c => c.getRowId() === val) || null : null;
}

const cssHelpText = styled("div", `
  color: ${theme.lightText};
  margin-bottom: 16px;
`);

// A quiet line under a slot, saying what it is for. Smaller and lighter than a label, since it
// explains rather than names.
const cssHint = styled("div", `
  color: ${theme.lightText};
  font-size: ${vars.xsmallFontSize};
`);

const cssError = styled("div", `
  color: ${theme.errorText};
  margin-top: 8px;
`);
