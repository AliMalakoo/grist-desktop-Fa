/**
 * In this fork the footer element that upstream renders at the bottom of the left panel
 * ("Grist Community edition" / version) is removed entirely; the function is kept as a no-op so the
 * call sites in DocPageModel/HomeLeftPane/LeftPanelCommon stay valid.
 */
import { DomContents, Observable } from "grainjs";

export function createVersionFooter(_panelOpen: Observable<boolean>): DomContents {
  return null;
}
