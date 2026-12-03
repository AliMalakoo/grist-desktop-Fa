/**
 * A Jalali (هجری شمسی) calendar for documents whose calendar is the Persian one. It replaces the
 * ToastUI grid (CalendarWrapper) when shouldUseJalali() is in force: the layout, the month
 * arithmetic and the labels are Jalali, and the whole widget runs right-to-left, Saturday first,
 * Friday last.
 *
 * Why a second engine rather than a reskin of TUI: ToastUI's month matrix is computed from the
 * Gregorian "current month", and a Jalali month does not line up with any Gregorian month. There
 * is no option to hand it a different date matrix, so the grid itself had to be reimplemented.
 * What is deliberately kept from the TUI engine is everything Grist needs around the grid: the
 * CalendarWidget interface (which CalendarView and CalendarRenderer talk to), the event model (the
 * EventObject shape the renderer builds, with the same row ids), the TZDate handles the date index
 * works with, and the draw/select/count surface.
 *
 * Scope, by design:
 *   - Month view: 6 rows x 7 columns, Saturday to Friday. Events appear as chips inside the day
 *     cells, three visible per cell and the rest folded behind a "+N more" popover. Multi-day
 *     events repeat their chip on every day they cover.
 *   - Week view: seven day columns, شنبه..جمعه. An hour gutter runs down the RIGHT side (RTL),
 *     00:00 at the top to 23:00, all times in Persian digits. Timed events are laid out on a real
 *     time grid, side by side when they overlap; all-day events live in a strip above the grid.
 *     Dragging down an empty stretch of a column creates an event whose day comes from the column
 *     and whose span runs from the lower hour to the higher (the drag may go upwards too); the
 *     times snap to 15 minutes.
 *   - Day view: the same time grid with a single day.
 *   - There is no drag-to-move or drag-to-resize. Creation happens on double-click (all-day in
 *     month view, 09:00-10:00 otherwise) or by dragging on the week/day grid; editing happens
 *     through the Record Card that a double-click on an event opens, as everywhere else in Grist.
 *
 * Digits and names in the grid and the title are Persian, always: a reader opening this widget
 * chose the Jalali calendar, so آذر ۱۴۰۵ and ۲۷ are what they expect, regardless of the digits
 * used elsewhere in the document.
 */
import { CalendarDate } from "app/client/components/CalendarSource";
import { CalendarHost, CalendarWidget, Perspective, PERSPECTIVES } from "app/client/components/CalendarWrapper";
import { loadToastUICalendar, ToastUICalendarModule } from "app/client/lib/imports";
import { detectCurrentLang } from "app/client/lib/localization";
import { reportError } from "app/client/models/errors";
import { theme } from "app/client/ui2018/cssVars";
import {
  addJalaliMonths, gregorianToJalali, JALALI_MONTHS_FA, JALALI_WEEKDAYS_FA,
  JALALI_WEEKDAYS_SHORT_FA,
  jalaliToday, jalaliToGregorian, jalaliToUnixDays, jalaliWeekdayIndex, toPersianDigits, unixDaysToJalali,
} from "app/common/jalali";

import { Disposable, dom, styled } from "grainjs";

import type { EventObject, TZDate } from "@toast-ui/calendar";

// The interface of this widget is Persian by design (it only mounts in Jalali mode), so its
// strings are Persian literals; the fork does not invent i18n keys (see docs/UPSTREAM.md).
const ALL_DAY = "تمام‌روز";
const moreLabel = (count: number) => `+${toPersianDigits(String(count))} مورد دیگر`;

const DAY_MS = 24 * 60 * 60 * 1000;
const CHIP_LIMIT = 3;
const DAYS_IN_GRID = 42;
// Week/day time grid geometry. One hour row is HOUR_PX tall and the drag snap is SNAP_MIN minutes.
const HOUR_PX = 48;
const SNAP_MIN = 15;
const MIN_EVENT_PX = 18;
// The hour the week/day grid opens at. The grid covers the whole day so that nothing is
// unreachable, but it is scrolled to 7:00 on opening: the top of a 24-hour grid is the middle of
// the night, which is where no reader's day starts. The Toast UI engine does the same (see
// OPENING_HOUR in CalendarWrapper.ts), so the two engines open at the same place.
const OPENING_HOUR = 7;

// One day the widget can show: a local-midnight anchor for the date arithmetic, the Jalali date
// it stands for, and whether it belongs to the displayed month (a month view always has cells
// from the months either side).
interface DayCell {
  date: Date;        // local midnight
  jy: number;
  jm: number;
  jd: number;
  inMonth: boolean;
  isToday: boolean;
  key: string;       // dayKey(date) — the same format CalendarRenderer uses for hidden counts
  dayStartMs: number;
  dayEndMs: number;
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// The 1st of the given Jalali month, as a local-midnight Date together with the Jalali day count
// of the Saturday that opens the 6-row grid around it.
function monthGridStart(j: { jy: number; jm: number }): { start: Date; startUd: number } {
  const wd1 = jalaliWeekdayIndex(j.jy, j.jm, 1);
  const firstUd = jalaliToUnixDays(j.jy, j.jm, 1);
  const g = jalaliToGregorian(j.jy, j.jm, 1);
  const start = new Date(g.gy, g.gm - 1, g.gd - wd1);
  return { start, startUd: firstUd - wd1 };
}

// The Jalali date and grid position of cell `index` of a grid that opened at `gridStart` on
// Jalali day `startUd`. Gregorian and Jalali arithmetic stay in step because both index the same
// day count.
function cellAt(gridStart: Date, startUd: number, index: number): DayCell {
  const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index);
  const jd = unixDaysToJalali(startUd + index);
  const today = jalaliToday();
  const dayStart = startOfDay(date);
  return {
    date: dayStart,
    jy: jd.jy,
    jm: jd.jm,
    jd: jd.jd,
    inMonth: true,
    isToday: jd.jy === today.jy && jd.jm === today.jm && jd.jd === today.jd,
    key: dayKey(dayStart),
    dayStartMs: dayStart.getTime(),
    dayEndMs: dayStart.getTime() + DAY_MS,
  };
}

