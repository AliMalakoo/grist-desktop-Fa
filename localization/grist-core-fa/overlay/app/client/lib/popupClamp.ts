/**
 * Keeps a popup inside the viewport.
 *
 * Grist's popups are positioned by Popper (through popweasel) or, for a few of our own, by plain
 * absolute CSS. Both work out a position from where the trigger is and how big the popup turned out
 * to be, and both can end up putting it partly off-screen:
 *
 *  - Popper 1.x measures with `scrollLeft` and `offsetLeft`, which do not mean the same thing in a
 *    right-to-left document as in a left-to-right one. In a Persian interface its overflow guard can
 *    push a popup clear off the side of the window instead of keeping it in, which is how a color
 *    palette opened from the (narrow) right-hand panel ends up somewhere the user has to widen the
 *    panel or scroll sideways to reach.
 *  - A drop-down anchored below a cell near the bottom of the window has no room below it, and
 *    nothing in the anchor's own CSS knows to open upwards instead.
 *
 * So rather than reason about each positioning scheme, this measures the popup after it has been
 * placed and moves it by however much is needed to bring it back into view. The correction is
 * applied as a transform, which neither Popper (with Grist's `gpuAcceleration: false`, it writes
 * `top`/`left`) nor our own absolute CSS uses, so nothing fights over the same property.
 */

import { onDisposeElem } from "grainjs";

export interface ClampOptions {
  /** Gap to leave between the popup and the edge of the window. Defaults to 8px. */
  margin?: number;
  /**
   * Element the popup hangs off, used only to decide which way to flip a popup that does not fit
   * below its trigger: with an anchor, such a popup goes above the anchor instead of being slid up
   * over it.
   */
  anchor?: HTMLElement | null;
}

/**
 * Moves `popup` by the smallest amount that brings it fully inside the window, and keeps doing so
 * while it is in the DOM: the correction is re-applied on scroll and resize, which are also the
 * events that make Popper place the popup again.
 *
 * Call it once the popup is attached and laid out. Returns a disposer; attaching it to the popup
 * element with `onDisposeElem` (as `clampPopupWhileAttached` does) is the easy way to keep the
 * listeners from outliving the popup.
 */
export function clampPopupToViewport(popup: HTMLElement, options: ClampOptions = {}): () => void {
  const margin = options.margin ?? 8;
  const anchor = options.anchor ?? null;

  const apply = () => {
    if (!popup.isConnected) { return; }
    // Measure from the uncorrected position, so repeated calls do not accumulate.
    popup.style.transform = "";
    const rect = popup.getBoundingClientRect();
    // Nothing laid out yet (display:none, or measured before Popper placed it): leave it alone.
    if (rect.width === 0 && rect.height === 0) { return; }

    const viewWidth = window.innerWidth;
    const viewHeight = window.innerHeight;
    let dx = 0;
    let dy = 0;

    // Horizontal: pull it in from whichever side it overflows. A popup wider than the window (a
    // phone in landscape, say) cannot fit either way, so it is aligned to the reading edge instead
    // of being left hanging off the far side.
    if (rect.width + 2 * margin > viewWidth) {
      dx = isRtl() ? (viewWidth - margin - rect.right) : (margin - rect.left);
    } else {
      if (rect.right > viewWidth - margin) { dx = (viewWidth - margin) - rect.right; }
      if (rect.left + dx < margin) { dx = margin - rect.left; }
    }

    // Vertical: prefer flipping above the anchor to sliding up over it, so the field the user is
    // working in stays visible. Only flip when the popup really does fit above.
    const overflowBottom = rect.bottom - (viewHeight - margin);
    if (overflowBottom > 0) {
      const anchorTop = anchor ? anchor.getBoundingClientRect().top : rect.top;
      const fitsAbove = anchorTop - margin >= rect.height;
      if (anchor && fitsAbove) {
        dy = (anchorTop - margin) - rect.bottom;
      } else {
        dy = -overflowBottom;
      }
    }
    if (rect.top + dy < margin) { dy = margin - rect.top; }

    if (dx !== 0 || dy !== 0) {
      popup.style.transform = `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`;
    }
  };

  const onScrollResize = () => apply();
  // Scroll in capture phase: the popup may sit inside any number of scrollable panels, and a scroll
  // in one of them moves it just as much as a scroll of the window.
  window.addEventListener("scroll", onScrollResize, { capture: true, passive: true });
  window.addEventListener("resize", onScrollResize);

  // Popper places the popup when it is constructed, which for a body-attached popup is before the
  // browser has laid it out. Measure once now (cheap, and right when the popup was positioned
  // synchronously) and once more on the next frame, when any pending layout has happened.
  apply();
  const frame = window.requestAnimationFrame(apply);

  return () => {
    window.cancelAnimationFrame(frame);
    window.removeEventListener("scroll", onScrollResize, { capture: true } as any);
    window.removeEventListener("resize", onScrollResize);
    popup.style.transform = "";
  };
}

/**
 * Clamps a popup for as long as it stays in the DOM. This is the form to use from a grainjs
 * `dom(...)` call: `clampPopupWhileAttached(elem, options)` as a function arg.
 */
