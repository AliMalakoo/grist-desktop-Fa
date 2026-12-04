/**
 * A popover placed relative to its trigger with fixed positioning, without popper.js.
 *
 * Grist's generic popups (menus, selects, tooltips) go through popweasel + popper.js. For the
 * color palettes of `colorButton`/`colorSelect` (app/client/ui2018/ColorSelect.ts) that
 * combination proved unreliable in right-to-left documents: the palette could land in a corner of
 * the window far from the icon that opened it, on top of the settings panel it belongs to, and
 * its absolute-positioned box took part in the layout of whatever it ended up in (pushing panel
 * content out of view and leaving a horizontal scrollbar behind).
 *
 * This helper positions the popup itself, from the trigger's live on-screen rectangle:
 *  - beside the icon, on the side away from the screen edge the settings panel hugs -- to the
 *    icon's left in an RTL document (the panel sits at the right edge there), to its right in LTR
 *    -- so the panel the palette edits stays visible;
 *  - below the icon when that side is too narrow (above it, if there is no room below either);
 *  - always clamped to remain fully inside the viewport, and re-placed on scroll and resize.
 *
 * The box is `position: fixed` on document.body, so it never joins the layout flow of any panel:
 * it cannot push settings out of view or create scrollbars there.
 */
import { dom, domDispose } from "grainjs";

/** The control surface a popup's content may use: close itself, and register cleanup. */
export interface PopupControlLike {
  /** Closes the popup; runs every `onDispose` callback and removes the content. */
  close(delayMs?: number): void;
  /** Registers a callback to run when the popup closes (to save or revert changes). */
  onDispose(fn: () => void): void;
}

/**
 * Attaches popup behavior to `trigger`: a click opens the popup built by `createDom` next to the
 * trigger; a second click on the trigger, a click outside, or Escape closes it. `createDom`
 * receives the control to call `close()` from (e.g. an Apply button) and `onDispose()` to register
 * cleanup -- exactly the surface popweasel's `setPopupToCreateDom` hands to its dom creator, so
 * existing popup builders can use this place without changes.
 */
export function attachAnchoredPopup(
  trigger: HTMLElement,
  createDom: (ctl: PopupControlLike) => Element,
): void {
  let open: OpenedPopup | null = null;
  dom.onElem(trigger, "click", (ev: Event) => {
    // A click on the trigger must not be counted as the "outside click" that closes an open
    // popup, and must not reach handlers behind the trigger (a token field, a cell) either.
    ev.stopPropagation();
    if (open) { open.dispose(); return; }
    open = new OpenedPopup(trigger, createDom, () => { open = null; });
  });
}

// One open popup: the content element, its placement, and everything that closes it again.
class OpenedPopup {
  private _disposers: (() => void)[] = [];
  private _content: Element;
  private _disposed = false;

  constructor(
    private _trigger: HTMLElement,
    createDom: (ctl: PopupControlLike) => Element,
    private _onClosed: () => void,
  ) {
    const ctl: PopupControlLike = {
      close: () => this.dispose(),
      onDispose: (fn) => { this._disposers.push(fn); },
    };
    this._content = createDom(ctl);
    // Hidden until placed: measuring an unattached element returns zeros, and showing it before
    // placement would flash it at the wrong spot for a frame.
    (this._content as HTMLElement).style.cssText =
      "position: fixed; margin: 0; visibility: hidden; top: 0; left: 0;";
    document.body.appendChild(this._content);
    this._place();
    (this._content as HTMLElement).style.visibility = "";

    this._onElem(document, "click", (ev: Event) => {
      const target = ev.target as Node | null;
      if (target && !this._content.contains(target) && !this._trigger.contains(target)) {
        this.dispose();
      }
    }, true);
    this._onElem(document, "keydown", (ev: Event) => {
      if ((ev as KeyboardEvent).key === "Escape") { this.dispose(); }
    });
    // The trigger lives in a panel that scrolls (and windows resize): follow it.
    this._onElem(window, "resize", () => this._place());
    this._onElem(document, "scroll", () => this._place(), true);
  }

  public dispose() {
    if (this._disposed) { return; }
    this._disposed = true;
    // Run the content's cleanup first (color palettes save or revert here), then tear the box
    // down: grainjs subscriptions inside it, then the node itself.
    this._disposers.splice(0).reverse().forEach(fn => fn());
    this._content.remove();
    domDispose(this._content);
    this._onClosed();
  }

  // Places the box next to the trigger's current on-screen rectangle, clamped to the viewport.
  private _place() {
    const box = this._content as HTMLElement;
    const rect = this._trigger.getBoundingClientRect();
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const viewWidth = document.documentElement.clientWidth;
    const viewHeight = document.documentElement.clientHeight;
    const gap = 4;
    const edge = 8;
    const rtl = document.documentElement.dir === "rtl";

    // Preferred side: away from the edge the settings panel hugs, so the palette never covers
    // the panel whose choice it is editing.
    let left = rtl ? rect.left - width - gap : rect.right + gap;
    let top = rect.top;
    if (left < edge || left + width > viewWidth - edge) {
      // No room on the preferred side: go below the trigger, centered on it.
      left = rect.left + rect.width / 2 - width / 2;
      top = rect.bottom + gap;
      if (top + height > viewHeight - edge) {
        // ...and above it when there is no room below either.
        top = rect.top - height - gap;
      }
    }
    box.style.left = `${clamp(left, edge, Math.max(edge, viewWidth - width - edge))}px`;
    box.style.top = `${clamp(top, edge, Math.max(edge, viewHeight - height - edge))}px`;
  }

  // Listeners with the removal bookkeeping in one place.
  private _onElem(
    elem: EventTarget, type: string, fn: (ev: Event) => void, capture?: boolean,
  ) {
    const handler = (ev: Event) => { if (!this._disposed) { fn(ev); } };
    elem.addEventListener(type, handler, capture);
    this._disposers.push(() => elem.removeEventListener(type, handler, capture));
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