export class JalaliCalendar extends Disposable implements CalendarWidget {
  /**
   * Loads the TUI module, but only for its TZDate class: the date index (CalendarSource) works
   * with TZDate instances, and reusing the same class keeps the write path identical to the
   * Gregorian engine. No TUI calendar is created.
   */
  public static async load(
    host: CalendarHost, container: HTMLElement, titleDom: HTMLElement, perspective: Perspective,
  ): Promise<JalaliCalendar | null> {
    const { TZDate: TZDateCtor } = await loadToastUICalendar();
    if (host.isDisposed()) { return null; }
    return new JalaliCalendar(TZDateCtor, host, container, titleDom, perspective);
  }

  private _root: HTMLElement;
  private _tzDateCtor: ToastUICalendarModule["TZDate"];

  private _view: Perspective;
  // Where the week/day hour grid is scrolled to. The grid is rebuilt from scratch on every
  // render, so the offset is remembered here; null means "open at OPENING_HOUR" (the first paint,
  // and every time the reader navigates).
  private _hourScrollTop: number | null = null;
  // The day the widget is anchored on (a month view shows the month containing it).
  private _anchor: Date;
  private _readOnly: boolean;

  // Drag-to-create state for the month view: the day (local-midnight ms) the drag started on
  // and the day under the pointer last. Null outside a drag.
  private _dragAnchorMs: number | null = null;
  private _dragCurrentMs: number | null = null;
  private _dragCleanup: (() => void) | null = null;
  // Drag-to-create state for the week/day time grid: the column the drag started in, the minutes
  // (0..1440) it started and ended at, and the selection element drawn inside the column.
  private _tgDrag: {
    dayMs: number;
    startMin: number;
    currentMin: number;
    selection: HTMLElement;
    label: HTMLElement;
  } | null = null;

  private _tgCleanup: (() => void) | null = null;

  // The events the renderer has drawn, keyed by row id. Everything the widget paints comes from
  // this map; it owns no other copy of the data.
  private _events = new Map<number, EventObject>();
  private _selectedId: number | null = null;
  // The "+N more" popover; kept out of the grainjs tree on purpose (it is absolutely positioned,
  // and outside-click dismissal is handled by a document listener).
  private _popover: HTMLElement | null = null;
  private _closePopoverOnClick: ((ev: MouseEvent) => void) | null = null;

  private constructor(
    TZDateCtor: ToastUICalendarModule["TZDate"],
    private _host: CalendarHost,
    private _container: HTMLElement,
    private _titleDom: HTMLElement,
    perspective: Perspective,
  ) {
    super();
    this._view = perspective;
    this._anchor = startOfDay(new Date());
    this._readOnly = this._host.isReadOnly();
    this._tzDateCtor = TZDateCtor;

    this._container.setAttribute("dir", "rtl");
    this._container.classList.add("jcal");
    this._root = cssJcalRoot();
    this._container.appendChild(this._root);

    // Delegated interaction: the DOM inside the root is rebuilt on every render, so listeners
    // belong one level up.
    this._root.addEventListener("click", ev => this._onClick(ev));
    this._root.addEventListener("dblclick", ev => this._onDoubleClick(ev));
    this._root.addEventListener("mousedown", ev => this._onMouseDown(ev));

    this.onDispose(() => {
      this._closePopover();
      this._cancelDrag();
      this._root.remove();
      this._container.classList.remove("jcal");
      this._container.removeAttribute("dir");
    });

    this.render();
  }

  // ---------------------------------------------------------------- CalendarWidget

  public tzDate(date: CalendarDate): TZDate {
    return new this._tzDateCtor(date as never) as unknown as TZDate;
  }

  public getViewName(): Perspective { return this._view; }

  // The month view folds what overflows a cell into "+N more"; the week/day time grid draws every
  // timed event in its own lane, and the all-day strip folds only its own overflow into a popover,
  // so no view hides events the way the old agenda list did (the 20-per-day cap lived there).
  public capsEventsPerDay(): boolean { return false; }

  public getDate(): TZDate { return this.tzDate(this._anchor); }

  public setDate(date: Date | TZDate) {
    this._anchor = startOfDay(new Date(date.valueOf()));
    this.render();
  }

  public getVisibleRange(): { fromMs: number; toMs: number } {
    const first = this._gridStart();
    const spanDays = this._view === "month" ? DAYS_IN_GRID : (this._view === "week" ? 7 : 1);
    return { fromMs: first.start.getTime(), toMs: first.start.getTime() + spanDays * DAY_MS - 1 };
  }

  /**
   * Redraws the calendar. `keepHourScroll` is false for the render that follows navigation (a new
   * day, week or view): the hour grid then opens at OPENING_HOUR rather than where the grid being
   * replaced was left.
   */
  public render(keepHourScroll = true) {
    this._cancelDrag();
    this._closePopover();
    this._titleDom.textContent = this._titleText();
    if (this._view === "month") {
      this._renderMonth();
    } else {
      this._renderAgenda(this._view === "week" ? 7 : 1, keepHourScroll);
    }
    this._repaintSelected();
  }

  public setTheme() { this.render(); }

  public setReadOnly(isReadOnly: boolean) { this._readOnly = isReadOnly; }

  public updateTitle() { this._titleDom.textContent = this._titleText(); }

  public changeView(view: Perspective) {
    if (!PERSPECTIVES.includes(view)) { return; }
    this._view = view;
    this.updateUIAfterNavigation();
  }

  public go(method: "prev" | "next" | "today") {
    const a = this._anchor;
    if (method === "today") {
      this._anchor = startOfDay(new Date());
    } else {
      const sign = method === "next" ? 1 : -1;
      this._anchor = this._view === "month" ?
        moveJalaliMonth(this._anchor, sign) :
        new Date(a.getFullYear(), a.getMonth(), a.getDate() + sign * (this._view === "week" ? 7 : 1));
    }
    this.updateUIAfterNavigation();
  }