export function clampPopupWhileAttached(popup: HTMLElement, options: ClampOptions = {}): void {
  const dispose = clampPopupToViewport(popup, options);
  onDisposeElem(popup, dispose);
}

export interface AnchorOptions {
  /** Gap to leave between the popup and the edge of the window. Defaults to 8px. */
  margin?: number;
  /** Gap to leave between the popup and the anchor. Defaults to 2px. */
  gap?: number;
}

/**
 * Places `popup` next to `anchor`, in the viewport's own coordinates, and keeps it there while it
 * is open.
 *
 * This is for the popups Grist builds itself rather than handing to Popper -- the Jalali calendar
 * under a date cell is the case that needs it. Such a popup is naturally a child of the element it
 * belongs to (`top: 100%` under the cell being edited), which is exactly what goes wrong at the
 * edges of the page: the cell editor sits inside a scrollable pane (the grid, a record card), so a
 * calendar hanging below a cell near the bottom is cut off by that pane, and no amount of shifting
 * inside the pane can bring it back.
 *
 * So the popup is positioned as `fixed` from the anchor's own rectangle: outside any clipping
 * ancestor, free to open upwards when there is no room below, and pulled in from the sides when the
 * anchor is near an edge. Scroll and resize move the anchor, so both re-run the placement.
 *
 * Returns a disposer; `attachPopupAtAnchor` wires it to the popup's own disposal.
 */
export function positionPopupAtAnchor(
  popup: HTMLElement, anchor: HTMLElement, options: AnchorOptions = {},
): () => void {
  const margin = options.margin ?? 8;
  const gap = options.gap ?? 2;

  // Fixed positioning, so no ancestor can clip the popup and the rectangle math below is in the
  // same coordinates the browser reports.
  popup.style.position = "fixed";

  const apply = () => {
    if (!popup.isConnected) { return false; }
    // Clear our own previous placement before measuring: with `position: fixed` and an explicit
    // width the size does not depend on where it sits, but a stale transform would skew the rect.
    popup.style.transform = "";

    const popupRect = popup.getBoundingClientRect();
    const viewWidth = window.innerWidth;
    const viewHeight = window.innerHeight;

    // An anchor that is not laid out yet (the editor is still being built when the calendar is
    // attached) has no rectangle to place against; the caller retries on the next frame.
    const anchorRect = anchor.isConnected ? anchor.getBoundingClientRect() : null;
    if (!anchorRect || (anchorRect.width === 0 && anchorRect.height === 0)) { return false; }

    // Horizontal: start at the anchor's reading edge (its right edge in a right-to-left interface,
    // so the popup opens towards the middle of the page rather than off it), then pull it in.
    let left = isRtl() ? (anchorRect.right - popupRect.width) : anchorRect.left;
    const maxLeft = Math.max(margin, viewWidth - margin - popupRect.width);
    left = Math.min(Math.max(left, margin), maxLeft);

    // Vertical: below the anchor, or above it when it would not fit below and does fit above.
    let top = anchorRect.bottom + gap;
    if (top + popupRect.height > viewHeight - margin) {
      const above = anchorRect.top - gap - popupRect.height;
      top = above >= margin ? above : Math.max(margin, viewHeight - margin - popupRect.height);
    }

    // Both edges are written, and the ones the popup's own CSS may have set (`inset-inline-start`,
    // `top: 100%`) are explicitly cleared: with left and right both specified, CSS drops the one
    // the writing direction does not favor, so leaving `right: 0` from a stylesheet rule would win
    // over our `left` in a right-to-left document.
    popup.style.right = "auto";
    popup.style.bottom = "auto";
    popup.style.left = `${Math.round(left)}px`;
    popup.style.top = `${Math.round(top)}px`;
    return true;
  };

  // The popup is usually appended and positioned in the same tick, before the browser has laid out
  // the anchor; keep trying for a few frames until it has.
  let frame = 0;
  let attempts = 5;
  const retry = () => {
    if (apply() || --attempts <= 0) { return; }
    frame = window.requestAnimationFrame(retry);
  };
  apply();
  frame = window.requestAnimationFrame(retry);
  const onScrollResize = () => apply();
  window.addEventListener("scroll", onScrollResize, { capture: true, passive: true });
  window.addEventListener("resize", onScrollResize);

  return () => {
    window.cancelAnimationFrame(frame);
    window.removeEventListener("scroll", onScrollResize, { capture: true } as any);
    window.removeEventListener("resize", onScrollResize);
  };
}

/** Positions a popup at an anchor for as long as the popup stays in the DOM. */
export function attachPopupAtAnchor(
  popup: HTMLElement, anchor: HTMLElement, options: AnchorOptions = {},
): void {
  const dispose = positionPopupAtAnchor(popup, anchor, options);
  onDisposeElem(popup, dispose);
}

function isRtl(): boolean {
  const dir = document.documentElement.getAttribute("dir");
  return (dir || getComputedStyle(document.body).direction) === "rtl";
}
