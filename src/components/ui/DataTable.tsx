import type { ReactNode } from "react";

export type ColumnAlign = "left" | "right" | "center";

export interface DataTableColumn<T = Record<string, unknown>> {
  key: string;
  header: string;
  align?: ColumnAlign;
  /** Custom cell renderer. Receives the cell value and the full row. */
  render?: (value: unknown, row: T) => ReactNode;
  className?: string;
}

export interface DataTableProps<T = Record<string, unknown>> {
  columns: DataTableColumn<T>[];
  rows: readonly T[];
  emptyMessage?: string;
  /** Field used for row identity (defaults to `id`, falls back to index). */
  rowKey?: string;
}

const alignClass: Record<ColumnAlign, string> = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
};

/**
 * Clean executive table. Pass typed row objects and describe columns.
 * For separately-declared columns, annotate with the row type, e.g.
 *   const columns: DataTableColumn<BrokerAccount>[] = [...]
 */
export function DataTable<T extends object = Record<string, unknown>>({
  columns,
  rows,
  emptyMessage = "No records to display.",
  rowKey = "id",
}: DataTableProps<T>) {
  const cell = (col: DataTableColumn<T>, row: T): ReactNode => {
    const record = row as Record<string, unknown>;
    return col.render ? col.render(record[col.key], row) : (record[col.key] as ReactNode);
  };
  const keyOf = (row: T, i: number) =>
    String((row as Record<string, unknown>)[rowKey] ?? i);
  const [lead, second, ...rest] = columns;

  return (
    <>
      {/* Phones: each row becomes a grouped list cell, like a native app. */}
      <div className="md:hidden">
        {rows.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-muted">{emptyMessage}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((row, i) => (
              <li key={keyOf(row, i)} className="px-5 py-4 active:bg-slate-50">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 text-[15px] font-medium text-ink">
                    {lead && cell(lead, row)}
                  </div>
                  {second && (
                    <div className="shrink-0 text-right text-[15px] tabular-nums text-ink">
                      {cell(second, row)}
                    </div>
                  )}
                </div>
                {rest.length > 0 && (
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5">
                    {rest.map((col) => (
                      <div key={col.key} className="min-w-0">
                        <dt className="text-[12px] text-muted">{col.header}</dt>
                        <dd className="truncate text-[13px] tabular-nums text-ink">{cell(col, row)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

    <div className="hidden overflow-x-auto md:block">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-slate-100">
            {columns.map((col) => (
              <th
                key={col.key}
                className={`whitespace-nowrap px-4 py-3 text-[12px] font-medium text-muted first:pl-5 last:pr-5 sm:first:pl-7 sm:last:pr-7 ${
                  alignClass[col.align ?? "left"]
                }`}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length}
                className="px-4 py-14 text-center text-sm text-muted"
              >
                {emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((row, i) => {
              const record = row as Record<string, unknown>;
              return (
                <tr
                  key={String(record[rowKey] ?? i)}
                  className="border-b border-slate-100 transition-colors duration-150 last:border-0 hover:bg-slate-50/80"
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3.5 text-ink tabular-nums first:pl-5 last:pr-5 sm:first:pl-7 sm:last:pr-7 ${
                        alignClass[col.align ?? "left"]
                      } ${col.className ?? ""}`}
                    >
                      {col.render
                        ? col.render(record[col.key], row)
                        : (record[col.key] as ReactNode)}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
    </>
  );
}