  public updateUIAfterNavigation() {
    // A new day, week or view is drawn from scratch: put the reader back at the start of the
    // working day rather than wherever the grid they left was scrolled to.
    this._hourScrollTop = null;
    this.render(false);
    // The host draws whatever entered the new range, so the accent goes on afterwards. It has to
    // be painted again even for an event that stayed on screen, because render() rebuilds the
    // DOM and would otherwise lose the selection class.
    this._host.onNavigate();
    this._repaintSelected();
  }

  public createEvents(events: EventObject[]) {
    for (const event of events) {
      if (event.id === undefined) { continue; }
      this._events.set(Number(event.id), event);
    }
    this.render();
  }

  public updateEvent(rowId: number, event: EventObject) {
    this._events.set(rowId, event);
    this.render();
  }

  public deleteEvent(rowId: number) {
    this._events.delete(rowId);
    this.render();
  }

  public clearEvents() {
    this._events.clear();
    this.render();
  }

  // eslint-disable-next-line @typescript-eslint/no-redundant-type-constituents -- upstream EventObject resolves to any
  public getEvent(rowId: number): EventObject | null {
    return this._events.get(rowId) ?? null;
  }

  public setSelected(rowId: number | null) {
    this._selectedId = rowId;
    this._repaintSelected();
  }

  // Nothing is hidden behind a counter any more: timed events get their own lanes and the
  // all-day strip folds overflow into a popover locally. Kept to satisfy CalendarWidget.
  public setHiddenCounts(_hiddenPerDay: Map<string, number>) {
    // intentionally empty
  }

  // ---------------------------------------------------------------- grid math

  // The Saturday the visible grid begins on, and its Jalali day count. One, seven and no Jalali
  // month ever starts elsewhere: the week view opens on the شنبه of the anchor's week, the day
  // view is the anchor itself, and the month view opens on the شنبه of the week containing the
  // 1st of the anchor's month.
  private _gridStart(): { start: Date; startUd: number } {
    const a = this._anchor;
    const j = gregorianToJalali(a.getFullYear(), a.getMonth() + 1, a.getDate());
    if (this._view === "month") { return monthGridStart(j); }
    const wd = this._view === "week" ? jalaliWeekdayIndex(j.jy, j.jm, j.jd) : 0;
    const start = new Date(a.getFullYear(), a.getMonth(), a.getDate() - wd);
    return { start, startUd: jalaliToUnixDays(j.jy, j.jm, j.jd) - wd };
  }

  private _cells(): DayCell[] {
    const { start, startUd } = this._gridStart();
    const count = this._view === "month" ? DAYS_IN_GRID : (this._view === "week" ? 7 : 1);
    const j = gregorianToJalali(this._anchor.getFullYear(), this._anchor.getMonth() + 1, this._anchor.getDate());
    const cells: DayCell[] = [];
    for (let i = 0; i < count; i++) {
      const cell = cellAt(start, startUd, i);
      cell.inMonth = this._view !== "month" || (cell.jm === j.jm && cell.jy === j.jy);
      cells.push(cell);
    }
    return cells;
  }

  private _titleText(): string {
    const a = this._anchor;
    const j = gregorianToJalali(a.getFullYear(), a.getMonth() + 1, a.getDate());
    const yearText = toPersianDigits(String(j.jy));
    if (this._view === "month") {
      return `${JALALI_MONTHS_FA[j.jm - 1]} ${yearText}`;
    }
    if (this._view === "day") {
      return `${JALALI_WEEKDAYS_FA[jalaliWeekdayIndex(j.jy, j.jm, j.jd)]} ` +
        `${toPersianDigits(String(j.jd))} ${JALALI_MONTHS_FA[j.jm - 1]} ${yearText}`;
    }
    // Week: the شنبه..جمعه range of the week containing the anchor.
    const { startUd } = this._gridStart();
    const startJ = unixDaysToJalali(startUd);
    const endJ = unixDaysToJalali(startUd + 6);
    const dayName = (d: { jy: number; jm: number; jd: number }) =>
      `${toPersianDigits(String(d.jd))} ${JALALI_MONTHS_FA[d.jm - 1]}`;
    if (startJ.jy === endJ.jy) {
      return `${dayName(startJ)} – ${dayName(endJ)} ${toPersianDigits(String(endJ.jy))}`;
    }
    return `${dayName(startJ)} ${toPersianDigits(String(startJ.jy))} – ` +
      `${dayName(endJ)} ${toPersianDigits(String(endJ.jy))}`;
  }

  // ---------------------------------------------------------------- month view

  private _renderMonth() {
    const cells = this._cells();
    const eventsByDay = this._eventsByDay(cells);

    const grid = dom("div.jcal_grid");
    for (const name of JALALI_WEEKDAYS_SHORT_FA) {
      grid.appendChild(dom("div.jcal_weekday", name));
    }
    for (const cell of cells) {
      const events = eventsByDay.get(cell.dayStartMs) ?? [];
      const cls = "jcal_cell" + (cell.inMonth ? "" : " jcal_cell_outside") + (cell.isToday ? " jcal_cell_today" : "");
      const cellEl = dom(
        "div." + cls.split(" ").join("."),
        { "data-date": dataDate(cell.date) },
      );
      cellEl.appendChild(dom(
        "div.jcal_daynum",
        dom("span.jcal_daynum_value", toPersianDigits(String(cell.jd))),
      ));
      const eventWrap = dom("div.jcal_cell_events");
      const visible = events.slice(0, CHIP_LIMIT);
      for (const event of visible) {
        eventWrap.appendChild(this._chip(event, "jcal_chip_month"));
      }
      const hidden = events.length - visible.length;
      if (hidden > 0) {
        eventWrap.appendChild(dom(
          "button.jcal_more",
          dom.text(moreLabel(hidden)),
          dom.on("click", (ev) => {
            ev.stopPropagation();
            this._openDayPopover(ev.currentTarget as HTMLElement, cell, events);
          }),
        ));
      }
      cellEl.appendChild(eventWrap);
      grid.appendChild(cellEl);
    }
    this._root.replaceChildren(grid);
  }

  // ---------------------------------------------------------------- week & day (time grid)

