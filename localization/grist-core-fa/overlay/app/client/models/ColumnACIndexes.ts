/**
 * Implements a cache of ACIndex objects for columns in Grist table.
 *
 * The getColACIndex() function returns the corresponding ACIndex, building it if needed and
 * caching for subsequent calls. Any change to the column or a value in it invalidates the cache.
 *
 * It is available as tableData.columnACIndexes.
 *
 * It is currently used for auto-complete in the ReferenceEditor and ReferenceListEditor widgets.
 */
import { ACIndex, ACIndexImpl, normalizeText } from "app/client/lib/ACIndex";
import { isRtlInterface } from "app/client/lib/localization";
import { ColumnCache } from "app/client/models/ColumnCache";
import { UserError } from "app/client/models/errors";
import { TableData } from "app/client/models/TableData";
import { localeCompare, nativeCompare } from "app/common/gutil";
import { BaseFormatter } from "app/common/ValueFormatter";

export interface ICellItem {
  rowId: number | "new";
  text: string;           // Formatted cell text.
  cleanText: string;      // Trimmed lowercase text for searching.
}

export class ColumnACIndexes {
  private _columnCache = new ColumnCache<ACIndex<ICellItem>>(this._tableData);

  constructor(private _tableData: TableData) {}

  /**
   * Returns the column index for the given column, using a cached one if available.
   * The formatter should be created using field.visibleColFormatter(). It's assumed that
   * getColACIndex() is called for the same column with the the same formatter.
   */
  public getColACIndex(colId: string, formatter: BaseFormatter): ACIndex<ICellItem> {
    return this._columnCache.getValue(colId, () => this.buildColACIndex(colId, formatter));
  }

  public buildColACIndex(
    colId: string,
    formatter: BaseFormatter,
    filter?: (item: ICellItem) => boolean,
  ): ACIndex<ICellItem> {
    const rowIds = this._tableData.getRowIds();
    const valColumn = this._tableData.getColValues(colId);
    if (!valColumn) {
      throw new UserError(`Invalid column ${this._tableData.tableId}.${colId}`);
    }
    const items: ICellItem[] = valColumn
      .map((val, i) => {
        const rowId = rowIds[i];
        const text = formatter.formatAny(val);
        const cleanText = normalizeText(text);
        return { rowId, text, cleanText };
      })
      .filter(item => filter?.(item) ?? true);
    if (isRtlInterface()) {
      // In a right-to-left interface a Reference dropdown shows the choices in the order the
      // rows appear in the source table (its manualSort column), rather than alphabetically.
      const manualSortCol = this._tableData.getColValues("manualSort");
      const sortKey = new Map<number, number>();
      rowIds.forEach((rowId, i) => {
        const key = manualSortCol?.[i];
        sortKey.set(rowId, typeof key === "number" ? key : Number.POSITIVE_INFINITY);
      });
      items.sort((a, b) => (sortKey.get(a.rowId as number) ?? 0) - (sortKey.get(b.rowId as number) ?? 0) ||
        nativeCompare(a.rowId as number, b.rowId as number));
    } else {
      // A left-to-right interface keeps the upstream best-match (alphabetical) order.
      items.sort(itemCompare);
    }
    return new ACIndexImpl(items);
  }
}

function itemCompare(a: ICellItem, b: ICellItem) {
  return localeCompare(a.cleanText, b.cleanText) ||
    localeCompare(a.text, b.text) ||
    nativeCompare(a.rowId, b.rowId);
}
