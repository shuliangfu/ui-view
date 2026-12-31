/**
 * 对外的同步 `buildExportFile`。
 * xlsx 分支在这个模块里，DataPanel／DataView 只在用户导出 xlsx 时动态加载它。
 */
import {
  type BuildExportOptions,
  buildExportTable,
  buildTextExportFile,
  colProp,
  type ExportFile,
} from "./data-panel-utils.ts";
import { neutralizeFormula } from "./data-panel-text.ts";
import { buildXlsx, XLSX_MIME, type XlsxCell } from "./data-panel-xlsx.ts";

export type { BuildExportOptions, ExportFile };

/** 构建 xlsx / csv / json / xml / html 导出文件（仅处理传入的 rows；分页拉取由组件完成） */
export function buildExportFile(o: BuildExportOptions): ExportFile {
  if (o.format !== "xlsx") return buildTextExportFile(o);
  const { columns, rows, heads, table, filename } = buildExportTable(o);
  const bodyRows: XlsxCell[][] = rows.map((r, i) =>
    columns.map((c, j) => {
      const raw = r[colProp(c)];
      if (
        (c.type === "number" || c.type === "money") && raw !== null &&
        raw !== "" && raw !== undefined && Number.isFinite(Number(raw))
      ) return Number(raw);
      return neutralizeFormula(table[i][j]);
    })
  );
  const hasTotals = o.totals && Object.keys(o.totals).length > 0;
  const footer = hasTotals
    ? columns.map((c, i) =>
      i === 0 ? o.messages.total : (o.totals![c.prop] ?? "")
    )
    : undefined;
  return {
    filename: `${filename}.xlsx`,
    mime: XLSX_MIME,
    data: buildXlsx({
      name: o.title,
      headers: heads,
      rows: bodyRows,
      footer,
    }),
  };
}