  // One day header cell, shared by the head row of the time grid.
  private _colHead(cell: DayCell): HTMLElement {
    return dom(
      "div.jcal_colhead",
      dom("div.jcal_colhead_name", JALALI_WEEKDAYS_FA[jalaliWeekdayIndex(cell.jy, cell.jm, cell.jd)]),
      dom(
        "div.jcal_colhead_date",
        dom("span.jcal_colhead_num", toPersianDigits(String(cell.jd))),
        dom("span.jcal_colhead_month", ` ${JALALI_MONTHS_FA[cell.jm - 1]}`),
      ),
    );
  }

  // The grid template repeated by the head, the all-day strip and the hour grid, so the three
  // stay in register: the 44px gutter is on the right (RTL, first column) and the day columns
  // flow from شنبه to جمعه right to left.
  private _gridColumns(columns: 1 | 7): string {
    const days = columns === 1 ? "minmax(0, 1fr)" : "repeat(7, minmax(0, 1fr))";
    return `44px ${days}`;
  }

  private _renderAgenda(columns: 1 | 7, keepHourScroll: boolean) {
    // The hour grid is about to be rebuilt, so the offset the reader left it at is read back from
    // the body being replaced. A body that could not scroll (its container is hidden) says nothing
    // about where they were, and leaves the offset already intended in place.
    const previousBody = keepHourScroll ?
      this._root.querySelector<HTMLElement>(".jcal_tg_body") : null;
    if (previousBody && previousBody.scrollHeight > previousBody.clientHeight) {
      this._hourScrollTop = previousBody.scrollTop;
    }

    const cells = this._cells();
    const eventsByDay = this._eventsByDay(cells);
    const template = this._gridColumns(columns);
    const isDay = columns === 1;

    const wrap = dom("div.jcal_tg" + (isDay ? ".jcal_tg_day_view" : ""));

    const head = dom("div.jcal_tg_head");
    head.style.gridTemplateColumns = template;
    head.appendChild(dom("div.jcal_tg_gutter_cell"));
    for (const cell of cells) { head.appendChild(this._colHead(cell)); }
    wrap.appendChild(head);

    const allDay = this._renderAllDayStrip(cells, eventsByDay, template, isDay);
    wrap.appendChild(allDay);

    // Scrollable body with the hour grid. An event with no time of day lands in the all-day strip
    // above it, and the hours below are still there to read (and to drag a new event onto).
    const body = dom("div.jcal_tg_body");
    const grid = dom("div.jcal_tg_grid");
    grid.style.gridTemplateColumns = template;
    const totalHeight = 24 * HOUR_PX;

    const gutter = dom("div.jcal_tg_gutter");
    gutter.style.height = `${totalHeight}px`;
    for (let h = 0; h < 24; h++) {
      const label = dom(
        "div.jcal_tg_hour" + (h === 0 ? ".jcal_tg_hour_first" : ""),
        toPersianDigits(`${String(h).padStart(2, "0")}:۰۰`),
      );
      label.style.top = `${h * HOUR_PX}px`;
      gutter.appendChild(label);
    }
    grid.appendChild(gutter);

    for (const cell of cells) {
      const timed = (eventsByDay.get(cell.dayStartMs) ?? []).filter(e => !e.isAllday);
      const colEl = dom(
        "div.jcal_tg_day" + (cell.isToday ? ".jcal_tg_day_today" : ""),
        { "data-date": dataDate(cell.date) },
      );
      colEl.style.height = `${totalHeight}px`;
      for (const el of this._layoutTimedEvents(timed, cell)) { colEl.appendChild(el); }
      grid.appendChild(colEl);
    }

    body.appendChild(grid);
    wrap.appendChild(body);
    this._root.replaceChildren(wrap);
    // Open at the start of the working day rather than at midnight, and keep the reader where they
    // scrolled to when the grid is only redrawn (a data change or a resize rebuilds it). The body
    // is in the DOM by now and its scroll height is known, so one assignment is enough (the Toast
    // UI engine needs several because it renders through Preact). While the calendar is not laid
    // out nothing can be scrolled, so the intended offset is kept for the render that follows.
    const target = this._hourScrollTop ?? OPENING_HOUR * HOUR_PX;
    body.scrollTop = target;
    this._hourScrollTop = body.scrollHeight > body.clientHeight ? body.scrollTop : target;
  }

  private _renderAllDayStrip(
    cells: DayCell[],
    eventsByDay: Map<number, EventObject[]>,
    template: string,
    isDay: boolean,
  ): HTMLElement {
    const strip = dom("div.jcal_tg_allday" + (isDay ? ".jcal_tg_allday_day" : ""));
    strip.style.gridTemplateColumns = template;
    strip.appendChild(dom("div.jcal_tg_allday_label", ALL_DAY));
    for (const cell of cells) {
      const allDay = (eventsByDay.get(cell.dayStartMs) ?? []).filter(e => Boolean(e.isAllday));
      const cellEl = dom("div.jcal_tg_allday_cell", { "data-date": dataDate(cell.date) });
      const visible = allDay.slice(0, CHIP_LIMIT);
      for (const event of visible) { cellEl.appendChild(this._chip(event, "jcal_chip_month")); }
      const hidden = allDay.length - visible.length;
      if (hidden > 0) {
        cellEl.appendChild(dom(
          "button.jcal_more",
          dom.text(moreLabel(hidden)),
          dom.on("click", (ev) => {
            ev.stopPropagation();
            this._openDayPopover(ev.currentTarget as HTMLElement, cell, allDay);
          }),
        ));
      }
      strip.appendChild(cellEl);
    }
    return strip;
  }

  // Places the timed events of one day into the grid: one lane per set of overlapping events,
  // side by side from the right edge (RTL). Events that run partway into the day are clamped to
  // the part they actually cover.
  private _layoutTimedEvents(events: EventObject[], cell: DayCell): HTMLElement[] {
    const segs: { event: EventObject, s: number, e: number, lane?: number }[] = [];
    for (const event of events) {
      const s = Math.max(eventStartDate(event).getTime(), cell.dayStartMs);
      const e = Math.min(eventEndDate(event).getTime(), cell.dayEndMs);
      if (e > s) { segs.push({ event, s, e }); }
    }
    segs.sort((a, b) => (a.s - b.s) || ((b.e - b.s) - (a.e - a.s)));

    const out: HTMLElement[] = [];
    let index = 0;
    while (index < segs.length) {
      // A cluster: every event that overlaps the running span of the ones before it.
      let end = segs[index].e;
      let last = index;
      while (last + 1 < segs.length && segs[last + 1].s < end) {
        last += 1;
        end = Math.max(end, segs[last].e);
      }
      const laneEnds: number[] = [];
      for (const seg of segs.slice(index, last + 1)) {
        let lane = laneEnds.findIndex(endT => endT <= seg.s);
        if (lane === -1) { lane = laneEnds.length; laneEnds.push(seg.e); } else { laneEnds[lane] = seg.e; }
        seg.lane = lane;
      }
      const lanes = laneEnds.length;
      for (const seg of segs.slice(index, last + 1)) {
        const top = ((seg.s - cell.dayStartMs) / DAY_MS) * 24 * HOUR_PX;
        const height = Math.max(MIN_EVENT_PX, ((seg.e - seg.s) / DAY_MS) * 24 * HOUR_PX - 2);
        out.push(this._timedEventEl(seg.event, top, height, lanes, seg.lane!));
      }
      index = last + 1;
    }
    return out;
  }

  private _timedEventEl(
    event: EventObject, top: number, height: number, lanes: number, lane: number,
  ): HTMLElement {
    const width = 100 / lanes;
    const el = dom(
      "button.jcal_tg_event",
      { "data-event-id": String(event.id) },
      dom.style("--jcal-bg", event.backgroundColor ?? theme.inputReadonlyBorder.toString()),
      dom.style("--jcal-fg", event.color ?? theme.text.toString()),
      dom.style("top", `${top}px`),
      dom.style("height", `${height}px`),
      dom.style("right", `${lane * width}%`),
      dom.style("width", `calc(${width}% - 2px)`),
    );
    if (height >= 34) {
      el.appendChild(dom(
        "span.jcal_tg_event_time",
        `${formatTime(eventStartDate(event))} – ${formatTime(eventEndDate(event))}`,
      ));
    }
    el.appendChild(dom("span.jcal_tg_event_title", event.title ?? ""));
    return el;
  }

  // ---------------------------------------------------------------- chips and popover

  private _chip(event: EventObject, extraClass: string): HTMLElement {
    return dom(
      "button.jcal_chip." + extraClass,
      { "data-event-id": String(event.id) },
      dom.style("--jcal-bg", event.backgroundColor ?? theme.inputReadonlyBorder.toString()),
      dom.style("--jcal-fg", event.color ?? theme.text.toString()),
      dom("span.jcal_chip_title", event.title ?? ""),
    );
  }

  private _openDayPopover(anchor: HTMLElement, cell: DayCell, events: EventObject[]) {
    this._closePopover();
    const pop = dom("div.jcal_popover", { role: "dialog" });
    pop.appendChild(dom(
      "div.jcal_popover_title",
      `${JALALI_WEEKDAYS_FA[jalaliWeekdayIndex(cell.jy, cell.jm, cell.jd)]} ` +
      `${toPersianDigits(String(cell.jd))} ${JALALI_MONTHS_FA[cell.jm - 1]} ${toPersianDigits(String(cell.jy))}`,
    ));
    for (const event of events) { pop.appendChild(this._chip(event, "jcal_chip_popover")); }
    const containerRect = this._root.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    const width = Math.min(260, Math.max(180, containerRect.width - 16));
    pop.style.position = "absolute";
    pop.style.top = `${anchorRect.bottom - containerRect.top + 4}px`;
    pop.style.width = `${width}px`;
    // Keep the popover inside the widget horizontally.
    const right = Math.max(8, Math.min(containerRect.width - width - 8, containerRect.right - anchorRect.right));
    pop.style.right = `${right}px`;
    this._root.appendChild(pop);
    this._popover = pop;
    this._closePopoverOnClick = (ev: MouseEvent) => {
      if (this._popover && !this._popover.contains(ev.target as Node)) { this._closePopover(); }
    };
    // Defer so the click that opened the popover does not close it again.
    setTimeout(() => {
      if (this._closePopoverOnClick) { document.addEventListener("mousedown", this._closePopoverOnClick, true); }
    }, 0);
  }

  private _closePopover() {
    if (this._closePopoverOnClick) {
      document.removeEventListener("mousedown", this._closePopoverOnClick, true);
      this._closePopoverOnClick = null;
    }
    this._popover?.remove();
    this._popover = null;
  }

  private _repaintSelected() {
    this._root.querySelectorAll("[data-event-id]").forEach((el) => {
      el.classList.toggle("jcal_selected", Number(el.getAttribute("data-event-id")) === this._selectedId);
    });
  }

  // ---------------------------------------------------------------- events plumbing

  // For each of the given cells, the events overlapping its day, sorted with all-day events
  // first and timed events by start time.
  private _eventsByDay(cells: DayCell[]): Map<number, EventObject[]> {
    const out = new Map<number, EventObject[]>();
    for (const cell of cells) {
      const list: EventObject[] = [];
      for (const event of this._events.values()) {
        const start = eventStartDate(event).getTime();
        const end = eventEndDate(event).getTime();
        if (start < cell.dayEndMs && end >= cell.dayStartMs) { list.push(event); }
      }
      list.sort((a, b) => {
        const aAll = Boolean(a.isAllday);
        const bAll = Boolean(b.isAllday);
        if (aAll !== bAll) { return aAll ? -1 : 1; }
        return eventStartDate(a).getTime() - eventStartDate(b).getTime();
      });
      out.set(cell.dayStartMs, list);
    }
    return out;
  }

  // Snap a pointer position to minutes of day, snapped to SNAP_MIN and clamped to 0..1440.
  private _minutesFromPointer(clientY: number, rect: DOMRect): number {
    const raw = ((clientY - rect.top) / HOUR_PX) * 60;
    const snapped = Math.round(raw / SNAP_MIN) * SNAP_MIN;
    return Math.min(24 * 60, Math.max(0, snapped));
  }

  // Draws the in-column selection for the week/day drag: tinted from the earlier bound to the
  // later one, with the times spelled out so the span can be read while dragging. The day comes
  // from the column; the bounds come from the hour ruler on the right of it.
  private _applyTgSelection() {
    const drag = this._tgDrag;
    if (!drag) { return; }
    const from = Math.min(drag.startMin, drag.currentMin);
    const to = Math.max(drag.startMin, drag.currentMin);
    drag.selection.style.top = `${(from / 60) * HOUR_PX}px`;
    drag.selection.style.height = `${Math.max(2, ((to - from) / 60) * HOUR_PX)}px`;
    drag.label.textContent = `${minutesLabel(from)} تا ${minutesLabel(to)}`;
  }

  private _startTgDrag(ev: MouseEvent, col: HTMLElement) {
    const dayMs = dataDateToMs(col.getAttribute("data-date"));
    if (dayMs === null) { return; }
    const rect = col.getBoundingClientRect();
    const startMin = this._minutesFromPointer(ev.clientY, rect);

    // Keep the browser from starting a text selection or stealing focus mid-drag.
    ev.preventDefault();

    const selection = dom("div.jcal_tg_selecting");
    const label = dom("div.jcal_tg_selecting_label");
    selection.appendChild(label);
    col.appendChild(selection);

    this._tgDrag = { dayMs, startMin, currentMin: startMin, selection, label };
    this._applyTgSelection();

    const onMove = (moveEv: MouseEvent) => {
      if (!this._tgDrag) { return; }
      const currentMin = this._minutesFromPointer(moveEv.clientY, rect);
      if (currentMin !== this._tgDrag.currentMin) {
        this._tgDrag.currentMin = currentMin;
        this._applyTgSelection();
      }
    };
    const onKey = (keyEv: KeyboardEvent) => {
      if (keyEv.key === "Escape") { keyEv.stopPropagation(); this._cancelTgDrag(); }
    };
    const onUp = () => { this._finishTgDrag(); };
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("mouseup", onUp, true);
    document.addEventListener("keydown", onKey, true);
    this._tgCleanup = () => {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("mouseup", onUp, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }

  private _cancelTgDrag() {
    this._tgCleanup?.();
    this._tgCleanup = null;
    this._tgDrag?.selection.remove();
    this._tgDrag = null;
  }

  private _finishTgDrag() {
    const drag = this._tgDrag;
    this._cancelTgDrag();
    if (!drag) { return; }
    const from = Math.min(drag.startMin, drag.currentMin);
    const to = Math.max(drag.startMin, drag.currentMin);
    // A plain click without a stretch of the pointer is not a time range; double-click already
    // covers "make me 09:00-10:00 on this day".
    if (to - from < SNAP_MIN) { return; }
    // from is the lower hour, to the higher; the drag may have run in either direction. The day
    // comes from the column the drag started in.
    const start = new Date(drag.dayMs + from * 60 * 1000);
    const end = new Date(drag.dayMs + to * 60 * 1000);
    this._host.onCreate(this.tzDate(start), this.tzDate(end), false)
      .then((rowId) => {
        if (rowId) {
          this._host.onSelect(rowId);
          this._host.onOpen(rowId);
        }
      })
      .catch(err => reportError(err as Error));
  }

  // Drag on empty month cells to create an all-day event spanning them, the way the Gregorian
  // engine's grid selection does: the earlier day becomes the start and the later day the end.
  // The week/day time grid has its own drag below (_startTgDrag) for timed events. The grids
  // rebuild on every render, so these are delegated listeners, with the move and release
  // listeners registered on the document for the stretch of the drag.
  private _onMouseDown(ev: MouseEvent) {
    if (this._readOnly || ev.button !== 0) { return; }
    const target = ev.target as HTMLElement;
    if (target.closest("[data-event-id], .jcal_more, button, input, a")) { return; }
    if (this._view !== "month") {
      const col = target.closest<HTMLElement>(".jcal_tg_day[data-date]");
      if (col) { this._startTgDrag(ev, col); }
      return;
    }
    const cell = target.closest<HTMLElement>(".jcal_cell[data-date]");
    const dayMs = cell ? dataDateToMs(cell.getAttribute("data-date")) : null;
    if (dayMs === null) { return; }
    // Keep the browser from starting a text selection or stealing focus mid-drag.
    ev.preventDefault();
    this._dragAnchorMs = dayMs;
    this._dragCurrentMs = dayMs;
    this._applyDragSelection();

    const onMove = (moveEv: MouseEvent) => {
      const elem = document.elementFromPoint(moveEv.clientX, moveEv.clientY);
      const dayCell = (elem as HTMLElement | null)?.closest?.<HTMLElement>(".jcal_cell[data-date]");
      const ms = dayCell ? dataDateToMs(dayCell.getAttribute("data-date")) : null;
      if (ms !== null && ms !== this._dragCurrentMs) {
        this._dragCurrentMs = ms;
        this._applyDragSelection();
      }
    };
    const onKey = (keyEv: KeyboardEvent) => {
      if (keyEv.key === "Escape") { keyEv.stopPropagation(); this._cancelDrag(); }
    };
    const onUp = () => { this._finishDrag(); };
    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("mouseup", onUp, true);
    document.addEventListener("keydown", onKey, true);
    this._dragCleanup = () => {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("mouseup", onUp, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }

  private _dragBounds(): { fromMs: number; toMs: number } | null {
    if (this._dragAnchorMs === null || this._dragCurrentMs === null) { return null; }
    return { fromMs: Math.min(this._dragAnchorMs, this._dragCurrentMs),
      toMs: Math.max(this._dragAnchorMs, this._dragCurrentMs) };
  }

  private _applyDragSelection() {
    const bounds = this._dragBounds();
    if (!bounds) { return; }
    this._root.querySelectorAll<HTMLElement>(".jcal_cell[data-date]").forEach((el) => {
      const ms = dataDateToMs(el.getAttribute("data-date"));
      el.classList.toggle("jcal_cell_selecting",
        ms !== null && ms >= bounds.fromMs && ms <= bounds.toMs);
    });
  }

  private _cancelDrag() {
    this._dragCleanup?.();
    this._dragCleanup = null;
    this._dragAnchorMs = null;
    this._dragCurrentMs = null;
    this._root.querySelectorAll(".jcal_cell_selecting").forEach(el => el.classList.remove("jcal_cell_selecting"));
    this._cancelTgDrag();
  }

  private _finishDrag() {
    const bounds = this._dragBounds();
    this._cancelDrag();
    if (!bounds) { return; }
    const isAllDay = true;
    const start = new Date(bounds.fromMs);
    const end = new Date(bounds.toMs);
    this._host.onCreate(this.tzDate(start), this.tzDate(end), isAllDay)
      .then((rowId) => {
        if (rowId) {
          this._host.onSelect(rowId);
          // Open the Record Card on the new row, the way a completed grid selection does on the
          // Gregorian engine, so the user can fill in the details.
          this._host.onOpen(rowId);
        }
      })
      .catch(err => reportError(err as Error));
  }

  private _onClick(ev: MouseEvent) {
    const target = ev.target as HTMLElement;
    const chip = target.closest<HTMLElement>("[data-event-id]");
    if (chip) {
      const rowId = Number(chip.getAttribute("data-event-id"));
      if (rowId) { this._host.onSelect(rowId); }
      this._closePopover();
    }
  }

  private _onDoubleClick(ev: MouseEvent) {
    const target = ev.target as HTMLElement;
    const chip = target.closest<HTMLElement>("[data-event-id]");
    if (chip) {
      const rowId = Number(chip.getAttribute("data-event-id"));
      if (rowId) {
        this._host.onSelect(rowId);
        this._host.onOpen(rowId);
      }
      return;
    }
    if (this._readOnly) { return; }
    // Double-click an empty cell/column: create a row seeded with its date.
    const dayEl = target.closest<HTMLElement>("[data-date]");
    if (!dayEl || target.closest(".jcal_colhead")) { return; }
    const [gy, gm, gd] = dayEl.getAttribute("data-date")!.split("-").map(Number);
    if (!gy || !gm || !gd) { return; }
    const isAllDay = this._view === "month";
    const start = new Date(gy, gm - 1, gd, isAllDay ? 0 : 9, 0, 0, 0);
    const end = isAllDay ? new Date(gy, gm - 1, gd, 0, 0, 0, 0) : new Date(gy, gm - 1, gd, 10, 0, 0, 0);
    this._host.onCreate(this.tzDate(start), this.tzDate(end), isAllDay)
      .then((rowId) => { if (rowId) { this._host.onSelect(rowId); } })
      .catch(err => reportError(err as Error));
  }
}

// ---------------------------------------------------------------- helpers

// "YYYY-M-D", local — matches the format dayKey and the hidden-counts map use.
function dataDate(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

// Parses the same "YYYY-M-D" back into a local-midnight timestamp, or null when it doesn't parse.
function dataDateToMs(attr: string | null): number | null {
  const match = attr?.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) { return null; }
  const [, y, m, d] = match;
  const ms = new Date(Number(y), Number(m) - 1, Number(d)).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function moveJalaliMonth(anchor: Date, months: number): Date {
  const j = gregorianToJalali(anchor.getFullYear(), anchor.getMonth() + 1, anchor.getDate());
  const moved = addJalaliMonths(j, months);
  const g = jalaliToGregorian(moved.jy, moved.jm, moved.jd);
  return new Date(g.gy, g.gm - 1, g.gd);
}

// TUI events carry their dates as plain Dates (built by buildEvent) or as TZDates once the grid
// has stored them; both reduce to a millisecond instant here.
function eventMs(date: EventObject["start"]): number {
  if (date === undefined || date === null) { return NaN; }
  if (date instanceof Date) { return date.getTime(); }
  const asAny = date as unknown as { toDate?: () => Date };
  if (typeof asAny.toDate === "function") { return asAny.toDate().getTime(); }
  return new Date(date as string | number).getTime();
}

function eventStartDate(event: EventObject): Date {
  const ms = eventMs(event.start);
  return Number.isFinite(ms) ? new Date(ms) : new Date();
}

function eventEndDate(event: EventObject): Date {
  const endMs = eventMs(event.end ?? event.start);
  if (Number.isFinite(endMs)) { return new Date(endMs); }
  return eventStartDate(event);
}

// "HH:mm" in Persian digits, for the selection label while dragging (1440 → "۲۴:۰۰").
function minutesLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return toPersianDigits(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
}

function formatTime(d: Date): string {
  try {
    return new Intl.DateTimeFormat(
      detectCurrentLang() || undefined, { hour: "2-digit", minute: "2-digit" }).format(d);
  } catch (e) {
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
}

// ---------------------------------------------------------------- styles

const cssJcalRoot = styled("div.jcal_root", `
  direction: rtl;
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  color: inherit;

  /* ---------- month ---------- */
  & .jcal_grid {
    display: grid;
    grid-auto-flow: row;
    grid-auto-rows: minmax(96px, 1fr);
    grid-template-columns: repeat(7, minmax(0, 1fr));
    flex: 1 1 0;
    min-height: 0;
    overflow: auto;
    padding: 8px;
    gap: 4px;
    align-content: start;
  }
  & .jcal_weekday {
    position: sticky;
    top: 0;
    z-index: 2;
    background-color: ${theme.mainPanelBg};
    text-align: center;
    font-size: 12px;
    font-weight: 600;
    color: ${theme.lightText};
    padding: 4px 0 6px;
    border-bottom: 1px solid ${theme.tableBodyBorder};
  }
  & .jcal_cell {
    display: flex;
    flex-direction: column;
    background-color: ${theme.inputBg};
    border: 1px solid ${theme.tableBodyBorder};
    border-radius: 6px;
    padding: 4px 6px;
    gap: 2px;
    overflow: hidden;
  }
  & .jcal_cell_outside {
    opacity: 0.4;
  }
  & .jcal_cell_today {
    border-color: ${theme.controlPrimaryBg};
    box-shadow: inset 0 0 0 1px ${theme.controlPrimaryBg};
  }
  /* Dragging across cells to create an event: the cells in the range are tinted. */
  & .jcal_cell_selecting {
    background-color: ${theme.selection};
  }
  & .jcal_daynum {
    display: flex;
    justify-content: flex-start;
    min-height: 22px;
  }
  & .jcal_daynum_value {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 22px;
    height: 22px;
    padding: 0 4px;
    border-radius: 11px;
    font-size: 11px;
    font-weight: 600;
  }
  & .jcal_cell_today .jcal_daynum_value {
    background-color: ${theme.controlPrimaryBg};
    color: ${theme.controlPrimaryFg};
  }
  & .jcal_cell_events {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: 0;
  }
  & .jcal_chip {
    display: flex;
    align-items: center;
    width: 100%;
    border: 0;
    border-radius: 4px;
    padding: 0 6px;
    height: 18px;
    font-size: 11px;
    line-height: 18px;
    cursor: pointer;
    background-color: var(--jcal-bg);
    color: var(--jcal-fg);
    text-align: start;
  }
  & .jcal_chip_title {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  & .jcal_chip.jcal_selected,
  & .jcal_tg_event.jcal_selected {
    outline: 2px solid ${theme.controlPrimaryBg};
    z-index: 3;
  }
  & .jcal_more {
    border: 0;
    background: transparent;
    color: ${theme.lightText};
    font-size: 11px;
    text-align: start;
    padding: 0 6px;
    height: 18px;
    cursor: pointer;
    border-radius: 4px;
  }
  & .jcal_more:hover {
    background-color: ${theme.hover};
    color: ${theme.text};
  }

  /* ---------- week & day (time grid) ---------- */
  & .jcal_tg {
    display: flex;
    flex-direction: column;
    flex: 1 1 0;
    min-height: 0;
    padding: 8px 8px 0;
    gap: 6px;
  }
  & .jcal_tg_head,
  & .jcal_tg_allday,
  & .jcal_tg_grid {
    display: grid;
    grid-auto-flow: column;
    gap: 6px;
  }
  & .jcal_tg_head {
    flex: none;
  }
  & .jcal_tg_gutter_cell {
    /* spacer above the hour gutter */
  }
  & .jcal_colhead {
    padding: 2px 4px 6px;
    border-bottom: 1px solid ${theme.tableBodyBorder};
    text-align: center;
    flex: none;
  }
  & .jcal_colhead_name {
    font-size: 11px;
    color: ${theme.lightText};
    font-weight: 600;
  }
  & .jcal_colhead_date {
    display: flex;
    align-items: baseline;
    justify-content: center;
    gap: 4px;
    font-size: 15px;
    font-weight: 600;
  }
  & .jcal_colhead_num {
    font-variant-numeric: tabular-nums;
  }
  & .jcal_colhead_month {
    font-size: 12px;
    font-weight: 400;
    color: ${theme.lightText};
  }

  /* The all-day strip sits above the grid; each day shows up to CHIP_LIMIT chips. */
  & .jcal_tg_allday {
    flex: none;
    align-items: stretch;
    padding-bottom: 6px;
    border-bottom: 1px solid ${theme.tableBodyBorder};
  }
  & .jcal_tg_allday_label {
    color: ${theme.lightText};
    font-size: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
  }
  & .jcal_tg_allday_cell {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    min-height: 20px;
  }

  /* Scrollable hour body. HOUR_PX must match JalaliCalendar's HOUR_PX (48). */
  & .jcal_tg_body {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    padding-bottom: 8px;
  }
  & .jcal_tg_grid {
    position: relative;
  }
  & .jcal_tg_gutter {
    position: relative;
  }
  & .jcal_tg_hour {
    position: absolute;
    inset-inline-end: 6px;
    transform: translateY(-50%);
    font-size: 10px;
    color: ${theme.lightText};
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    line-height: 1;
  }
  & .jcal_tg_hour_first {
    transform: translateY(2px);
  }
  & .jcal_tg_day {
    position: relative;
    background-color: ${theme.inputBg};
    border: 1px solid ${theme.tableBodyBorder};
    border-radius: 6px;
    overflow: hidden;
    cursor: crosshair;
    background-image: repeating-linear-gradient(
      to bottom,
      transparent 0,
      transparent 47px,
      ${theme.tableBodyBorder} 47px,
      ${theme.tableBodyBorder} 48px);
  }
  & .jcal_tg_day_today {
    border-color: ${theme.controlPrimaryBg};
    box-shadow: inset 0 0 0 1px ${theme.controlPrimaryBg};
  }
  & .jcal_tg_event {
    position: absolute;
    z-index: 1;
    border: 0;
    border-radius: 4px;
    padding: 1px 5px;
    overflow: hidden;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 1px;
    background-color: var(--jcal-bg);
    color: var(--jcal-fg);
    text-align: start;
    font-size: 10px;
    line-height: 1.35;
  }
  & .jcal_tg_event_time {
    font-size: 9px;
    opacity: 0.85;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  & .jcal_tg_event_title {
    font-weight: 600;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  /* Drag-selection rectangle; pointer-events none so the move/up listeners see the column. */
  & .jcal_tg_selecting {
    position: absolute;
    z-index: 2;
    right: 2px;
    left: 2px;
    background-color: ${theme.selection};
    border: 1px solid ${theme.controlPrimaryBg};
    border-radius: 4px;
    pointer-events: none;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    overflow: hidden;
  }
  & .jcal_tg_selecting_label {
    font-size: 10px;
    font-weight: 600;
    padding: 2px 6px;
    color: ${theme.text};
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  /* ---------- popover ---------- */
  & .jcal_popover {
    position: absolute;
    z-index: 30;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px;
    background-color: ${theme.mainPanelBg};
    border: 1px solid ${theme.tableBodyBorder};
    border-radius: 8px;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
    max-height: 60%;
    overflow: auto;
  }
  & .jcal_popover_title {
    font-size: 11px;
    font-weight: 700;
    color: ${theme.lightText};
    padding: 0 2px 4px;
    border-bottom: 1px solid ${theme.tableBodyBorder};
  }
  & .jcal_chip_popover {
    flex: none;
  }
`);
