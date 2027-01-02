/**
 * DataPanel 数据面板（桌面 · 数据展示）。
 *
 * 一块完整的「列表管理」面板：卡片标题栏 + 工具栏按钮组（添加 / 搜索 / 刷新 / 打印 / 导入 / 导出 / 列设置 / 行高 / 全屏 / 复制，
 * 相邻按钮之间只有一条淡分割线）+ 搜索 Modal（工具栏按钮打开，提交即搜索、重置即清空） + 批量操作条 + 表格（排序、多选、行内编辑、合计行、
 * 操作列）+ 分页（电脑端 full：第一页／最后一页、页码、每页条数、跳页；平板 default；移动端 simple）。新增 / 编辑 / 查看使用 Modal；**任何删除都必须先确认（行内删除／批量删除均为按钮上方的小气泡 Popconfirm）**，
 * 绝不走 Modal 确认对话框，也绝不直接执行。导出支持 xlsx（原生 OOXML）/ csv / json / xml / html，支持浅色与深色主题（`.dark`）。
 *
 * 数据通过 props 注入，与任何后端无关：
 * - `data`：本地数组。只传 `data` 时用内置本地数据源（过滤 / 排序 / 分页 / 增删改全部在内存完成）。
 * - `dataSource`：自定义 {@link DataSource}，`list(query)` 返回当前页，其余写操作按需提供。
 * - `baseRoute`：未传 `dataSource` 时 {@link createApiDataSource} 作为远程源（1 段时拼显式 `resource`，未传则自动取当前页面路由；≥2 段直接作根）。
 * - 拉数优先级：显式 `dataSource` ＞ `baseRoute`（API）＞ 只传 `data`（本地源）。
 * - 同时传 `data` 和远程源（`baseRoute` 或自定义 `dataSource`）：首屏（含 SSR／水合）用传入的 `data` 渲染，挂载时不请求 list；工具栏刷新、翻页、搜索、排序、切 Tab 再走 API。总数优先用 `pagination.total`，未传则用 `data.length`（不会臆造更大的总数）。只传远程源、不传 `data` 时，即使写了 `pagination.total` 也会在挂载后请求 list。同步 `dataSource` 仍按自身 `list` 出首屏，不以 `data` 做种子。
 * - 列 `{ total: true }` 的页脚合计由面板根据行数据自动求和，不使用 `list()`／接口返回的 `totals`。只传 `data`（本地源，含 `getRows`）时对当前过滤结果全集求和；分页接口／自定义源只对当前已加载的行求和，不会为合计偷偷拉全量。
 *
 * **SSR / 水合**：布尔属性只在为 true 时输出；`sync` 数据源（含只传 `data`）以及 `data`+`baseRoute` 的首屏数据都同步渲染，水合前后 DOM 一致。
 */
import {
  createMemo,
  createSignal,
  type JSXRenderable,
  onCleanup,
  onMount,
  untrack,
} from "@dreamer/view";
import { Button, ButtonGroup } from "../basic/Button.tsx";
import { Spinner } from "../basic/Spinner.tsx";
import { IconChevronDown } from "../../shared/basic/icons/ChevronDown.tsx";
import { IconChevronUp } from "../../shared/basic/icons/ChevronUp.tsx";
import { IconColumns } from "../../shared/basic/icons/Columns.tsx";
import { IconCopy } from "../../shared/basic/icons/Copy.tsx";
import { IconDownload } from "../../shared/basic/icons/Download.tsx";
import { IconEdit } from "../../shared/basic/icons/Edit.tsx";
import { IconExitFullscreen } from "../../shared/basic/icons/ExitFullscreen.tsx";
import { IconEye } from "../../shared/basic/icons/Eye.tsx";
import { IconList } from "../../shared/basic/icons/List.tsx";
import { IconMaximize2 } from "../../shared/basic/icons/Maximize2.tsx";
import { IconPlus } from "../../shared/basic/icons/Plus.tsx";
import { IconPrinter } from "../../shared/basic/icons/Printer.tsx";
import { IconRefresh } from "../../shared/basic/icons/Refresh.tsx";
import { IconSearch } from "../../shared/basic/icons/Search.tsx";
import { IconTrash } from "../../shared/basic/icons/Trash.tsx";
import { IconUpload } from "../../shared/basic/icons/Upload.tsx";
import { Card } from "./Card.tsx";
import {
  type DataChromeTab,
  DataChromeTabBody,
  DataChromeTabList,
  type DataChromeTabType,
  DEFAULT_TAB_PARAM,
  rememberTabKey,
  resolveDataChromeTabKey,
  resolveInitialTabKey,
  writeTabToLocation,
} from "./data-panel-tabs.tsx";
import {
  createDataAlertState,
  type DataAlertProp,
  DataChromeAlert,
} from "./data-panel-alert.tsx";
import {
  createDataNoticeBarState,
  DataChromeNoticeBar,
  type DataNoticeBarProp,
} from "./data-panel-notice-bar.tsx";
import {
  createTabListCache,
  loadTabListResult,
  queryAfterTabChange,
  resolveTabQuery,
  tabListCacheKey,
  wrapFetchWithTabParam,
} from "./data-panel-tab-source.ts";
import { Descriptions } from "./Descriptions.tsx";
import type { DescriptionsLabelAlign } from "./Descriptions.tsx";
import { Dropdown } from "../navigation/Dropdown.tsx";
import { Pagination } from "../navigation/Pagination.tsx";
import {
  readPageSizeCookie,
  writePageSizeCookie,
} from "../../shared/navigation/page-size-cookie.ts";
import { replaceHistoryUrl } from "../../shared/navigation/history-url.ts";
import { checkboxInputSurface } from "../../shared/form/checkbox-surface.ts";
import { FormItem } from "../form/FormItem.tsx";
import { Input } from "../form/Input.tsx";
import { Select } from "../form/Select.tsx";
import { Switch } from "../form/Switch.tsx";
import { Modal } from "../feedback/Modal.tsx";
import { Popconfirm } from "../feedback/Popconfirm.tsx";
import { Tooltip } from "../feedback/Tooltip.tsx";
import { message } from "../feedback/message-store.ts";
import {
  formatMessage,
  resolveDataPanelMessages,
} from "./data-panel-messages.ts";
import {
  ensureFields,
  fieldsReady,
  lazyKinds,
  PANEL_LAZY_KINDS,
  useLoadedFields,
} from "./data-panel-field-load.ts";
import {
  applyDateFormats,
  buildTextExportFile,
  colProp,
  columnAlignFlexJustify,
  columnAlignTextClass,
  columnSortKey,
  columnTableClass,
  columnWidthStyle,
  createLocalDataSource,
  DEFAULT_DATA_PANEL_PAGE_SIZE,
  DEFAULT_DATA_PANEL_PAGE_SIZES,
  DEFAULT_PANEL_DATE_FORMAT,
  DEFAULT_PANEL_DATETIME_FORMAT,
  displayValue,
  enrichFormFields,
  enrichSearchFields,
  fieldLayoutStyle,
  fieldProp,
  fieldsOf,
  filterRows,
  filtersAfterSearchApply,
  filtersAfterSearchReset,
  formatDateTime,
  formatMoney,
  isActionsColumn,
  isIndexColumn,
  isSelectionColumn,
  isSystemColumn,
  itemRowId,
  type LocalDataSource,
  looksLikeHtml,
  normalizeColumns,
  parseCsv,
  parseJsonRows,
  parseXmlRows,
  pickViewDescriptionsProps,
  queryFromParams,
  queryToParams,
  resolveColumnAlign,
  resolveColumnFn,
  resolveColumnHeaderAlign,
  resolveFooterActions,
  resolveModalWidth,
  resolvePanelColumns,
  resolvePanelPagination,
  resolveViewActionsCfg,
  resolveViewFields,
  resolveViewFooterActions,
  sumColumnTotals,
  toggleOptionValue,
  useFieldGrid,
  validateForm,
  validateSearchFields,
} from "./data-panel-utils.ts";
import {
  DATA_PANEL_MOBILE_MQ,
  DATA_PANEL_TABLET_MQ,
  dataPanelPaginationForTier,
  resolveModalStartFullscreen,
  viewportTierFromMedia,
} from "./data-panel-viewport.ts";
import { bindContainerWidth } from "../../shared/container-width.ts";
import {
  type ApiDataSource,
  type ApiMode,
  createApiDataSource,
} from "./data-panel-api-source.ts";
import {
  type ActionCtrl,
  actionDisplayText,
  actionTipText,
  type ActionTone,
  assertBatchBarConfig,
  assertFooterActionsConfig,
  assertRowActionsConfig,
  assertToolbarConfig,
  BATCH_BUILTINS,
  type BatchActionCtrl,
  type BatchBarConfig,
  type BatchBuiltin,
  type BulkResult,
  type Column,
  type DataChromeModalConfig,
  type DataSource,
  type Density,
  evalColumnDisable,
  evalFlag,
  type ExportFormat,
  type FieldRule,
  type FooterActionsConfig,
  type FormActionContext,
  type FormConfig,
  type FormField,
  type FormFieldConditionCtx,
  type FormFieldRenderCtx,
  type FormRenderCtx,
  type ImportFormat,
  isBatchBuiltin,
  isFormFieldVisible,
  isRowBuiltin,
  isSearchFieldVisible,
  isToolbarBuiltin,
  type ListResult,
  type Locale,
  type Messages,
  type Option,
  type PanelActionContext,
  type PanelPaginationConfig,
  type PanelToolbarConfig,
  type Query,
  resolveActionCtrl,
  resolveBatchActionCtrl,
  resolveOptions,
  resolveRowActionCtrl,
  type Row,
  ROW_BUILTINS,
  type RowActionCtrl,
  type RowActionsConfig,
  type RowBuiltin,
  type SearchActionContext,
  type SearchConfig,
  type SearchField,
  type SearchFieldConditionCtx,
  type SearchFieldRenderCtx,
  type SearchMode,
  type SearchRenderCtx,
  type SearchType,
  type SyncUrl,
  type Tone,
  TOOLBAR_BUILTINS,
  type ToolbarBuiltin,
  type ViewActionContext,
  type ViewClick,
  type ViewConfig,
  type ViewDescriptionsProps,
  type ViewItem,
  type ViewItemRenderCtx,
  type ViewRenderCtx,
  type ViewToolbarConfig,
  type WriteResult,
} from "./data-panel-types.ts";

export type { DataAlertConfig, DataAlertProp } from "./data-panel-alert.tsx";
export type {
  DataNoticeBarConfig,
  DataNoticeBarProp,
} from "./data-panel-notice-bar.tsx";
export type { DataTitleType } from "./data-panel-chrome.tsx";

export type {
  ActionCtrl,
  ActionTone,
  BatchActionCtrl,
  BatchBarConfig,
  BatchBuiltin,
  BulkResult,
  Column,
  DataChromeModalConfig,
  DataSource,
  Density,
  ExportFormat,
  FieldRule,
  FooterActionsConfig,
  FormActionContext,
  FormConfig,
  FormField,
  FormFieldConditionCtx,
  FormFieldRenderCtx,
  FormRenderCtx,
  ImportFormat,
  ListResult,
  Locale,
  Messages,
  Option,
  PanelActionContext,
  PanelPaginationConfig,
  PanelToolbarConfig,
  Query,
  Row,
  RowActionCtrl,
  RowActionsConfig,
  RowBuiltin,
  SearchActionContext,
  SearchConfig,
  SearchField,
  SearchFieldConditionCtx,
  SearchFieldRenderCtx,
  SearchMode,
  SearchRenderCtx,
  SearchType,
  SyncUrl,
  Tone,
  ToolbarBuiltin,
  ViewActionContext,
  ViewClick,
  ViewConfig,
  ViewDescriptionsProps,
  ViewItem,
  ViewItemRenderCtx,
  ViewRenderCtx,
  ViewToolbarConfig,
  WriteResult,
};

export {
  actionDisplayText,
  actionTipText,
  assertBatchBarConfig,
  assertFooterActionsConfig,
  assertRowActionsConfig,
  assertToolbarConfig,
  BATCH_BUILTINS,
  evalColumnDisable,
  evalFlag,
  isBatchBuiltin,
  isFormFieldVisible,
  isRowBuiltin,
  isSearchFieldVisible,
  isToolbarBuiltin,
  resolveActionCtrl,
  resolveBatchActionCtrl,
  resolveOptions,
  resolveRowActionCtrl,
  ROW_BUILTINS,
  TOOLBAR_BUILTINS,
} from "./data-panel-types.ts";

/** 导出时传给 `onExport` 的上下文 */
export interface ExportContext {
  /** 当前可见且允许导出的列 */
  columns: Column[];
  /** 当前查询（含筛选 / 排序，page 与 pageSize 为当前页） */
  query: Query;
  /** 拉取符合当前筛选的全部行 */
  fetchAll: () => Promise<ListResult>;
}

export interface PanelProps {
  /**
   * 面板标识：列显隐／行高／全屏的持久化键（`@dreamer/storage/client` → `dp-prefs-${panelKey}`）、
   * 以及 `refreshDataPanel(key)`；同页多面板须唯一。默认 "data-panel"。
   */
  panelKey?: string;
  /** 卡片标题 */
  title: string;
  /**
   * 标题栏背景类型：`success` / `info` / `warning` / `danger`。
   * 配色与 Alert 提示条一致（`danger` 对应 Alert 的 `error`）。省略时默认 `info`。
   */
  type?: DataTitleType;
  /** 列定义 */
  columns: Column[];
  /**
   * 搜索弹层：`{ title, props, render?, actions? }`。`props` 与列同一套字段配置（键用 prop）；
   * 非空时工具栏搜索＋地址栏双向同步（可用 `syncUrl` 关闭或加前缀）。
   * 字段类型向表单看齐（DatePicker／日期时间／数字文本／多选），可写 `render` 与 `actions`。
   * options／label 可从 columns 继承。
   */
  search?: SearchConfig;
  /**
   * 增改弹层：`{ title, props?, render?, actions? }`。`title` 为 `string` 或 `(row)=>string`
   * （新增时 `row` 为 `{}`，编辑时为当前行；缺省 `${edit|add} · ${title}`）。
   * `props` 为表单项（与列同一套字段配置）；有 `render` 时可省略。
   * 扩展优先级：`form.render`（替换字段区）＞ `FormField.render`（单字段）＞ 内置控件。
   * 底部官方脚渲染 `form.actions`（内置 submit／cancel 可覆写）。仅有 `form.render` 且未声明 actions 时不渲染官方脚。
   * 旁路：也可用 `children` + 自定义 toolbar／row `action` 自管 Modal。
   * `children` 是根上额外内容（如自定义 Modal），与 DataView 的「children 即明细主体」不同；扩展详情字段区请优先用 `view.render`。
   */
  form?: FormConfig;
  /**
   * 详情弹层：`{ title, props?, render?, actions?, modal?, descriptions? }`。
   * `title` 为查看弹窗标题（`string` 或 `(row)=>string`，
   * 如 `` `详情 · ${row.name}` ``；缺省 `${view} · ${title}`）。
   * `props` 只放字段，与列同一套配置：prop／label／type／format／options／value／formatter／click。
   * 缺省展示从同 prop 的列继承。`render` 替换 Descriptions 字段区；`actions` 底脚仍由面板渲染。
   * Modal 参数写在 `modal`；Descriptions 参数写在 `descriptions`（除 `rows`、`title`）。
   * `title` 仍是弹层标题，不会传给 Descriptions。有 `render` 时 descriptions 不再生效。
   * 字段级 `ViewItem.render` 仅在无 `view.render` 时生效。
   * `actions` 与 title 平级（内置 close 默认靠右最后）。自定义按钮：`action(row)` 开另一个 Modal（放在 children），
   * 或 `href`。字段 `click:"toggle"` 或 `click:(row)=>…`。不写时回落 columns＋form，底部只留关闭。
   */
  view?: ViewConfig;
  /**
   * 行数据。只传 `data` 时用内置本地数据源，不请求接口。
   * 与 `baseRoute` 或自定义异步 `dataSource` 同时传入时：首屏用这份数据渲染（挂载不请求 list），
   * 刷新／翻页／搜索／排序／切 Tab 再走远程源。后续拉数仍优先走显式 `dataSource`。
   */
  data?: Row[];
  /**
   * 自定义数据源；若传入则后续拉数走它，勿再自造拉数（优先于 `baseRoute`）。
   * 与 `data` 同时传入时，异步源的首屏仍用 `data`，挂载不请求 list。
   */
  dataSource?: DataSource;
  /**
   * 路由前缀或完整资源根（如 `"/api"` 或 `"/api/users"`）。
   * 未传 `dataSource` 时调用 {@link createApiDataSource}。
   * 只传远程源、不传 `data` 时首屏后会拉 list；与 `data` 同时传入时首屏不请求，后续刷新／翻页再请求。
   * 去首尾 `/` 分段：≥2 段直接作根；仅 1 段再拼 {@link PanelProps.resource}，
   * 未传 `resource` 时自动取当前页面路由（如打开 `/rbac/admins` 且 `baseRoute="/api"` → `/api/rbac/admins`）。
   * 不要把 `index` 拼进路径。
   */
  baseRoute?: string;
  /**
   * 资源名／当前资源路由段（如 `"users"` 或 `"rbac/admins"`）。
   * **仅当 `baseRoute` 只有 1 段时生效**；≥2 段时忽略。不传则自动使用当前页面路由。
   * 未传 `dataSource`、由 `baseRoute` 建源时生效（可与 `data` 同时传入）。
   */
  resource?: string;
  /**
   * API 风格，默认 `"action"`。未传 `dataSource`、由 `baseRoute` 生成数据源时生效（可与 `data` 同时传入）。
   * @see createApiDataSource
   */
  apiMode?: ApiMode;
  /**
   * 传给 {@link createApiDataSource} 的请求头（固定或函数）。
   * 仅 `baseRoute` 自动建源时生效；用于 CSRF 等（如 `{ "X-CSRF-Token": token }`）。
   */
  apiHeaders?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  /**
   * 传给 fetch 的 `credentials`。仅 `baseRoute` 自动建源时生效；默认由浏览器决定（一般为 same-origin）。
   */
  apiCredentials?: RequestCredentials;
  /** `data` 模式下数据变化时回调（新增 / 编辑 / 删除 / 批量 / 导入） */
  onDataChange?: (rows: Row[]) => void;
  /** 主键字段，默认 id */
  rowKey?: string;
  /**
   * 底栏分页配置。可把 {@link Pagination} 的参数直接写在这里（与 alert 一样透传），
   * 例如 `preset`、`size`、`pageSize`、`pageSizeOptions`、`showFirstLast`、
   * `showQuickJumper`、`showTotal`、`disabled`、`class`、`messages`。
   * 运行时的页码、当前每页条数、总数和 `onChange` 由面板托管，不必也不应写
   * `current`／`onChange`，也不要把 `page`／`total` 写成受控值或 getter。
   * 初始页码写 `page`（默认 1），初始每页条数写 `pageSize`（默认 20），
   * 首屏总条数种子写 `total`（与 `data` + `baseRoute` 同时用时作为首屏条数，
   * 未写则用 `data.length`；只传当前页 `data` 时务必给出真实总数），
   * 下拉选项写 `pageSizeOptions`（默认 [10, 20, 30, 40, 50, 100]）；未写的 `preset`／`size`
   * 按断点缺省：电脑端（`min-width: 1280px`）`full`／`md`，平板（`640px`–`1279.98px`）
   * `default`／`sm`，移动端（`max-width: 639.98px`）`simple`／`xs`。
   * 地址栏同步仍用根上的 `syncUrl`。内置仍默认关掉 Pagination 自带的总条数和跳转
   * （左侧条数文案和 `full` 档右侧跳转由面板自己渲染）；显式传入时按传入值透传。
   * 若显式 `showQuickJumper: true`，使用 Pagination 自带跳转，不再另画面板跳转框。
   */
  pagination?: PanelPaginationConfig;
  /** 默认排序 */
  defaultSort?: { prop: string; order: "asc" | "desc" };
  /** 固定过滤（并入每次查询，不出现在 URL） */
  fixed?: Record<string, string>;
  /**
   * Toolbar config, or `false` to hide the entire toolbar bar.
   * - `false` → do not render the toolbar (`data-panel-toolbar`) at all
   * - 没有任何可见按钮、也没有左侧标签时，这一行不占高度
   * - omit / `{}` / Record → Unified toolbar Record (existing behavior)
   * Declared keys: omit show→true, omit disable→false (caller truth).
   * 省略键 → 内置按数据源方法推断（create／update／remove／import 看源上是否有对应方法；view／print／export／columns／density／fullscreen／copy 默认开）。声明键请写明确 true｜false｜object。Undeclared builtins append after declared.
   * Object key write order = display order. Custom keys require `action`.
   * `show`／`disable`／`action` 接收 `{ selected, rows, query }`；零参函数仍可用。
   * No `extra` / `order`.
   */
  toolbar?: false | PanelToolbarConfig;
  /**
   * 批量条配置，或 `false` 隐藏整条（有选中时也不出现）。
   * 默认只显示 `remove`（批量删除；未声明时回落是否存在 dataSource.remove／removeBatch）和 `clear`（取消勾选，靠右最后）。
   * 自定义键须提供 `action(ctx)`，可写 `confirm`。
   * 省略／`{}` 时即上述默认两项，不必再把默认按钮写进配置。
   */
  batchBar?: false | BatchBarConfig;

  /**
   * 页面提示条，渲染在工具栏（含工具栏左侧标签）下方、表格上方。
   * 字符串简写为 info 提示；对象为完整 {@link DataAlertConfig}（透传 Alert 全部参数，另加 show／key）。
   * `false`／`null`／省略／`show: false` 不显示。函数在渲染时求值。
   * 本插槽默认可关闭（`closable` 默认 true）；`banner` 默认 false，与 Alert 一致。
   * 点击关闭会先隐藏提示，再调用 `onClose`；换一条提示（或先关掉再传入）会重新显示。
   */
  alert?: DataAlertProp;
  /**
   * 页面通知条，渲染位置与 {@link alert} 相同：工具栏（含工具栏左侧标签）下方、表格上方。
   * 字符串简写为通知文案；对象为完整 {@link DataNoticeBarConfig}（透传 NoticeBar 全部参数，另加 show／key）。
   * `false`／`null`／省略／`show: false` 不显示。函数在渲染时求值。
   * 本插槽默认可关闭（`closable` 默认 true），`rounded` 默认 `md`。
   * 点击关闭会先隐藏通知条，再调用 `onClose`；换一条（或先关掉再传入）会重新显示。
   */
  noticeBar?: DataNoticeBarProp;
  /** 选中行变化时回调（含清空）。参数为当前页已选中的行对象。 */
  onSelectionChange?: (selected: Row[]) => void;
  /** 界面语言（内置 zh-CN / en-US），默认 zh-CN */
  locale?: Locale;
  /** 覆盖文案 */
  messages?: Partial<Messages>;
  /** 导出文件名（不含扩展名），默认取 title */
  exportName?: string;
  /** 初始行高密度，默认 comfortable（舒适） */
  defaultDensity?: Density;
  /** 自定义单元格渲染（按列 prop） */
  renderCell?: Record<string, (row: Row) => unknown>;
  /** 任一写操作成功后回调 */
  onChanged?: () => void;
  /**
   * 行是否禁用选择／删除／行内编辑（对齐旧清晰禁用；替代魔字段 `row.locked`）。
   * 缺省时回落 `!!row.locked` 以兼容旧数据。
   */
  isRowDisabled?: (row: Row) => boolean;
  /**
   * 为 false 时不因数据源推断的查看／编辑／删除能力自动补操作列。
   * 仍可用 columns 声明 `type:"actions"`。默认 true（兼容旧行为）。
   */
  autoActions?: boolean;
  /**
   * 点击行（避开勾选、按钮、链接）时回调。传入则只走此回调，不再打开详情。
   * 默认点击行不会打开详情；需要点击行打开时请设 {@link openViewOnRowClick}。
   */
  onRowClick?: (row: Row) => void;
  /**
   * 点击行是否打开详情。默认 `false`，只能通过操作列眼睛打开。
   * 为 `true` 且行操作「查看」会显示时，点击行（避开勾选、按钮、链接）打开详情。
   * 若同时传了 `onRowClick`，只走回调，不自动打开详情。
   */
  openViewOnRowClick?: boolean;
  /**
   * 新增保存成功后是否打开该条详情。默认 `false`。
   * 为 `true` 且创建结果带 `item`（或可解析出新建行）时，关表单并刷新列表后打开详情。
   */
  openViewAfterCreate?: boolean;
  /** 接管导入：收到解析后的行（xlsx／csv／json／xml；缺省时走 dataSource.importRows） */
  onImportRows?: (rows: Record<string, string>[]) => void;
  /** 接管导出：缺省时面板自行拉取全部行并生成文件下载 */
  onExport?: (
    format: ExportFormat,
    ctx: ExportContext,
  ) => void | Promise<void>;
  /**
   * 分页／排序／搜索是否与地址栏双向同步。默认 `true`（与旧行为一致）。
   * `false` 关闭，避免同页多面板或抽屉抢参数。
   * `{ prefix: "p1" }` 把参数写成 `p1_page`、`p1_sort`、`p1_name` 等。
   */
  syncUrl?: SyncUrl;
  /**
   * 选择每页条数时是否写入 cookie `pageSize`，默认 `true`。
   * 初始条数：地址栏 `pageSize` 优先，其次读该 cookie，再才是
   * `pagination.pageSize`。传 `false` 关闭读写。
   */
  pageSizeCookie?: boolean;
  /** 额外 class（加在卡片上） */
  class?: string;
  /**
   * 面板根节点内的额外内容（如自定义 Modal）。
   * 与 DataView 不同：此处不替换列表／详情主体；扩展详情字段请用 `view.render`。
   */
  children?: unknown;
  /**
   * Optional tabs on the left of the toolbar, using the layout Tabs component.
   * A tab without `children` shows the default table, batch bar and pagination.
   * When `tabs` is set, the active tab key is attached as a query param on
   * every API request (list / refresh / search / export / import / create /
   * update / delete / detail). A panel without tabs never sends that param.
   * Switching tabs resets to page 1 and refetches (cached tab+query hits skip the network).
   */
  tabs?: DataChromeTab[];
  /** Controlled active tab key */
  activeTab?: string;
  /** Uncontrolled initial tab key */
  defaultActiveTab?: string;
  onTabChange?: (key: string) => void;
  /** Tab style, default `line` */
  tabType?: DataChromeTabType;
  /**
   * Query key used to activate the current tab from the URL, write it back
   * on change, and attach it to API requests. Default `tab`.
   * Pass `false` to disable URL sync and to skip the tab query on requests
   * (purely visual tabs).
   */
  tabParam?: string | false;
  /**
   * 日期列／详情项的展示格式，缺省 `YYYY-MM-DD`。
   * 只影响列表和详情的时间显示，不改变日期选择器。列／字段上的 `format` 优先。
   */
  dateFormat?: string;
  /**
   * 日期时间列／详情项的展示格式，缺省 `YYYY-MM-DD HH:mm:ss`。
   * 只影响列表和详情的时间显示，不改变日期时间选择器。列／字段上的 `format` 优先。
   */
  dateTimeFormat?: string;
}

import {
  ACT_TONE_HOVER,
  ACTS_CLS,
  bool,
  Btn,
  CARD_STYLE,
  CELL_EDIT_CLS,
  dataPanelDialogZ,
  type DataTitleType,
  densityTableCls,
  ED_WRAP_CLS,
  FS_CLS,
  g,
  headerBarCls,
  ICON_BTN,
  inlineEditorInputWidthStyle,
  JUMP_CLS,
  liftDataPanelFullscreen,
  onServer,
  panelHandles,
  PG_CLS,
  PG_CTRLS_CLS,
  PGSIZE_SELECT_CLS,
  PGSIZE_WRAP_CLS,
  POP_OVERLAY_CLS,
  printHtml,
  RANGE_CLS,
  readDataPanelPrefs,
  refreshers,
  restoreDataPanelFullscreen,
  ROW_CLS,
  SWITCH_ANIM_MS,
  TABLE_WRAP_BELOW_ALERT_CLS,
  TABLE_WRAP_CLS,
  TB_FIRST_STYLE,
  TB_LAST_STYLE,
  TB_NF_STYLE,
  TB_NL_STYLE,
  TB_STYLE,
  TONE,
  TOOLBAR_BAR_CLS,
  writeDataPanelPrefs,
} from "./data-panel-chrome.tsx";
import { uiViewText } from "../../locale.ts";

/** 选择列勾选：官方 Checkbox 底纹 + 更明显的禁用灰底（深浅色） */
const SELECT_CB_CLS = `dp-select-cb h-4 w-4 ${checkboxInputSurface}`;

export {
  DATA_PANEL_CSS,
  type DataPanelHandle,
  type DataViewHandle,
  getDataPanel,
  getDataPanelQuery,
  getDataPanelSelected,
  getDataView,
  getDataViewRecord,
  openDataPanelForm,
  openDataPanelView,
  openDataViewForm,
  refreshDataPanel,
  setDataPanelQuery,
} from "./data-panel-chrome.tsx";
export type { DataChromeTab, DataChromeTabType } from "./data-panel-tabs.tsx";

export function DataPanel(props: PanelProps): JSXRenderable {
  const m = resolveDataPanelMessages(props.locale, props.messages);
  const tr = (tpl: string, params?: Record<string, string | number>) =>
    formatMessage(tpl, params);
  const key = props.panelKey ?? "data-panel";
  const tabParam = props.tabParam === false
    ? ""
    : (props.tabParam ?? DEFAULT_TAB_PARAM);
  const tabKey = createSignal(resolveInitialTabKey({
    tabs: props.tabs,
    activeTab: props.activeTab,
    defaultActiveTab: props.defaultActiveTab,
    panelKey: key,
    tabParam,
  }));
  /** 只在父级 `activeTab` 真正变化时回写，避免点击后用过期的受控值把 tabKey 打回去 */
  const lastControlledTab: { value: string | undefined } = {
    value: props.activeTab,
  };
  const tabReload = { run() {} };
  const handleTabChange = (next: string) => {
    if (next === tabKey.value) {
      props.onTabChange?.(next);
      return;
    }
    tabKey.value = next;
    rememberTabKey(key, next);
    if (tabParam) writeTabToLocation(tabParam, next);
    props.onTabChange?.(next);
    tabReload.run();
  };
  if (typeof globalThis.addEventListener === "function") {
    const onPop = () => {
      if (!tabParam || !props.tabs?.length) return;
      const next = resolveInitialTabKey({
        tabs: props.tabs,
        activeTab: props.activeTab,
        defaultActiveTab: props.defaultActiveTab,
        panelKey: key,
        tabParam,
      });
      if (next && next !== tabKey.value) handleTabChange(next);
    };
    globalThis.addEventListener("popstate", onPop);
    onCleanup(() => globalThis.removeEventListener("popstate", onPop));
  }
  const rowKey = props.rowKey ?? "id";
  const idOf = (r: Row): string => itemRowId(r, rowKey);
  const dateFormat = props.dateFormat?.trim() || DEFAULT_PANEL_DATE_FORMAT;
  const dateTimeFormat = props.dateTimeFormat?.trim() ||
    DEFAULT_PANEL_DATETIME_FORMAT;
  const inputColumns = applyDateFormats(
    normalizeColumns(props.columns),
    dateFormat,
    dateTimeFormat,
  );
  /** 数据列（不含 selection／index 系统列）——数据源／导出／合计用 */
  const dataInputColumns = inputColumns.filter(
    (c) => !isSelectionColumn(c) && !isIndexColumn(c),
  );
  const searchFields = fieldsOf(props.search);
  const formFields = fieldsOf(props.form);
  const viewItems = fieldsOf(props.view);
  const searchDefs = enrichSearchFields(searchFields, dataInputColumns);
  const formDefs = enrichFormFields(formFields, dataInputColumns);
  const pageSizes = props.pagination?.pageSizeOptions ??
    DEFAULT_DATA_PANEL_PAGE_SIZES;
  /** 有表单字段或 form.render 时本地源可写；旁路 Modal 也可靠 onDataChange */
  const canWriteLocal = formDefs.length > 0 || !!props.form?.render ||
    !!props.onDataChange ||
    viewItems.some((it) => it.click === "toggle");

  // 拉数优先级：dataSource ＞ baseRoute（API）＞ 只传 data（本地）。data+baseRoute 时源仍是 API，首屏用 data。
  const emptyLocalSource = () =>
    createLocalDataSource({
      rows: [],
      columns: dataInputColumns,
      search: searchDefs,
      form: formDefs,
      rowKey,
      fixed: props.fixed,
      onChange: props.onDataChange,
      writable: canWriteLocal,
    });
  function withTabOnList(source: DataSource): DataSource {
    const list = source.list.bind(source);
    return {
      ...source,
      list(query: Query) {
        if (source.sync) return list(query);
        const tab = resolveTabQuery(props.tabs, tabParam, tabKey.value);
        if (!tab) return list(query);
        if (query.filters?.[tab.param] === tab.value) return list(query);
        return list({
          ...query,
          filters: { ...query.filters, [tab.param]: tab.value },
        });
      },
    };
  }
  function apiSource(): DataSource {
    try {
      return createApiDataSource({
        baseRoute: props.baseRoute!,
        resource: props.resource,
        apiMode: props.apiMode,
        rowKey,
        headers: props.apiHeaders,
        credentials: props.apiCredentials,
        pageSize: props.pagination?.pageSize,
        fetch: wrapFetchWithTabParam(
          globalThis.fetch.bind(globalThis),
          () => resolveTabQuery(props.tabs, tabParam, tabKey.value),
        ),
      });
    } catch (e) {
      // SSR 没有 location.pathname 时无法把 "/api" 拼成资源根；先出空表，客户端再拉数。
      if (onServer()) return emptyLocalSource();
      throw e;
    }
  }
  const ds: DataSource = props.dataSource
    ? withTabOnList(props.dataSource)
    : props.baseRoute
    ? apiSource()
    : props.data !== undefined
    ? createLocalDataSource({
      rows: props.data,
      columns: dataInputColumns,
      search: searchDefs,
      form: formDefs,
      rowKey,
      fixed: props.fixed,
      onChange: props.onDataChange,
      writable: canWriteLocal,
    })
    : emptyLocalSource();
  // 传入 data 且源是远程异步时，首屏用 data，挂载不请求 list。
  // 同步 dataSource 仍按自身 list 出首屏（例如本地分页演示）。
  const seedDataWithApi = props.data !== undefined &&
    (!!props.baseRoute || !!props.dataSource) &&
    !ds.sync;

  const sourcePageSize = (() => {
    const n = (ds as ApiDataSource).pageSize;
    return typeof n === "number" && Number.isFinite(n) && n >= 1
      ? n
      : undefined;
  })();
  const defaultPageSize = props.pagination?.pageSize ?? sourcePageSize ??
    DEFAULT_DATA_PANEL_PAGE_SIZE;

  const caps = {
    create: !!ds.create,
    update: !!ds.update,
    view: true,
    remove: !!(ds.remove || ds.removeBatch),
    import: !!ds.importRows,
    export: true,
    print: true,
    columns: true,
    density: true,
    fullscreen: true,
    copy: true,
  };
  // Undeclared show = resolve(ctrl, data-source fallback). Handlers (action/on*) never imply visibility.
  const toolbarHidden = props.toolbar === false;
  const tbCfg: PanelToolbarConfig =
    props.toolbar && typeof props.toolbar === "object" ? props.toolbar : {};
  /** 行操作配置：来自 columns 里 type:"actions" 的 `actions` 字段（废止顶层 rowActions） */
  const actionsColIn = inputColumns.find(
    (c) => c.type === "actions" || c.prop === "__actions",
  );
  const raCfg: RowActionsConfig = actionsColIn?.actions ?? {};
  assertToolbarConfig(tbCfg);
  const batchBarHidden = props.batchBar === false;
  const bbCfg: BatchBarConfig =
    props.batchBar && typeof props.batchBar === "object" ? props.batchBar : {};
  assertBatchBarConfig(props.batchBar);
  assertRowActionsConfig(raCfg);
  assertRowActionsConfig(resolveViewActionsCfg(props.view));
  assertFooterActionsConfig(
    props.form?.actions,
    ["submit", "cancel"],
    "DataPanel form.actions",
  );
  assertFooterActionsConfig(
    props.search?.actions,
    ["submit", "reset"],
    "DataPanel search.actions",
  );
  const tbResolved = (name: ToolbarBuiltin, fallback: boolean) =>
    resolveActionCtrl(tbCfg[name], fallback, panelActionCtx());
  const rowResolved = (
    name: RowBuiltin,
    row: Row,
    fallback: boolean,
  ) => resolveRowActionCtrl(raCfg[name], row, fallback);
  /** Whether a builtin row action might appear for any row (drives actions column). */
  const rowMayShow = (name: RowBuiltin, fallback: boolean): boolean => {
    const raw = raCfg[name];
    // Key absent → undeclared path uses fallback (data-source inference). Key present with undefined → same.
    if (!(name in raCfg)) return fallback;
    if (raw === undefined) return fallback;
    if (typeof raw === "boolean") return raw;
    if (typeof raw.show === "function") return true;
    // Declared object: omit show → true (caller truth)
    return resolveRowActionCtrl(raw, {}, fallback).show;
  };
  const hasCustomRowAction = Object.keys(raCfg).some((k) => !isRowBuiltin(k));
  const needActions = props.autoActions !== false && !!(
    rowMayShow("view", caps.view) ||
    rowMayShow("edit", caps.update) ||
    rowMayShow("remove", caps.remove) ||
    hasCustomRowAction
  );
  const viewAvailable = rowMayShow("view", caps.view);
  const rowOpensView = !!props.onRowClick ||
    (!!props.openViewOnRowClick && viewAvailable);
  /** 含 selection／index／actions 的完整列（selection 只在 columns 声明时出现；actions 缺省可兼容自动补） */
  const panelColumns = resolvePanelColumns(inputColumns, {
    needActions,
  });
  /** 数据列（解析后，不含系统列） */
  const columns = panelColumns.filter((c) => !isSystemColumn(c));
  const selectionColumn = panelColumns.find(isSelectionColumn);
  const actionsColumn = panelColumns.find(isActionsColumn);
  const isLocked = (r: Row) =>
    props.isRowDisabled ? !!props.isRowDisabled(r) : !!r.locked;
  /** 勾选禁用：面板 isRowDisabled／row.locked，或 selection 列 disable。 */
  const isSelectDisabled = (r: Row) =>
    isLocked(r) || evalColumnDisable(selectionColumn?.disable, r);
  /** 操作列整行禁用：叠加到各按钮的 disable（不含 isLocked，以免改变查看／编辑的既有锁定行为）。 */
  const isActionsColDisabled = (r: Row) =>
    evalColumnDisable(actionsColumn?.disable, r);
  /** 数据行列内编辑禁用。 */
  const isInlineDisabled = (c: Column, r: Row) =>
    isLocked(r) || evalColumnDisable(c.disable, r);

  /**
   * 分页（page／pageSize）与排序默认与地址栏双向同步。
   * `syncUrl={false}` 关闭；`syncUrl={{ prefix: "p1" }}` 给参数加前缀，避免同页多面板抢参数。
   * 配置了 search 时，搜索字段一并写入／回填。首帧从 location.search 读入
   * （与 queryToParams 约定对称）；无 location 时（SSR）跳过。
   */
  const urlSync = props.syncUrl !== false;
  const urlPrefix = typeof props.syncUrl === "object"
    ? props.syncUrl.prefix
    : undefined;
  const urlPartial: Partial<Query> = urlSync && g.location?.search
    ? queryFromParams(
      new URLSearchParams(g.location.search.replace(/^\?/, "")),
      {
        searchNames: searchDefs.map((s) => fieldProp(s)),
        fixed: props.fixed,
        prefix: urlPrefix,
      },
    )
    : {};
  const cookiePageSize = props.pageSizeCookie === false
    ? undefined
    : readPageSizeCookie();
  const pag = props.pagination;
  let initialQuery: Query = {
    page: urlPartial.page ?? pag?.page ?? 1,
    pageSize: urlPartial.pageSize ?? cookiePageSize ?? pag?.pageSize ??
      defaultPageSize,
    sort: urlPartial.sort ?? (props.defaultSort?.prop ?? ""),
    order: urlPartial.order ??
      (props.defaultSort?.order === "desc" ? "desc" : "asc"),
    filters: {
      ...(urlPartial.filters ?? {}),
      ...(props.fixed ?? {}),
    },
  };

  // 首帧数据：data+baseRoute 用传入的 data，总数用 pagination.total；否则同步数据源直接计算。
  // 只传 baseRoute、不传 data 时不要因写了 pagination.total 就跳过请求（没有行）。
  // 同页多面板共用 URL page 时，小数据集易出现 page 越界 → rows=[] 且 total>0
  // （「暂无数据」+「第 11-6 条」）。load() 内已夹页，但有 first 时 onMount 不调 load，须在此夹。
  let first: ListResult | undefined = seedDataWithApi
    ? {
      rows: props.data ?? [],
      total: typeof pag?.total === "number"
        ? pag.total
        : (props.data ?? []).length,
    }
    : undefined;
  if (!first && ds.sync) first = ds.list(initialQuery) as ListResult;
  if (first) {
    const ps = Math.max(1, initialQuery.pageSize || defaultPageSize);
    const last = Math.max(1, Math.ceil(first.total / ps));
    if (initialQuery.page > last) {
      initialQuery = { ...initialQuery, page: last };
      // 同步源按夹页后的 query 重算；纯 async 源等 onMount/load 再夹
      if (ds.sync) first = ds.list(initialQuery) as ListResult;
    }
  }

  const rows = createSignal<Row[]>(first?.rows ?? []);
  const total = createSignal(first?.total ?? 0);
  const query = createSignal<Query>(initialQuery);
  const loading = createSignal(false);
  const density = createSignal<Density>(
    props.defaultDensity ?? "comfortable",
  );
  /** 密度菜单受控开闭：选后写 false，避免仅靠 __lastDropdownClose／冒泡关不掉 */
  const densityOpen = createSignal(false);
  const panelFs = createSignal(false);
  /** 全屏壳当前 z-index。页面 200；在弹窗或抽屉里为宿主再加 20。 */
  const panelLayerZ = createSignal(200);
  let panelShell: HTMLElement | null = null;
  const alertState = createDataAlertState();
  const noticeBarState = createDataNoticeBarState();
  const selected = createSignal<string[]>([]);
  const viewRow = createSignal<Row | null>(null);
  const hidden = createSignal<Record<string, boolean>>(
    Object.fromEntries(
      columns.filter((c) => c.hidden).map((c) => [c.prop, true]),
    ),
  );
  // 搜索默认弹窗；search.mode 为 expand 时在工具栏下方展开。每个字段一个 signal，输入时不会重渲染输入框
  const searchMode = props.search?.mode === "expand" ? "expand" : "modal";
  const searchOpen = createSignal(
    searchMode === "expand" &&
      searchDefs.some((s) => {
        const k = fieldProp(s);
        if (props.fixed && k in props.fixed) return false;
        const v = initialQuery.filters[k];
        return typeof v === "string" && v.trim() !== "";
      }),
  );
  const searchLazy = lazyKinds(
    searchDefs.map((s) => s.type ?? "text"),
    PANEL_LAZY_KINDS,
  );
  if (searchOpen.value && searchLazy.length && !fieldsReady(searchLazy)) {
    void ensureFields(searchLazy);
  }
  const searchErrors = createSignal<Record<string, string>>({});
  const sfields: Record<string, ReturnType<typeof createSignal<string>>> = {};
  for (const sdef of searchDefs) {
    sfields[fieldProp(sdef)] = createSignal(
      initialQuery.filters[fieldProp(sdef)] ?? "",
    );
  }
  const smfields: Record<string, ReturnType<typeof createSignal<string[]>>> =
    {};
  for (const sdef of searchDefs) {
    const v = sfields[fieldProp(sdef)].value;
    smfields[fieldProp(sdef)] = createSignal<string[]>(
      v.split(",").filter(Boolean),
    );
  }

  function selectedRows(): Row[] {
    const set = new Set(selected.value);
    return rows.value.filter((r) => set.has(idOf(r)));
  }

  function setSelected(ids: string[]): void {
    const prev = selected.value;
    selected.value = ids;
    if (
      prev.length === ids.length &&
      prev.every((id, i) => id === ids[i])
    ) {
      return;
    }
    props.onSelectionChange?.(selectedRows());
  }

  function panelActionCtx(): PanelActionContext {
    return {
      selected: selectedRows(),
      rows: rows.value,
      query: query.value,
    };
  }

  const fieldRequired = (
    f: { required?: boolean; rules?: { required?: boolean }[] },
  ) => !!f.required || !!(f.rules && f.rules.some((r) => r.required));
  const jump = createSignal("");
  /**
   * 视口档：移动（≤639.98px / max-sm）、平板（640px–1279.98px）、电脑（≥1280px / xl）。
   * SSR／无 matchMedia 时视为电脑端，底栏用 `full`。
   */
  const viewportTier = createSignal<"mobile" | "tablet" | "desktop">("desktop");
  let seq = 0;

  const listParams = (q: Query, forUrl: boolean) =>
    queryToParams(q, {
      forUrl,
      defaultPageSize,
      defaultSort: props.defaultSort,
      fixed: props.fixed,
      prefix: urlPrefix,
      currentParams: forUrl
        ? new URLSearchParams(String(g.location?.search || ""))
        : undefined,
      searchNames: searchDefs.map(fieldProp),
    });

  // ---- data loading
  /** 工具栏刷新最短 busy，避免本地同步 list 瞬间结束导致 loading 从未上屏 */
  const REFRESH_MIN_BUSY_MS = 320;
  type LoadOpts = {
    minBusyMs?: number;
    notify?: boolean;
    bypassCache?: boolean;
  };
  const tabListCache = createTabListCache();
  function usesTabListCache(): boolean {
    return !!tabParam && !!props.tabs?.length && !ds.sync;
  }
  function invalidateCurrentTabCache(): void {
    if (usesTabListCache()) tabListCache.invalidateTab(tabKey.value);
  }
  async function holdBusy(started: number, minMs?: number): Promise<void> {
    if (!minMs) return;
    const left = minMs - (Date.now() - started);
    if (left > 0) {
      await new Promise<void>((r) => setTimeout(r, left));
    }
  }
  async function load(syncUrl = true, opts?: LoadOpts): Promise<void> {
    const my = ++seq;
    const started = Date.now();
    const q = query.value;
    const listQuery: Query = {
      ...q,
      filters: { ...q.filters, ...(props.fixed ?? {}) },
    };
    const useCache = usesTabListCache();
    if (useCache && !opts?.bypassCache) {
      const hit = tabListCache.get(
        tabListCacheKey({ tabKey: tabKey.value, query: listQuery }),
      );
      if (hit) {
        if (my !== seq) return;
        const lastHit = Math.max(1, Math.ceil(hit.total / q.pageSize));
        if (q.page > lastHit) {
          query.value = { ...q, page: lastHit };
          return load(syncUrl, opts);
        }
        rows.value = hit.rows;
        const openHit = viewRow.value;
        if (openHit) refreshOpenView(idOf(openHit));
        total.value = hit.total;
        setSelected([]);
        if (urlSync && syncUrl && g.history && g.location) {
          const params = listParams(q, true);
          if (tabParam && props.tabs?.length && tabKey.value) {
            params.set(tabParam, tabKey.value);
          }
          const qs = params.toString();
          const hash = (g.location as { hash?: string }).hash || "";
          replaceHistoryUrl(
            g.location.pathname + (qs ? `?${qs}` : "") + hash,
            null,
          );
        }
        loading.value = false;
        return;
      }
    }
    loading.value = true;
    let res: ListResult;
    try {
      // 始终再次调用数据源 list（远程 Promise 会等待；同步源也会再跑一遍过滤／分页）
      if (useCache) {
        const loaded = await loadTabListResult({
          cache: tabListCache,
          tabKey: tabKey.value,
          query: listQuery,
          bypassCache: opts?.bypassCache,
          list: () => Promise.resolve(ds.list(listQuery)),
        });
        res = loaded.result;
      } else {
        res = await Promise.resolve(ds.list(listQuery));
      }
    } catch (e) {
      if (my !== seq) return;
      await holdBusy(started, opts?.minBusyMs);
      if (my !== seq) return;
      loading.value = false;
      message.error((e as Error)?.message || m.networkError);
      return;
    }
    if (my !== seq) return;
    const last = Math.max(1, Math.ceil(res.total / q.pageSize));
    if (q.page > last) {
      query.value = { ...q, page: last };
      return load(syncUrl, opts);
    }
    rows.value = res.rows;
    const open = viewRow.value;
    if (open) refreshOpenView(idOf(open));
    total.value = res.total;
    setSelected([]);
    if (urlSync && syncUrl && g.history && g.location) {
      const params = listParams(q, true);
      if (tabParam && props.tabs?.length && tabKey.value) {
        params.set(tabParam, tabKey.value);
      } else if (tabParam) {
        const kept = new URLSearchParams(
          String((g.location as { search?: string }).search || "").replace(
            /^\?/,
            "",
          ),
        ).get(tabParam);
        if (kept) params.set(tabParam, kept);
      }
      const qs = params.toString();
      const hash = (g.location as { hash?: string }).hash || "";
      replaceHistoryUrl(
        g.location.pathname + (qs ? `?${qs}` : "") + hash,
        null,
      );
    }
    await holdBusy(started, opts?.minBusyMs);
    if (my !== seq) return;
    loading.value = false;
    if (opts?.notify) message.success(m.refreshed);
  }
  /**
   * 工具栏刷新：必须再次 await ds.list 拉数（真请求／真重算），再配 loading 遮罩与成功／失败 toast。
   * minBusy 只保证同步源也能看见转圈，不能替代 list 调用。
   */
  function refreshFromToolbar(): Promise<void> {
    invalidateCurrentTabCache();
    return load(false, {
      minBusyMs: REFRESH_MIN_BUSY_MS,
      notify: true,
      bypassCache: true,
    });
  }
  refreshers.set(key, () => {
    invalidateCurrentTabCache();
    return load(false, { bypassCache: true });
  });
  tabReload.run = () => {
    if (!usesTabListCache()) return;
    query.value = queryAfterTabChange(query.value);
    void load();
  };

  function setQuery(patch: Partial<Query>): void {
    if (patch.pageSize != null && props.pageSizeCookie !== false) {
      writePageSizeCookie(patch.pageSize);
    }
    query.value = { ...query.value, ...patch };
    void load();
  }

  /** 可见列（含系统列；按 columns 写入序） */
  const columnsVisible = () =>
    panelColumns.filter((c) => c.prop && !hidden.value[c.prop!]);
  /** 可见数据列 */
  const dataColumnsVisible = () =>
    columnsVisible().filter((c) => !isSystemColumn(c));
  const showIndexCol = () => columnsVisible().some((c) => isIndexColumn(c));
  const indexColLabel = () =>
    panelColumns.find((c) => isIndexColumn(c))?.label || "#";
  const actionsColLabel = () => {
    const lab = panelColumns.find((c) => isActionsColumn(c))?.label;
    return (lab && String(lab).trim()) ? lab : m.actions;
  };
  /** 重置列：回到列定义里的 default hidden */
  const defaultHidden = (): Record<string, boolean> =>
    Object.fromEntries(
      panelColumns.filter((c) => c.hidden && c.prop).map((
        c,
      ) => [c.prop!, true]),
    );

  // ---- 首次加载（异步数据源）与本地偏好（@dreamer/storage/client：列／密度／全屏）
  onMount(() => {
    // 服务端渲染（含 happy-dom）也会执行 onMount：不发请求、不读本地存储
    if (onServer()) return;
    void (async () => {
      const prefs = await readDataPanelPrefs(key);
      if (prefs.hidden) hidden.value = prefs.hidden;
      if (
        prefs.density === "compact" ||
        prefs.density === "comfortable" ||
        prefs.density === "loose"
      ) {
        density.value = prefs.density;
      }
      if (prefs.fullscreen) setPanelFullscreen(true);
      if (!first) void load(false);
    })();
    const onKey = (e: Event) => {
      const ke = e as KeyboardEvent;
      if (ke.key === "Escape" && panelFs.value) {
        applyFullscreenChrome(false);
        void writeDataPanelPrefs(key, { fullscreen: false });
      }
    };
    const mqMobile = globalThis.matchMedia?.(DATA_PANEL_MOBILE_MQ);
    const mqTablet = globalThis.matchMedia?.(DATA_PANEL_TABLET_MQ);
    if (mqMobile || mqTablet) {
      const syncViewport = () => {
        viewportTier.value = viewportTierFromMedia(
          mqMobile?.matches,
          mqTablet?.matches,
        );
      };
      syncViewport();
      mqMobile?.addEventListener("change", syncViewport);
      mqTablet?.addEventListener("change", syncViewport);
      onCleanup(() => {
        mqMobile?.removeEventListener("change", syncViewport);
        mqTablet?.removeEventListener("change", syncViewport);
      });
    }
    g.document?.addEventListener?.("keydown", onKey);
    onCleanup(() => {
      g.document?.removeEventListener?.("keydown", onKey);
      applyFullscreenChrome(false);
    });
  });
  function saveHidden(next: Record<string, boolean>): void {
    hidden.value = next;
    void writeDataPanelPrefs(key, { hidden: next });
  }

  // ---- 确认一律小气泡 Popconfirm（行内删除／批量删除）；不走 Modal 确认对话框
  const rowName = (r: Row): string => {
    const c = columns[0];
    return String(r[c?.prop ?? rowKey] ?? r.name ?? r.username ?? idOf(r));
  };

  function reportBulk(res: BulkResult, okText: string): void {
    const failed = res.failed ?? [];
    if (!failed.length) {
      message.success(okText);
      return;
    }
    const reason = failed[0].error;
    if ((res.removed ?? 0) > 0) {
      message.warning(
        tr(m.partial, { ok: res.removed ?? 0, fail: failed.length, reason }),
      );
    } else message.error(reason);
  }

  async function guarded<T>(fn: () => T | Promise<T>): Promise<T | undefined> {
    try {
      return await fn();
    } catch (e) {
      message.error((e as Error)?.message || m.networkError);
      return undefined;
    }
  }

  /** 真正执行删除。via:"batch" 走 removeBatch（缺省回落 remove）。 */
  async function doRemove(
    ids: string[],
    via: "row" | "batch" = "row",
  ): Promise<void> {
    const fn = via === "batch" ? (ds.removeBatch ?? ds.remove) : ds.remove;
    if (!fn) return;
    const r = await guarded(() => fn(ids));
    if (r) reportBulk(r, m.deleted);
    const open = viewRow.value;
    if (open && ids.includes(idOf(open))) viewRow.value = null;
    invalidateCurrentTabCache();
    await load(false);
    props.onChanged?.();
  }

  /** 当前打开删除气泡确认的行 id（单行） */
  const popRow = createSignal<string | null>(null);
  /** 自定义行操作气泡：`row:{id}:{key}` */
  const popAct = createSignal<string | null>(null);
  /** 批量删除气泡是否打开 */
  const popBatch = createSignal(false);

  // ---- 行内编辑
  const editing = createSignal<{ id: string; prop: string } | null>(null);
  async function setField(
    row: Row,
    prop: string,
    value: unknown,
  ): Promise<void> {
    const id = idOf(row);
    let failed: string | undefined;
    let ok = false;
    if (ds.setField) {
      const r = await guarded(() => ds.setField!([id], prop, value));
      if (r) {
        ok = true;
        failed = r.failed?.[0]?.error;
      }
    } else if (ds.update) {
      const r = await guarded(() => ds.update!(id, { [prop]: value }));
      ok = true;
      if (r && r.ok === false) failed = r.message ?? m.invalid;
    }
    if (failed) message.error(failed);
    else if (ok) {
      message.success(m.saved);
      props.onChanged?.();
    }
    invalidateCurrentTabCache();
    await load(false);
  }

  // ---- 新增 / 编辑 Modal
  const formOpen = createSignal(false);
  const formId = createSignal("");
  /** 当前增改行；新增时为 null（form.title 回调收到 `{}`） */
  const formRow = createSignal<Row | null>(null);
  const formBusy = createSignal(false);
  const formErrors = createSignal<Record<string, string>>({});
  const formTop = createSignal("");
  const fields: Record<string, ReturnType<typeof createSignal<string>>> = {};
  for (const f of formDefs) fields[fieldProp(f)] = createSignal("");
  /** 多选字段的数组镜像（供 ui-view MultiSelect 绑定；与 fields 的逗号串保持同步） */
  const mfields: Record<string, ReturnType<typeof createSignal<string[]>>> = {};
  for (const f of formDefs) mfields[fieldProp(f)] = createSignal<string[]>([]);

  async function openForm(row?: Row): Promise<void> {
    formId.value = row ? idOf(row) : "";
    formRow.value = row ?? null;
    for (const f of formDefs) {
      const raw = row ? row[fieldProp(f)] : undefined;
      let v: string;
      if (raw === undefined || raw === null) {
        v = row ? "" : String(
          f.initial ??
            (f.type === "switch" ? (f.onOff ? f.onOff[0] : "true") : ""),
        );
      } else if (f.type === "datetime" || f.type === "date") {
        const s = formatDateTime(raw);
        v = f.type === "date" ? s.slice(0, 10) : s.slice(0, 16);
      } else if (f.type === "switch") {
        v = f.onOff ? String(raw) : (raw ? "true" : "false");
      } else if (Array.isArray(raw)) v = raw.join(",");
      else v = String(raw);
      if (f.type === "password") v = "";
      fields[fieldProp(f)].value = v;
      mfields[fieldProp(f)].value = v.split(",").filter(Boolean);
    }
    formErrors.value = {};
    formTop.value = "";
    const kinds = lazyKinds(
      formDefs.map((f) => f.type ?? "text"),
      PANEL_LAZY_KINDS,
    );
    if (kinds.length) await ensureFields(kinds);
    formOpen.value = true;
  }

  function readFormFieldValue(
    f: FormField,
    isEdit: boolean,
  ): { skip: boolean; value: unknown } {
    const v = fields[fieldProp(f)].value;
    if (f.type === "password" && isEdit && v === "") {
      return { skip: true, value: v };
    }
    if (f.type === "multiselect") {
      return { skip: false, value: v.split(",").filter(Boolean) };
    }
    if (f.type === "number") {
      return { skip: false, value: v === "" ? "" : Number(v) };
    }
    if (f.type === "datetime") {
      return { skip: false, value: v.replace(" ", "T") };
    }
    if (f.type === "switch" && !f.onOff) {
      return { skip: false, value: v === "true" };
    }
    return { skip: false, value: v };
  }

  function rawFormValues(isEdit: boolean): Record<string, unknown> {
    const body: Record<string, unknown> = {};
    for (const f of formDefs) {
      const got = readFormFieldValue(f, isEdit);
      if (got.skip) continue;
      body[fieldProp(f)] = got.value;
    }
    return body;
  }

  function formConditionCtx(): FormFieldConditionCtx {
    const isEdit = !!formId.value;
    return {
      values: rawFormValues(isEdit),
      mode: isEdit ? "edit" : "create",
      row: formRow.value,
    };
  }

  function collectValues(isEdit: boolean): Record<string, unknown> {
    const ctx = formConditionCtx();
    const body: Record<string, unknown> = {};
    for (const f of formDefs) {
      if (!isFormFieldVisible(f, ctx)) continue;
      const got = readFormFieldValue(f, isEdit);
      if (got.skip) continue;
      body[fieldProp(f)] = got.value;
    }
    return body;
  }

  async function submitForm(): Promise<boolean> {
    if (formBusy.value) return false;
    const id = formId.value;
    const values = collectValues(!!id);
    const visible = formDefs.filter((f) =>
      isFormFieldVisible(f, formConditionCtx())
    );
    const errs = validateForm(visible, values, !!id, m);
    if (Object.keys(errs).length) {
      /** 仅字段下红字；不再刷顶部「表单有误…」汇总 */
      formErrors.value = errs;
      formTop.value = "";
      return false;
    }
    formBusy.value = true;
    formErrors.value = {};
    formTop.value = "";
    let r: WriteResult;
    try {
      r = id ? await ds.update?.(id, values) : await ds.create?.(values);
    } catch (e) {
      formBusy.value = false;
      message.error((e as Error)?.message || m.networkError);
      return false;
    }
    formBusy.value = false;
    if (!r || r.ok) {
      const item = !id && props.openViewAfterCreate && r && "item" in r
        ? r.item
        : undefined;
      // Open the follow-up first, then close the form in the same
      // turn so the mask never disappears between the two modals.
      if (item) doView(item);
      formOpen.value = false;
      message.success(m.saved);
      invalidateCurrentTabCache();
      await load(false);
      props.onChanged?.();
      return true;
    }
    const msgs = { ...(r.messages ?? {}) };
    for (const f of r.fields ?? []) if (!msgs[f]) msgs[f] = m.invalid;
    if (Object.keys(msgs).length) {
      formErrors.value = msgs;
      return false;
    }
    message.error(r.message ?? m.invalid);
    return false;
  }

  // ---- 查看 Modal
  const doCreate = () => openForm();
  const doEdit = (r: Row) => openForm(r);
  let viewSeq = 0;
  /** 有自定义 view.render 时，详情由自定义内容自行拉数，面板不再请求 dataSource.view／get。 */
  const hasCustomViewRender = () => typeof props.view?.render === "function";
  /** 重新请求当前打开的详情；失败或返回空则保留现有 viewRow，不用列表行覆盖。 */
  function refreshOpenView(id: string): void {
    if (hasCustomViewRender()) return;
    const src = ds as {
      view?: (id: string) => Row | null | Promise<Row | null>;
      get?: (id: string) => Row | null | Promise<Row | null>;
    };
    const fetchView = typeof src.view === "function"
      ? src.view.bind(src)
      : typeof src.get === "function"
      ? src.get.bind(src)
      : null;
    if (!id || !fetchView) return;
    const my = ++viewSeq;
    void Promise.resolve(fetchView(id)).then((fresh) => {
      if (my !== viewSeq) return;
      if (!viewRow.value || idOf(viewRow.value) !== id) return;
      if (fresh) viewRow.value = fresh;
    }).catch((e) => {
      if (my !== viewSeq) return;
      message.error((e as Error)?.message || m.networkError);
    });
  }
  function doView(r: Row): void {
    viewRow.value = r;
    refreshOpenView(idOf(r));
  }

  panelHandles.set(key, {
    reload: () => {
      invalidateCurrentTabCache();
      return load(false, { bypassCache: true });
    },
    getQuery: () => query.value,
    setQuery,
    getSelected: () => selectedRows(),
    openForm,
    openView: (row) => {
      if (typeof row === "string") {
        const hit = rows.value.find((r) => idOf(r) === row);
        if (hit) doView(hit);
        else {
          viewRow.value = { [rowKey]: row };
          refreshOpenView(row);
        }
        return;
      }
      doView(row);
    },
  });
  onCleanup(() => {
    panelHandles.delete(key);
    refreshers.delete(key);
  });

  // ---- 导出 / 打印 / 导入
  async function fetchAll(): Promise<ListResult> {
    const q = query.value;
    const base = { ...q, filters: { ...q.filters, ...(props.fixed ?? {}) } };
    const size = 500;
    const all: Row[] = [];
    let totalAll = 0;
    for (let page = 1; page <= 200; page++) {
      const r = await ds.list({ ...base, page, pageSize: size });
      all.push(...r.rows);
      totalAll = r.total;
      if (all.length >= r.total || r.rows.length === 0) break;
    }
    return { rows: all, total: totalAll };
  }

  function downloadFile(
    file: { filename: string; mime: string; data: Uint8Array | string },
  ): void {
    const doc = g.document;
    if (!doc || !g.URL?.createObjectURL) return;
    // deno-lint-ignore no-explicit-any
    const blob = new Blob([file.data as any], { type: file.mime });
    const url = g.URL.createObjectURL(blob);
    const a = doc.createElement("a");
    a.href = url;
    a.download = file.filename;
    doc.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => g.URL?.revokeObjectURL(url), 1000);
  }

  async function exportAs(fmt: ExportFormat): Promise<void> {
    const cols = dataColumnsVisible().filter((c) => !c.noExport);
    try {
      if (props.onExport) {
        await props.onExport(fmt, {
          columns: cols,
          query: query.value,
          fetchAll,
        });
        return;
      }
      const all = await fetchAll();
      const exported = {
        format: fmt,
        title: props.title,
        basename: props.exportName ?? props.title,
        columns: cols,
        rows: all.rows,
        messages: m,
        totals: cols.some((c) => c.total)
          ? sumColumnTotals(all.rows, cols)
          : undefined,
      };
      downloadFile(
        fmt === "xlsx"
          ? (await import("./data-panel-export.ts")).buildExportFile(exported)
          : buildTextExportFile(exported),
      );
    } catch (e) {
      message.error((e as Error)?.message || m.exportFailed);
    }
  }

  function printTable(): void {
    const cols = dataColumnsVisible();
    const esc = (s: string) =>
      s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(
        ">",
        "&gt;",
      );
    const head = cols.map((c) => `<th>${esc(c.label ?? c.prop ?? "")}</th>`)
      .join("");
    const body = rows.value
      .map((r) =>
        `<tr>${
          cols.map((c) => `<td>${esc(displayValue(c, r, m))}</td>`).join("")
        }</tr>`
      )
      .join("");
    printHtml(
      `<!doctype html><title>${
        esc(props.title)
      }</title><style>body{font:13px sans-serif}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:4px 8px;text-align:center}</style><h3>${
        esc(props.title)
      }</h3><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`,
    );
  }

  /** 把解析后的行写入（表头可为列文案或字段名） */
  async function applyImportedRows(
    parsed: Record<string, string>[],
  ): Promise<void> {
    if (props.onImportRows) return props.onImportRows(parsed);
    const byLabel = new Map(columns.map((c) => [c.label, c.prop]));
    const mapped = parsed.map((r) =>
      Object.fromEntries(
        Object.entries(r).map(([k, v]) => [byLabel.get(k) ?? k, v]),
      )
    );
    const r = await ds.importRows?.(mapped);
    if (r) {
      message.success(
        tr(m.importDone, { created: r.created, failed: r.failed }),
      );
    }
    invalidateCurrentTabCache();
    await load(false);
    props.onChanged?.();
  }

  /** 按所选导入格式打开文件选择器并解析 */
  function pickImport(fmt: ImportFormat): void {
    const doc = g.document;
    if (!doc) return;
    const accept: Record<ImportFormat, string> = {
      xlsx:
        ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      csv: ".csv,text/csv",
      json: ".json,application/json",
      xml: ".xml,application/xml,text/xml",
    };
    const input = doc.createElement("input");
    input.type = "file";
    input.accept = accept[fmt];
    input.setAttribute("data-testid", "dp-import-input");
    input.setAttribute("data-import-format", fmt);
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        let parsed: Record<string, string>[];
        if (fmt === "xlsx") {
          const { parseXlsx } = await import("./data-panel-xlsx.ts");
          parsed = await parseXlsx(new Uint8Array(await file.arrayBuffer()));
        } else if (fmt === "json") {
          parsed = parseJsonRows(await file.text());
        } else if (fmt === "xml") {
          parsed = parseXmlRows(await file.text());
        } else {
          parsed = parseCsv(await file.text());
        }
        await applyImportedRows(parsed);
      } catch {
        message.error(m.importBad);
      }
    };
    input.click();
  }

  // ---- 密度 / 全屏 / 复制
  function applyFullscreenChrome(on: boolean): void {
    panelFs.value = on;
    const el = panelShell;
    if (el) {
      if (on) panelLayerZ.value = liftDataPanelFullscreen(el);
      else {
        restoreDataPanelFullscreen(el);
        panelLayerZ.value = 200;
      }
    }
    try {
      if (g.document?.body) {
        g.document.body.style.overflow = on ? "hidden" : "";
      }
    } catch { /* ignore */ }
  }
  /** 面板自己的弹窗：调用方传入的 z-index 与全屏壳之上一档，取较大值。 */
  const panelModalZ = (
    passed: number | (() => number) | undefined,
  ): number => {
    const need = dataPanelDialogZ(panelLayerZ.value);
    const n = typeof passed === "function" ? passed() : passed;
    return n != null && Number.isFinite(n) ? Math.max(n, need) : need;
  };
  /** 用户切换全屏：写 UI + 持久化；卸载清理勿走此函数以免抹掉已存偏好 */
  function setPanelFullscreen(on: boolean): void {
    applyFullscreenChrome(on);
    void writeDataPanelPrefs(key, { fullscreen: on });
  }
  function toggleFullscreen(): void {
    setPanelFullscreen(!panelFs.value);
  }
  function densityLabel(d: Density): string {
    if (d === "compact") return m.densityCompact;
    if (d === "loose") return m.densityLoose;
    return m.densityComfortable;
  }
  function setDensity(d: Density): void {
    density.value = d;
    densityOpen.value = false;
    void writeDataPanelPrefs(key, { density: d });
    message.success(tr(m.densitySet, { mode: densityLabel(d) }));
  }
  async function writeClipboard(text: string): Promise<void> {
    const nav = (globalThis as unknown as {
      navigator?: { clipboard?: { writeText?(s: string): Promise<void> } };
    }).navigator;
    if (typeof nav?.clipboard?.writeText === "function") {
      await nav.clipboard.writeText(text);
      return;
    }
    const doc = g.document;
    if (!doc) {
      throw new Error(
        uiViewText("没有 document", "沒有 document", "no document"),
      );
    }
    const ta = doc.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    doc.body.appendChild(ta);
    ta.select();
    const ok = typeof doc.execCommand === "function"
      ? doc.execCommand("copy")
      : false;
    ta.remove();
    if (!ok) {
      throw new Error(
        uiViewText(
          "execCommand 复制失败",
          "execCommand 複製失敗",
          "execCommand copy failed",
        ),
      );
    }
  }
  async function copySelected(): Promise<void> {
    const ids = selected.value;
    if (!ids.length) {
      message.warning(m.copyEmpty);
      return;
    }
    const idSet = new Set(ids);
    const cols = dataColumnsVisible().filter((c) => !c.noExport);
    const data = rows.value.filter((r) => idSet.has(idOf(r)));
    if (!data.length) {
      message.warning(m.copyEmpty);
      return;
    }
    const escCell = (s: string) => s.replace(/\t|\r?\n/g, " ");
    const header = cols.map((c) => escCell(c.label)).join("\t");
    const lines = data.map((r) =>
      cols.map((c) => escCell(displayValue(c, r, m))).join("\t")
    );
    try {
      await writeClipboard([header, ...lines].join("\n"));
      message.success(tr(m.copyDone, { n: data.length }));
    } catch {
      message.error(m.copyFailed);
    }
  }
  /** 必须是 getter：静态 overlay 会冻住 ✓；选中后关菜单 */
  const densityMenu = () => (
    <div
      class="flex min-w-28 flex-col gap-0.5 p-1"
      data-testid="dp-density-menu"
    >
      {([
        ["compact", m.densityCompact],
        ["comfortable", m.densityComfortable],
        ["loose", m.densityLoose],
      ] as const).map(([d, label]) => (
        <button
          type="button"
          class="rounded px-2 py-1.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
          data-testid={`dp-density-${d}`}
          aria-pressed={density.value === d ? "true" : "false"}
          onClick={() => setDensity(d)}
        >
          {label}
          {density.value === d ? " ✓" : ""}
        </button>
      ))}
    </div>
  );

  // ---- 工具栏
  // Object.keys write order = display order; undeclared builtins append in TOOLBAR_BUILTINS order.
  const TB_FALLBACK: Record<ToolbarBuiltin, boolean> = {
    create: caps.create,
    search: searchDefs.length > 0,
    refresh: true,
    print: caps.print,
    import: caps.import,
    export: caps.export,
    columns: caps.columns,
    density: caps.density,
    fullscreen: caps.fullscreen,
    copy: caps.copy,
  };
  type TbSlot =
    | {
      kind: "builtin";
      name: ToolbarBuiltin;
      disable: boolean;
      title?: string;
      label?: string;
      tone?: ActionTone;
      action?: () => void;
    }
    | {
      kind: "custom";
      key: string;
      disable: boolean;
      label: unknown;
      icon?: unknown;
      title?: string;
      tone?: ActionTone;
      action: () => void;
    };

  /**
   * Always wrap with Tooltip when content is non-empty.
   * Callers resolve content via actionTipText: title ?? label ?? builtin ?? key.
   * 工具栏／操作列 tip 默认 placement=auto（优选上方，贴边则翻转）；Popconfirm 打开时用 `disabled` 压掉同锚点 tip（不挡确认钮）。
   */
  const tipWrap = (
    content: string | undefined,
    node: unknown,
    opts?: {
      placement?: "top" | "bottom" | "auto";
      disabled?: boolean | (() => boolean);
    },
  ) =>
    content
      ? (
        <Tooltip
          content={content}
          placement={opts?.placement ?? "auto"}
          disabled={opts?.disabled}
        >
          {node}
        </Tooltip>
      )
      : node;

  const toneActCls = (tone?: ActionTone): string => {
    if (!tone || tone === "default") return "";
    const hover = ACT_TONE_HOVER[tone] ?? "";
    // danger keeps legacy dp-act-del (tests / existing styles) plus dp-act-danger
    if (tone === "danger") return ` dp-act-del dp-act-danger ${hover}`;
    return ` dp-act-${tone} ${hover}`;
  };

  const toolbarSlots = (): TbSlot[] => {
    const ctx = panelActionCtx();
    const wrap = (fn?: (c: PanelActionContext) => void) =>
      fn ? () => fn(panelActionCtx()) : undefined;
    const slots: TbSlot[] = [];
    const declared = new Set<string>();
    for (const key of Object.keys(tbCfg)) {
      declared.add(key);
      if (isToolbarBuiltin(key)) {
        // Declared: object omit show→true（声明即真相；省略键才回落数据源推断）
        const r = resolveActionCtrl(
          tbCfg[key],
          isToolbarBuiltin(key) ? TB_FALLBACK[key] : true,
          ctx,
        );
        if (!r.show) continue;
        slots.push({
          kind: "builtin",
          name: key,
          disable: r.disable,
          title: r.title,
          label: r.label,
          tone: r.tone,
          action: wrap(r.action),
        });
        continue;
      }
      const raw = tbCfg[key];
      // assertToolbarConfig already ensured action exists for custom keys
      if (typeof raw !== "object" || raw === null) continue;
      const r = resolveActionCtrl(raw, true, ctx);
      if (!r.show) continue;
      slots.push({
        kind: "custom",
        key,
        disable: r.disable,
        label: actionDisplayText(key, raw.label, r.title),
        icon: raw.icon,
        title: r.title,
        tone: r.tone,
        action: wrap(r.action)!,
      });
    }
    for (const name of TOOLBAR_BUILTINS) {
      if (declared.has(name)) continue;
      const r = tbResolved(name, TB_FALLBACK[name]);
      if (!r.show) continue;
      slots.push({
        kind: "builtin",
        name,
        disable: r.disable,
        title: r.title,
        label: r.label,
        tone: r.tone,
      });
    }
    const importAt = slots.findIndex((s) =>
      s.kind === "builtin" && s.name === "import"
    );
    const exportAt = slots.findIndex((s) =>
      s.kind === "builtin" && s.name === "export"
    );
    if (importAt >= 0 && exportAt >= 0 && exportAt < importAt) {
      const tmp = slots[exportAt];
      slots[exportAt] = slots[importAt];
      slots[importAt] = tmp;
    }
    return slots;
  };

  const TB_IDS: Record<ToolbarBuiltin, string> = {
    create: "dp-create",
    search: "dp-search-toggle",
    refresh: "dp-refresh",
    print: "dp-print",
    import: "dp-import",
    export: "dp-export",
    columns: "dp-columns",
    density: "dp-density",
    fullscreen: "dp-fullscreen",
    copy: "dp-copy",
  };
  const toolIds = (): string[][] =>
    toolbarSlots().map((s) => {
      if (s.kind === "custom") {
        const label = typeof s.label === "string" ? s.label : s.key;
        return [`dp-tb-extra-${s.key}`, label];
      }
      const labels: Record<ToolbarBuiltin, string> = {
        create: m.create,
        search: m.search,
        refresh: m.refresh,
        print: m.print,
        import: m.import,
        export: m.export,
        columns: m.columns,
        density: m.density,
        fullscreen: panelFs.value ? m.exitFullscreen : m.enterFullscreen,
        copy: m.copy,
      };
      return [TB_IDS[s.name], labels[s.name]];
    });

  const tagToolbar = (): boolean => {
    const root = g.document?.querySelector?.(`[data-dp-tools="${key}"]`);
    if (!root) return false;
    const btns = root.querySelectorAll("button");
    const ids = toolIds();
    if (btns.length < ids.length) return false;
    ids.forEach(([id, label], i) => {
      const b = btns[i];
      b.setAttribute("data-testid", id);
      b.setAttribute("aria-label", label);
      // 不要 HTML title：与 ui-view Tooltip 叠成双提示
      b.removeAttribute("title");
    });
    return true;
  };
  onMount(() => {
    if (onServer()) return;
    for (const ms of [0, 30, 120, 400, 1000]) setTimeout(tagToolbar, ms);
  });
  const posCls = (id: string): string => {
    const ids = toolIds().map((x) => x[0]);
    const i = ids.indexOf(id);
    const n = ids.length;
    // 标记类紧挨（SSR 测断言 `dp-tb dp-tb-first …`）；视觉走 TB_*_STYLE
    return `px-2.5 dp-tb${i === 0 ? " dp-tb-first" : " dp-tb-nf"}${
      i === n - 1 ? " dp-tb-last" : " dp-tb-nl"
    } ${TB_STYLE} ${i === 0 ? TB_FIRST_STYLE : TB_NF_STYLE} ${
      i === n - 1 ? TB_LAST_STYLE : TB_NL_STYLE
    }`;
  };
  const toolBtn = (
    id: string,
    messageLabel: string,
    onClick: () => void,
    icon: unknown,
    disable = false,
    title?: string,
    ctrlLabel?: string,
    expanded?: boolean | (() => boolean),
  ) => (
    <Tooltip
      content={actionTipText(id, title, ctrlLabel, messageLabel)}
      placement="auto"
    >
      <Button
        type="button"
        size="sm"
        class={posCls(id)}
        disabled={disable}
        data-testid={id}
        aria-label={actionTipText(id, title, ctrlLabel, messageLabel)}
        aria-expanded={expanded}
        onClick={onClick}
      >
        {icon}
      </Button>
    </Tooltip>
  );

  const importMenu = (
    <div
      class="flex min-w-32 flex-col gap-0.5 p-1"
      data-testid="dp-import-menu"
    >
      {(["xlsx", "csv", "json", "xml"] as const).map((f) => (
        <button
          type="button"
          class="rounded px-2 py-1.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
          data-testid={`dp-import-${f}`}
          onClick={() => pickImport(f)}
        >
          {{
            xlsx: m.formatXlsx,
            csv: m.formatCsv,
            json: m.formatJson,
            xml: m.formatXml,
          }[f]}
        </button>
      ))}
    </div>
  );

  const exportMenu = (
    <div
      class="flex min-w-32 flex-col gap-0.5 p-1"
      data-testid="dp-export-menu"
    >
      {(["xlsx", "csv", "json", "xml", "html"] as const).map((f) => (
        <button
          type="button"
          class="rounded px-2 py-1.5 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
          data-testid={`dp-export-${f}`}
          onClick={() => void exportAs(f)}
        >
          {{
            xlsx: m.formatXlsx,
            csv: m.formatCsv,
            json: m.formatJson,
            xml: m.formatXml,
            html: m.formatHtml,
          }[f]}
        </button>
      ))}
    </div>
  );

  function toggleHiddenProp(prop: string): void {
    const next = { ...hidden.value };
    if (next[prop]) delete next[prop];
    else next[prop] = true;
    saveHidden(next);
  }

  const columnMenu = () => (
    <div
      class="flex max-h-72 min-w-40 flex-col gap-1 overflow-auto p-2"
      data-testid="dp-column-menu"
      onClick={(e: Event) => e.stopPropagation()}
      onMouseDown={(e: Event) => e.stopPropagation()}
    >
      {panelColumns.map((c) => {
        const prop = c.prop!;
        const label = isSelectionColumn(c)
          ? (c.label || m.colSelect)
          : isIndexColumn(c)
          ? (c.label || m.colIndex || "#")
          : isActionsColumn(c)
          ? (c.label || m.actions)
          : (c.label || prop);
        return (
          <label class="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              {...bool("checked", !hidden.value[prop])}
              data-testid={`dp-col-${prop}`}
              onChange={() => toggleHiddenProp(prop)}
            />
            {label}
          </label>
        );
      })}
      <button
        type="button"
        class="mt-1 border-t border-slate-200 px-1 pt-2 text-left text-xs font-medium text-slate-700 hover:text-slate-900 dark:border-slate-700 dark:text-slate-200 dark:hover:text-white"
        data-testid="dp-col-reset"
        onClick={() => saveHidden(defaultHidden())}
      >
        {m.resetColumns}
      </button>
    </div>
  );

  const renderTbBuiltin = (
    name: ToolbarBuiltin,
    disable: boolean,
    action?: () => void,
    title?: string,
    label?: string,
  ) => {
    switch (name) {
      case "create":
        return toolBtn(
          "dp-create",
          m.create,
          action ?? doCreate,
          <IconPlus size="sm" />,
          disable,
          title,
          label,
        );
      case "search":
        return toolBtn(
          "dp-search-toggle",
          m.search,
          action ?? openSearch,
          <IconSearch size="sm" />,
          disable,
          title,
          label,
          searchMode === "expand" ? () => searchOpen.value : undefined,
        );
      case "refresh":
        return (
          <Tooltip
            content={actionTipText("refresh", title, label, m.refresh)}
            placement="auto"
          >
            <Button
              type="button"
              size="sm"
              class={posCls("dp-refresh")}
              disabled={loading.value || disable}
              data-testid="dp-refresh"
              aria-label={actionTipText("refresh", title, label, m.refresh)}
              aria-busy={loading.value ? true : undefined}
              onClick={action ?? (() => void refreshFromToolbar())}
            >
              <span
                class={loading.value
                  ? "inline-flex animate-spin"
                  : "inline-flex"}
              >
                <IconRefresh size="sm" />
              </span>
            </Button>
          </Tooltip>
        );
      case "print":
        return toolBtn(
          "dp-print",
          m.print,
          action ?? printTable,
          <IconPrinter size="sm" />,
          disable,
          title,
          label,
        );
      case "import":
        if (action) {
          return toolBtn(
            "dp-import",
            m.import,
            action,
            <IconDownload size="sm" />,
            disable,
            title,
            label,
          );
        }
        return tipWrap(
          actionTipText("import", title, label, m.import),
          <Dropdown
            overlay={importMenu}
            placement="auto"
            trigger="click"
          >
            <Button
              type="button"
              size="sm"
              class={posCls("dp-import")}
              disabled={disable}
              data-testid="dp-import"
              aria-label={actionTipText("import", title, label, m.import)}
            >
              <IconDownload size="sm" />
            </Button>
          </Dropdown>,
        );
      case "export":
        return tipWrap(
          actionTipText("export", title, label, m.export),
          <Dropdown
            overlay={exportMenu}
            placement="auto"
            trigger="click"
          >
            <Button
              type="button"
              size="sm"
              class={posCls("dp-export")}
              disabled={disable}
              data-testid="dp-export"
              aria-label={actionTipText("export", title, label, m.export)}
            >
              <IconUpload size="sm" />
            </Button>
          </Dropdown>,
        );
      case "columns":
        return tipWrap(
          actionTipText("columns", title, label, m.columns),
          <Dropdown
            overlay={columnMenu}
            // bottomRight 在触发器靠近视口下沿时会整块落到视口外，
            // 内部 overflow-auto 也无法让 Playwright/真实点击落到 checkbox。
            // auto 在下方空间不足时翻到上方，保持面板落在视口内。
            placement="auto"
            trigger="click"
            closeOnOverlayClick={false}
          >
            <Button
              type="button"
              size="sm"
              class={posCls("dp-columns")}
              disabled={disable}
              data-testid="dp-columns"
              aria-label={actionTipText("columns", title, label, m.columns)}
            >
              <IconColumns size="sm" />
            </Button>
          </Dropdown>,
        );
      case "density":
        return tipWrap(
          actionTipText("density", title, label, m.density),
          (
            <Dropdown
              open={densityOpen}
              onOpenChange={(o) => {
                densityOpen.value = o;
              }}
              overlay={densityMenu}
              placement="auto"
              trigger="click"
              closeOnOverlayClick
            >
              <Button
                type="button"
                size="sm"
                class={posCls("dp-density")}
                disabled={disable}
                data-testid="dp-density"
                aria-label={actionTipText("density", title, label, m.density)}
              >
                <IconList size="sm" />
              </Button>
            </Dropdown>
          ),
        );
      case "fullscreen":
        return (
          <Tooltip
            content={actionTipText(
              "fullscreen",
              title,
              label,
              panelFs.value ? m.exitFullscreen : m.enterFullscreen,
            )}
            placement="auto"
          >
            <Button
              type="button"
              size="sm"
              class={posCls("dp-fullscreen")}
              disabled={disable}
              data-testid="dp-fullscreen"
              aria-label={actionTipText(
                "fullscreen",
                title,
                label,
                panelFs.value ? m.exitFullscreen : m.enterFullscreen,
              )}
              onClick={toggleFullscreen}
            >
              {panelFs.value
                ? <IconExitFullscreen size="sm" />
                : <IconMaximize2 size="sm" />}
            </Button>
          </Tooltip>
        );
      case "copy":
        return toolBtn(
          "dp-copy",
          m.copy,
          action ?? (() => void copySelected()),
          <IconCopy size="sm" />,
          disable,
          title,
          label,
        );
    }
  };

  const toolbar = (leading?: unknown) => {
    // toolbar=false 且没有左侧标签：整行不出现。有按钮或标签时才画出工具栏。
    // 按钮可能事后才 show，空时留一个不占位的壳，避免从 null 长出来插到分页后面。
    if (toolbarHidden && !leading) return null;
    const slots = toolbarHidden ? [] : toolbarSlots();
    const visible = Boolean(leading) || slots.length > 0;
    return (
      <div
        class={visible
          ? `${TOOLBAR_BAR_CLS}${
            leading ? " flex-nowrap! justify-start! items-end! pb-0!" : ""
          }`
          : "hidden"}
        {...bool("hidden", !visible)}
        data-testid="data-panel-toolbar"
      >
        {visible ? leading : null}
        {slots.length > 0 && (
          <div
            class={`ml-auto min-w-0 max-w-full self-center overflow-x-auto${
              leading ? " pb-2" : ""
            }`}
            data-dp-tools={key}
          >
            <ButtonGroup attached class="dp-tool-group">
              {slots.map((s) => {
                if (s.kind === "custom") {
                  const tip = actionTipText(
                    s.key,
                    s.title,
                    typeof s.label === "string" ? s.label : undefined,
                  );
                  const variant = s.tone; // full ColorVariant / ActionTone
                  const btn = (
                    <Button
                      type="button"
                      size="sm"
                      variant={variant}
                      class={posCls(`dp-tb-extra-${s.key}`)}
                      disabled={s.disable}
                      data-testid={`dp-tb-extra-${s.key}`}
                      onClick={() => s.action()}
                    >
                      {s.icon != null ? s.icon : s.label}
                    </Button>
                  );
                  return tipWrap(tip, btn);
                }
                return renderTbBuiltin(
                  s.name,
                  s.disable,
                  s.action,
                  s.title,
                  s.label,
                );
              })}
            </ButtonGroup>
          </div>
        )}
      </div>
    );
  };

  // ---- 搜索表单（Modal）：提交即搜索，重置即清空
  function currentSearchValues(): Record<string, unknown> {
    const values: Record<string, unknown> = {};
    for (const sdef of searchDefs) {
      values[fieldProp(sdef)] = sfields[fieldProp(sdef)].value;
    }
    return values;
  }
  function searchFieldCtx(): SearchFieldConditionCtx {
    return { values: currentSearchValues() };
  }
  function closeSearch(): void {
    searchOpen.value = false;
  }
  function searchActionCtx(): SearchActionContext {
    return {
      values: currentSearchValues(),
      submit: applySearch,
      reset: resetSearch,
      close: closeSearch,
    };
  }
  function visibleSearchDefs(): SearchField[] {
    const ctx = searchFieldCtx();
    return searchDefs.filter((s) => isSearchFieldVisible(s, ctx));
  }
  async function openSearch(): Promise<void> {
    if (searchMode === "expand" && searchOpen.value) {
      searchOpen.value = false;
      return;
    }
    for (const sdef of searchDefs) {
      const v = query.value.filters[fieldProp(sdef)] ?? "";
      sfields[fieldProp(sdef)].value = v;
      smfields[fieldProp(sdef)].value = v.split(",").filter(Boolean);
    }
    searchErrors.value = {};
    if (searchLazy.length) await ensureFields(searchLazy);
    searchOpen.value = true;
  }
  function applySearch(): void {
    const visible = visibleSearchDefs();
    const values: Record<string, unknown> = {};
    const filters: Record<string, string> = {};
    const ctx = searchFieldCtx();
    for (const sdef of searchDefs) {
      if (!isSearchFieldVisible(sdef, ctx)) continue;
      const v = sfields[fieldProp(sdef)].value.trim();
      values[fieldProp(sdef)] = v;
      if (v) filters[fieldProp(sdef)] = v;
    }
    const errs = validateSearchFields(visible, values, m);
    if (Object.keys(errs).length) {
      searchErrors.value = errs;
      return;
    }
    searchErrors.value = {};
    if (searchMode === "modal") searchOpen.value = false;
    setQuery({
      filters: filtersAfterSearchApply(
        query.value.filters,
        filters,
        searchDefs.map((s) => fieldProp(s)),
        props.fixed,
      ),
      page: 1,
    });
  }
  function resetSearch(): void {
    for (const sdef of searchDefs) {
      sfields[fieldProp(sdef)].value = "";
      smfields[fieldProp(sdef)].value = [];
    }
    searchErrors.value = {};
    // 只清搜索表单字段，保留 tab 等非搜索条件
    setQuery({
      filters: filtersAfterSearchReset(
        query.value.filters,
        searchDefs.map((s) => fieldProp(s)),
        props.fixed,
      ),
      page: 1,
    });
  }
  const searchGridWidth = createSignal<number | undefined>(undefined);
  const formGridWidth = createSignal<number | undefined>(undefined);
  const setSearchGridRef = bindContainerWidth(searchGridWidth);
  const setFormGridRef = bindContainerWidth(formGridWidth);

  const searchBody = () => {
    const loaded = useLoadedFields();
    const MultiSelect = loaded.MultiSelect;
    const InputNumber = loaded.InputNumber;
    const DatePicker = loaded.DatePicker;
    const DateTimePicker = loaded.DateTimePicker;
    const bodyRender = props.search?.render;
    if (bodyRender) {
      const ctx: SearchRenderCtx = {
        values: currentSearchValues(),
        errors: searchErrors.value,
        close: closeSearch,
        submit: applySearch,
        reset: resetSearch,
      };
      return (
        <div data-testid="dp-search" data-dp-search-custom="1">
          {bodyRender(ctx)}
        </div>
      );
    }
    const searchGrid = useFieldGrid(searchDefs);
    return (
      <form
        ref={setSearchGridRef}
        class={searchGrid ? "grid grid-cols-12 gap-3" : "grid gap-3"}
        data-testid="dp-search"
        method="dialog"
        action="#"
        onSubmit={(e: Event) => {
          e.preventDefault();
          applySearch();
        }}
      >
        {searchDefs.map((sdef) => {
          const prop = fieldProp(sdef);
          const sig = sfields[prop];
          const err = searchErrors.value[prop];
          const cond = untrack(() => searchFieldCtx());
          const values = untrack(() => currentSearchValues());
          const disabled = evalFlag(sdef.disabled, false, cond);
          const opts = resolveOptions(sdef.options, cond);
          const type = sdef.type ?? "text";
          let control: unknown;
          if (typeof sdef.render === "function") {
            const fieldCtx: SearchFieldRenderCtx = {
              field: sdef,
              prop,
              value: sig,
              multiValue: smfields[prop],
              values,
              disabled,
              error: err,
            };
            control = (
              <div class="w-full" data-testid={`dp-f-${prop}`}>
                {sdef.render(fieldCtx)}
              </div>
            );
          } else if (type === "select") {
            control = (
              <div class="w-full" data-testid={`dp-f-${prop}`}>
                <Select
                  name={prop}
                  size="sm"
                  value={sig}
                  disabled={disabled}
                  placeholder={sdef.placeholder ?? m.all}
                  options={opts.map((o) => ({
                    value: o.value,
                    label: o.label,
                  }))}
                />
              </div>
            );
          } else if (type === "multiselect") {
            control = MultiSelect
              ? (
                <div class="w-full" data-testid={`dp-f-${prop}`}>
                  <MultiSelect
                    size="sm"
                    value={smfields[prop]}
                    disabled={disabled}
                    options={opts.map((o) => ({
                      value: o.value,
                      label: o.label,
                    }))}
                    onChange={(e: Event) => {
                      const v =
                        (e.target as unknown as { value: unknown }).value;
                      if (Array.isArray(v)) {
                        sig.value = v.join(",");
                      }
                    }}
                  />
                </div>
              )
              : null;
          } else if (type === "number") {
            control = InputNumber
              ? (
                <div class="w-full" data-testid={`dp-f-${prop}`}>
                  <InputNumber
                    name={prop}
                    size="sm"
                    value={sig}
                    disabled={disabled}
                    placeholder={sdef.placeholder}
                  />
                </div>
              )
              : null;
          } else if (type === "date") {
            control = DatePicker
              ? (
                <div class="w-full" data-testid={`dp-f-${prop}`}>
                  <DatePicker
                    size="sm"
                    value={sig}
                    disabled={disabled}
                    placeholder={sdef.placeholder}
                    panelAttach="viewport"
                  />
                </div>
              )
              : null;
          } else if (type === "datetime") {
            control = DateTimePicker
              ? (
                <div class="w-full" data-testid={`dp-f-${prop}`}>
                  <DateTimePicker
                    size="sm"
                    value={sig}
                    format="YYYY-MM-DD HH:mm"
                    disabled={disabled}
                    placeholder={sdef.placeholder}
                    panelAttach="viewport"
                  />
                </div>
              )
              : null;
          } else {
            control = (
              <div class="w-full" data-testid={`dp-f-${prop}`}>
                <Input
                  name={prop}
                  type="text"
                  value={sig}
                  disabled={disabled}
                  placeholder={sdef.placeholder}
                  onInput={(e: Event) => {
                    let v = (e.target as unknown as { value: string }).value;
                    if (sdef.maxlength != null && v.length > sdef.maxlength) {
                      v = v.slice(0, sdef.maxlength);
                    }
                    sig.value = v;
                  }}
                />
              </div>
            );
          }
          return (
            <div
              style={() => {
                if (!isSearchFieldVisible(sdef, searchFieldCtx())) {
                  return { display: "none" };
                }
                return fieldLayoutStyle(sdef, {
                  grid: searchGrid,
                  containerWidth: searchGridWidth.value,
                }) ?? {};
              }}
              class="min-w-0"
            >
              <FormItem
                label={sdef.label ?? prop}
                required={fieldRequired(sdef)}
                error={err}
              >
                {control}
              </FormItem>
              {sdef.hint && !err && (
                <p
                  class="m-0 -mt-1 text-xs text-slate-500 dark:text-slate-400"
                  data-testid={`dp-hint-${prop}`}
                >
                  {sdef.hint}
                </p>
              )}
            </div>
          );
        })}
      </form>
    );
  };

  const searchFooter = () => {
    if (props.search?.footer === false) return null;
    const ctx = searchActionCtx();
    const slots = resolveFooterActions(
      props.search?.actions,
      ctx,
      [
        { key: "submit", label: m.searchSubmit, fallbackShow: true },
        { key: "reset", label: m.reset, fallbackShow: true },
      ],
      "reset",
    );
    return (
      <>
        {slots.map((s) => {
          const isSubmit = s.key === "submit";
          const isReset = s.key === "reset";
          const testid = isSubmit
            ? "dp-search-submit"
            : isReset
            ? "dp-search-reset"
            : `dp-search-action-${s.key}`;
          const onClick = () => {
            if (s.disable) return;
            if (isSubmit && !s.action) {
              applySearch();
              return;
            }
            if (isReset && !s.action) {
              resetSearch();
              return;
            }
            s.action?.(ctx);
          };
          return (
            <Btn
              type="button"
              size={searchMode === "expand" ? "sm" : undefined}
              variant={s.tone ?? (isSubmit ? "primary" : "default")}
              disabled={s.disable}
              data-testid={testid}
              onClick={onClick}
            >
              {s.label}
            </Btn>
          );
        })}
      </>
    );
  };

  const searchExpandBar = () => {
    if (searchMode !== "expand" || searchDefs.length === 0) return null;
    if (!searchOpen.value) return null;
    if (searchLazy.length && !fieldsReady(searchLazy)) return null;
    return (
      <div
        class="border-b border-slate-200 px-4 py-3 dark:border-slate-700"
        data-testid="dp-search-slot"
      >
        {searchBody}
        {props.search?.footer === false
          ? null
          : (
            <div class="mt-3 flex flex-wrap items-center gap-2">
              {searchFooter}
            </div>
          )}
      </div>
    );
  };

  // ---- 批量条（Record 配置；内置 remove／clear，自定义键可 confirm）
  const batchBar = () => {
    if (batchBarHidden) return null;
    const ids = selected.value.filter((id) => {
      const row = rows.value.find((r) => idOf(r) === id);
      return row ? !isSelectDisabled(row) : false;
    });
    if (!ids.length) return null;
    const ctx = panelActionCtx();
    const declared = new Set(Object.keys(bbCfg));
    type BatchSlot = {
      key: string;
      kind: "remove" | "clear" | "custom";
      show: boolean;
      disable: boolean;
      label: string;
      title?: string;
      tone?: ActionTone;
      icon?: unknown;
      confirm?: string;
      action?: (c: PanelActionContext) => void;
    };
    const slots: BatchSlot[] = [];
    const pushBuiltin = (key: BatchBuiltin, fallback: boolean): void => {
      const res = resolveBatchActionCtrl(bbCfg[key], fallback, ctx);
      if (!res.show) return;
      const defaultLabel = key === "remove" ? m.batchDelete : m.clearSelection;
      slots.push({
        key,
        kind: key,
        show: true,
        disable: res.disable,
        label: actionDisplayText(key, res.label, res.title) === key
          ? (res.label || res.title || defaultLabel)
          : actionDisplayText(key, res.label, res.title),
        title: res.title,
        tone: res.tone ??
          (key === "remove" ? "danger" : key === "clear" ? "ghost" : undefined),
        icon: res.icon,
        confirm: res.confirm,
        action: res.action,
      });
    };
    const pushCustom = (key: string): void => {
      const raw = bbCfg[key];
      if (typeof raw !== "object" || raw === null) return;
      const res = resolveBatchActionCtrl(raw, true, ctx);
      if (!res.show) return;
      slots.push({
        key,
        kind: "custom",
        show: true,
        disable: res.disable,
        label: actionDisplayText(key, res.label, res.title),
        title: res.title,
        tone: res.tone,
        icon: res.icon,
        confirm: res.confirm,
        action: res.action,
      });
    };
    for (const key of Object.keys(bbCfg)) {
      if (key === "clear") continue;
      if (isBatchBuiltin(key)) {
        pushBuiltin(key, key === "remove" ? caps.remove : true);
      } else pushCustom(key);
    }
    for (const name of BATCH_BUILTINS) {
      if (name === "clear") continue;
      if (declared.has(name)) continue;
      pushBuiltin(name, name === "remove" ? caps.remove : true);
    }
    pushBuiltin("clear", true);

    return (
      <div
        class="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-sky-50 px-4 py-2 text-sm dark:border-slate-700 dark:bg-slate-800/80"
        data-testid="dp-batch-bar"
      >
        <span data-testid="dp-selected-count">
          {tr(m.selected, { n: ids.length })}
        </span>
        {slots.map((s) => {
          if (s.kind === "remove" && !s.action) {
            return (
              <Popconfirm
                open={() => popBatch.value}
                placement="auto"
                danger
                title={s.confirm ?? tr(m.deleteMany, { n: ids.length })}
                okText={m.delete}
                cancelText={m.cancel}
                overlayClass={POP_OVERLAY_CLS}
                onOpenChange={(o: boolean) => {
                  if (!o) popBatch.value = false;
                }}
                onConfirm={() => void doRemove(ids, "batch")}
              >
                <Btn
                  type="button"
                  size="sm"
                  variant={s.tone ?? "danger"}
                  data-testid="dp-batch-delete"
                  disabled={s.disable}
                  onClick={() => {
                    if (!s.disable) popBatch.value = true;
                  }}
                >
                  {s.label}
                </Btn>
              </Popconfirm>
            );
          }
          if (s.kind === "clear" && !s.action) {
            return (
              <Btn
                type="button"
                size="sm"
                variant={s.tone ?? "ghost"}
                data-testid="dp-batch-clear"
                disabled={s.disable}
                onClick={() => {
                  popBatch.value = false;
                  setSelected([]);
                }}
              >
                {s.label}
              </Btn>
            );
          }
          const tok = `batch:${s.key}`;
          const run = () => {
            if (s.disable) return;
            if (s.kind === "remove") void doRemove(ids, "batch");
            else s.action?.(ctx);
          };
          const btn = (
            <Btn
              type="button"
              size="sm"
              variant={s.tone ?? (s.kind === "remove" ? "danger" : "default")}
              disabled={s.disable}
              data-testid={s.kind === "remove"
                ? "dp-batch-delete"
                : s.kind === "clear"
                ? "dp-batch-clear"
                : `dp-batch-action-${s.key}`}
              onClick={() => {
                if (s.disable) return;
                if (s.confirm) popAct.value = tok;
                else run();
              }}
            >
              {s.icon ?? s.label}
            </Btn>
          );
          if (!s.confirm) return btn;
          return (
            <Popconfirm
              open={() => popAct.value === tok}
              placement="auto"
              danger={s.kind === "remove" || s.tone === "danger"}
              title={s.confirm}
              okText={m.confirm}
              cancelText={m.cancel}
              overlayClass={POP_OVERLAY_CLS}
              onOpenChange={(o: boolean) => {
                if (!o && popAct.value === tok) popAct.value = null;
              }}
              onConfirm={run}
            >
              {btn}
            </Popconfirm>
          );
        })}
      </div>
    );
  };

  // ---- 单元格
  /**
   * 行内开关：setup 只跑一次，`checked` 用 getter 跟 `rows` 走。
   * 若在 table 重绘里 `createSignal(isOn)`，一点击就会用旧值重建，开关弹回。
   */
  function InlineSwitch(p: { c: Column; row: Row }): JSXRenderable {
    const [on, off] = p.c.options!;
    const locked = isInlineDisabled(p.c, p.row);
    const isOn = (): boolean => {
      const live = rows.value.find((x) => idOf(x) === idOf(p.row)) ?? p.row;
      return String(live[colProp(p.c)]) === on.value;
    };
    return (
      <span
        class="dp-sw-wrap"
        data-testid={`dp-switch-${idOf(p.row)}`}
        title={() => isOn() ? on.label : off.label}
      >
        <Switch
          checked={isOn}
          disabled={locked}
          onChange={(e: Event) => {
            if (locked) return;
            const next = (e.target as unknown as { checked: boolean })
              .checked;
            setTimeout(
              () =>
                void setField(
                  p.row,
                  colProp(p.c),
                  next ? on.value : off.value,
                ),
              SWITCH_ANIM_MS,
            );
          }}
        />
      </span>
    );
  }

  /** 独立组件：setup untrack，内部再用 getter 订阅 editing，避免 table() 整表重绘时重建草稿。 */
  function BodyCell(p: { c: Column; row: Row }): JSXRenderable {
    return () => cellView(p.c, p.row);
  }

  function cellView(c: Column, row: Row): unknown {
    const custom = props.renderCell?.[colProp(c)];
    if (custom) return custom(row);
    const raw = row[colProp(c)];
    // Inline edit: column.actions.edit ?? 数据源是否有 update；inline:switch 列本身可切换（不依赖 edit 能力）
    const canEdit = rowResolved("edit", row, caps.update).show ||
      c.inline === "switch";
    const isSwitch = c.inline === "switch" && !!c.options &&
      c.options.length === 2;
    if (isSwitch && canEdit) {
      return <InlineSwitch c={c} row={row} />;
    }
    if (
      c.inline && c.inline !== "switch" && canEdit && !isInlineDisabled(c, row)
    ) {
      const ed = editing.value;
      if (ed && ed.id === idOf(row) && ed.prop === c.prop) {
        return <InlineEditor c={c} row={row} raw={raw} />;
      }
      return (
        <span
          class={CELL_EDIT_CLS}
          title={m.doubleClickToEdit}
          data-testid={`dp-edit-${c.prop}-${idOf(row)}`}
          onDblClick={() => {
            const kind = String(c.inline ?? "");
            const next = { id: idOf(row), prop: colProp(c) };
            if (PANEL_LAZY_KINDS.has(kind)) {
              void ensureFields([kind]).then(() => {
                editing.value = next;
              });
              return;
            }
            editing.value = next;
          }}
        >
          {plainCell(c, row, raw)}
        </span>
      );
    }
    return plainCell(c, row, raw);
  }

  /**
   * 单元格编辑器：全部使用 ui-view 自带表单组件（Input / InputNumber / Select / MultiSelect /
   * DatePicker / DateTimePicker / Textarea）。
   * 失焦 / 点击外部 / Enter 保存，Esc 取消；浮层（下拉、日历）打开期间不会误触发保存，
   * 浮层关闭后焦点离开编辑器才保存。保存失败由 setField 提示并回滚到原值。
   */
  function InlineEditor(
    p: { c: Column; row: Row; raw: unknown },
  ): JSXRenderable {
    const c = p.c;
    const row = p.row;
    const raw = p.raw;
    const kind = c.inline as string;
    const testid = `dp-inline-${c.prop}`;
    const asStr = (v: unknown): string => {
      if (v === null || v === undefined) return "";
      if (kind === "date") {
        const str = String(v);
        return /^\d{4}-\d{2}-\d{2}/.test(str)
          ? str.slice(0, 10)
          : formatDateTime(v).slice(0, 10);
      }
      if (kind === "datetime") return formatDateTime(v).slice(0, 16);
      if (kind === "multiselect") {
        return (Array.isArray(v) ? v.map(String) : String(v).split(","))
          .filter(Boolean).sort().join(",");
      }
      return String(v);
    };
    const original = asStr(raw);
    /** 草稿：单值用 sv，多选用 mv（均由 ui-view 组件回写） */
    const sv = createSignal(original);
    const mv = createSignal<string[]>(original ? original.split(",") : []);
    const mine = editing.value;
    let done = false;
    let wrap: HTMLElement | null = null;
    let offPointer: (() => void) | null = null;
    onCleanup(() => {
      done = true;
      offPointer?.();
      offPointer = null;
    });
    const popupOpen = (): boolean =>
      !!wrap?.querySelector('[aria-expanded="true"]');
    const finish = (save: boolean): void => {
      if (done) return;
      done = true;
      offPointer?.();
      offPointer = null;
      if (editing.value === mine) editing.value = null;
      if (!save) return;
      const draft = kind === "multiselect"
        ? [...mv.value].sort().join(",")
        : String(sv.value ?? "");
      if (draft === original) return;
      let value: unknown = draft;
      if (kind === "number") {
        const n = Number(draft);
        if (draft.trim() === "" || !Number.isFinite(n)) {
          message.error(m.invalid);
          return;
        }
        value = n;
      } else if (kind === "multiselect") {
        value = draft ? draft.split(",") : [];
      } else if (kind === "datetime") {
        const d = new Date(draft.replace(" ", "T"));
        if (draft && Number.isNaN(d.getTime())) {
          message.error(m.invalid);
          return;
        }
        value = draft ? d.toISOString() : "";
      }
      void setField(row, colProp(c), value);
    };
    /**
     * ref：记录根节点、聚焦，并用原生监听处理失焦 / 点外部 / 键盘
     * （框架的 onBlur 绑定在这里不会触发，会导致编辑框「卡住」不退出）
     */
    const setup = (el: HTMLElement | null): void => {
      wrap = el;
      if (!el) return;
      el.addEventListener("keydown", (e) => {
        const ke = e as KeyboardEvent;
        if (ke.key === "Escape") {
          if (popupOpen()) return; // 先交给浮层自己关闭
          ke.preventDefault();
          finish(false);
        } else if (ke.key === "Enter") {
          if (popupOpen()) return;
          if (kind === "textarea" && ke.shiftKey) return;
          ke.preventDefault();
          finish(true);
        }
      });
      const isPickerOverlay = (node: Node | null): boolean => {
        const from = node instanceof Element ? node : node?.parentElement;
        return !!(from && from.closest("[data-ui-picker-overlay]"));
      };
      const isEditorUi = (node: Node | null): boolean =>
        !!node && (el.contains(node) || isPickerOverlay(node));
      // 点浮层（完成／选项／日历）会先失焦触发器；焦点常落到浮层，关闭后落到 body，
      // 编辑器收不到第二次 focusout，必须在浮层收起后把焦点收回，才能再靠失焦保存。
      let ignoreBlurFromOverlay = false;
      let leaveCheck = 0;
      const scheduleLeaveCheck = (lost?: HTMLElement | null) => {
        const id = ++leaveCheck;
        setTimeout(() => {
          if (done || id !== leaveCheck) return;
          if (isEditorUi(document.activeElement) || popupOpen()) {
            // 浮层已关且焦点已在编辑器内：清标志，让之后的 blur()/点外部走正常保存。
            if (
              ignoreBlurFromOverlay &&
              document.activeElement &&
              el.contains(document.activeElement) &&
              !popupOpen()
            ) {
              ignoreBlurFromOverlay = false;
              return;
            }
            if (ignoreBlurFromOverlay) scheduleLeaveCheck(lost);
            return;
          }
          if (ignoreBlurFromOverlay) {
            ignoreBlurFromOverlay = false;
            const active = document.activeElement;
            if (
              !active ||
              active === document.body ||
              active === document.documentElement
            ) {
              focusMain();
              return;
            }
            finish(true);
            return;
          }
          // 失焦元素已被收起 / 移除（如下拉选项选中后浮层关闭）：不是用户离开，焦点收回编辑器
          if (
            lost && (!lost.isConnected || lost.getClientRects().length === 0)
          ) {
            focusMain();
            return;
          }
          finish(true);
        }, 60);
      };
      el.addEventListener("focusout", (e) => {
        const next = (e as FocusEvent).relatedTarget as Node | null;
        if (next && el.contains(next)) return;
        if (isPickerOverlay(next)) {
          ignoreBlurFromOverlay = true;
          scheduleLeaveCheck();
          return;
        }
        if (next) return finish(true); // Tab 到编辑器外
        // 焦点丢失（点击不可聚焦处 / 浮层选项收起 / 调用 blur()）：稍后判定
        scheduleLeaveCheck(e.target as HTMLElement);
      });
      const onDown = (e: Event) => {
        if (!el.isConnected) return offPointer?.();
        const node = e.target as Node | null;
        if (node && el.contains(node)) return;
        // 视口定位时浮层挂在 body，点选项/日历不能当成离开编辑器
        if (isPickerOverlay(node)) {
          ignoreBlurFromOverlay = true;
          scheduleLeaveCheck();
          return;
        }
        finish(true);
      };
      // A closing popup may leave focus on body until its delayed focusout
      // recovery. Escape must still cancel that live editor in this interval.
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape" && !popupOpen()) {
          e.preventDefault();
          finish(false);
        }
      };
      setTimeout(() => {
        if (done) return;
        document.addEventListener("pointerdown", onDown, true);
        document.addEventListener("keydown", onKey, true);
        offPointer = () => {
          document.removeEventListener("pointerdown", onDown, true);
          document.removeEventListener("keydown", onKey, true);
        };
      }, 0);
      setTimeout(() => focusMain(true), 0);
    };
    /** 把焦点放回编辑器主控件（选择类可顺便展开浮层） */
    const focusMain = (open = false): void => {
      if (done || !wrap) return;
      try {
        const input = wrap.querySelector(
          "input:not([type=hidden]), textarea",
        ) as HTMLInputElement | null;
        const trigger = wrap.querySelector(
          "button[aria-haspopup]",
        ) as HTMLElement | null;
        if (trigger) {
          trigger.focus();
          if (open) trigger.click(); // 选择类编辑器：直接展开浮层
        } else if (input) {
          input.focus();
          if (open) input.select?.();
        }
      } catch { /* 部分 input 类型不支持 select() */ }
    };
    const loaded = useLoadedFields();
    const Textarea = loaded.Textarea;
    const MultiSelect = loaded.MultiSelect;
    const InputNumber = loaded.InputNumber;
    const DatePicker = loaded.DatePicker;
    const DateTimePicker = loaded.DateTimePicker;
    let control: unknown;
    if (kind === "textarea") {
      control = Textarea ? <Textarea rows={3} value={sv} /> : null;
    } else if (kind === "select") {
      control = (
        <Select
          size="sm"
          value={sv}
          options={(c.options ?? []).map((o) => ({
            value: o.value,
            label: o.label,
          }))}
          panelAttach="viewport"
        />
      );
    } else if (kind === "multiselect") {
      control = MultiSelect
        ? (
          <MultiSelect
            size="sm"
            value={mv}
            options={(c.options ?? []).map((o) => ({
              value: o.value,
              label: o.label,
            }))}
            panelAttach="viewport"
            onChange={(e: Event) => {
              const v = (e.target as unknown as { value: unknown }).value;
              if (Array.isArray(v)) mv.value = v.map(String);
            }}
          />
        )
        : null;
    } else if (kind === "number") {
      control = InputNumber ? <InputNumber size="sm" value={sv} /> : null;
    } else if (kind === "date") {
      control = DatePicker
        ? (
          <DatePicker
            size="sm"
            value={sv}
            panelAttach="viewport"
            onChange={(e: Event) => {
              sv.value = String(
                (e.target as unknown as { value: string }).value,
              );
            }}
          />
        )
        : null;
    } else if (kind === "datetime") {
      control = DateTimePicker
        ? (
          <DateTimePicker
            size="sm"
            value={sv}
            format="YYYY-MM-DD HH:mm"
            panelAttach="viewport"
            onChange={(e: Event) => {
              sv.value = String(
                (e.target as unknown as { value: string }).value,
              );
            }}
          />
        )
        : null;
    } else {
      control = <Input size="sm" value={sv} />;
    }
    return (
      <div
        class={ED_WRAP_CLS}
        tabIndex={-1}
        ref={setup}
        data-testid={testid}
        data-editor={kind}
        style={() =>
          inlineEditorInputWidthStyle(
            kind === "multiselect"
              ? mv.value.join(",")
              : String(sv.value ?? ""),
            kind,
          )}
      >
        {control}
      </div>
    );
  }

  /**
   * 可信 HTML 字符串 → 节点（@dreamer/view 禁 JSX innerHTML prop，经 ref 写入）。
   * 仅用于列 value／formatter 明确返回的可信片段，勿喂不可信用户输入。
   */
  function TrustedHtml(p: { html: string; class?: string }): JSXRenderable {
    return (
      <span
        class={p.class}
        ref={(el: HTMLElement) => {
          if (el && el.innerHTML !== p.html) el.innerHTML = p.html;
        }}
      />
    );
  }

  /** 原始文本 + 可选 color／tag → dp-tag；自定义节点原样返回 */
  function coerceFnResult(
    result: unknown,
    c: Column,
    row: Row,
  ): unknown {
    if (result === null || result === undefined) return "—";
    if (typeof result === "string") {
      if (looksLikeHtml(result)) return <TrustedHtml html={result} />;
      const tone = typeof c.color === "function" ? c.color(row) : undefined;
      if (c.type === "tag" || tone) {
        return (
          <span
            class={`inline-block rounded px-1.5 py-0.5 text-xs ${
              TONE[tone ?? "default"]
            }`}
          >
            {result === "" ? "—" : result}
          </span>
        );
      }
      return result === "" ? "—" : result;
    }
    if (typeof result === "number" || typeof result === "boolean") {
      const text = String(result);
      const tone = typeof c.color === "function" ? c.color(row) : undefined;
      if (c.type === "tag" || tone) {
        return (
          <span
            class={`inline-block rounded px-1.5 py-0.5 text-xs ${
              TONE[tone ?? "default"]
            }`}
          >
            {text}
          </span>
        );
      }
      return text;
    }
    // JSX／VNode／组件／DOM Node —— 任意可渲染节点，原样交给视图层
    return result;
  }

  /** 非编辑态的单元格展示 */
  function plainCell(
    c: Column,
    row: Row,
    raw: unknown,
  ): unknown {
    const fn = resolveColumnFn(c, row);
    if (fn !== undefined) return coerceFnResult(fn, c, row);
    switch (c.type) {
      case "tag": {
        if (Array.isArray(raw)) {
          return raw.length === 0
            ? "—"
            : (
              <span class="inline-flex flex-wrap gap-1">
                {raw.map((v) => {
                  const oo = c.options?.find((x) => x.value === String(v));
                  return (
                    <span
                      class={`inline-block rounded px-1.5 py-0.5 text-xs ${
                        TONE[oo?.tone ?? "default"]
                      }`}
                    >
                      {oo?.label ?? String(v)}
                    </span>
                  );
                })}
              </span>
            );
        }
        const o = c.options?.find((x) => x.value === String(raw));
        return (
          <span
            class={`inline-block rounded px-1.5 py-0.5 text-xs ${
              TONE[o?.tone ?? "default"]
            }`}
          >
            {o?.label ?? String(raw ?? "")}
          </span>
        );
      }
      case "image":
        return raw
          ? (
            <img
              src={String(raw)}
              alt=""
              class="h-8 w-8 rounded object-cover"
            />
          )
          : "—";
      case "link":
        return raw
          ? (
            <a
              href={String(raw)}
              class="text-blue-600 hover:underline dark:text-blue-400"
              target="_blank"
              rel="noreferrer"
            >
              {String(raw)}
            </a>
          )
          : "—";
      case "money":
        return <span class="tabular-nums">{formatMoney(raw) || "—"}</span>;
      default: {
        const v = displayValue(c, row, m);
        return v === "" ? "—" : v;
      }
    }
  }

  // ---- 表格
  const offset = () => (query.value.page - 1) * query.value.pageSize;
  // Action buttons: column.actions ?? data-source inference, plus custom Record keys.
  // 操作列出现与否／位置／表头／按钮由 columns 的 type:"actions"（及列上 actions）决定。
  const ROW_FALLBACK: Record<RowBuiltin, boolean> = {
    view: caps.view,
    edit: caps.update,
    remove: caps.remove,
  };

  type RowSlot =
    | {
      kind: "builtin";
      name: RowBuiltin;
      disable: boolean;
      title?: string;
      label?: string;
      tone?: ActionTone;
      action?: (row: Row) => void;
    }
    | {
      kind: "custom";
      key: string;
      disable: boolean;
      label: unknown;
      icon?: unknown;
      title?: string;
      tone?: ActionTone;
      confirm?: string;
      action: (row: Row) => void;
    };

  /** Row actions: Object.keys write order; undeclared builtins append in ROW_BUILTINS order. */
  const rowSlots = (r: Row): RowSlot[] => {
    const slots: RowSlot[] = [];
    const declared = new Set<string>();
    for (const key of Object.keys(raCfg)) {
      declared.add(key);
      if (isRowBuiltin(key)) {
        // Declared: object omit show→true; undefined value → data-source inference.
        const res = resolveRowActionCtrl(raCfg[key], r, ROW_FALLBACK[key]);
        if (!res.show) continue;
        slots.push({
          kind: "builtin",
          name: key,
          disable: res.disable || isActionsColDisabled(r),
          title: res.title,
          label: res.label,
          tone: res.tone,
          action: res.action,
        });
        continue;
      }
      const raw = raCfg[key];
      if (typeof raw !== "object" || raw === null) continue;
      const res = resolveRowActionCtrl(raw, r, true);
      if (!res.show) continue;
      slots.push({
        kind: "custom",
        key,
        disable: res.disable || isActionsColDisabled(r),
        label: actionDisplayText(key, res.label, res.title),
        icon: res.icon,
        title: res.title,
        tone: res.tone,
        confirm: res.confirm,
        action: res.action!,
      });
    }
    for (const name of ROW_BUILTINS) {
      if (declared.has(name)) continue;
      const res = rowResolved(name, r, ROW_FALLBACK[name]);
      if (!res.show) continue;
      slots.push({
        kind: "builtin",
        name,
        disable: res.disable || isActionsColDisabled(r),
        title: res.title,
        label: res.label,
        tone: res.tone,
        action: res.action,
      });
    }
    return slots;
  };

  const sortIcon = (prop: string) => {
    const q = query.value;
    if (q.sort !== prop) return <span class="ml-1 opacity-30">↕</span>;
    return q.order === "asc"
      ? <IconChevronUp size="xs" class="ml-1 inline" />
      : <IconChevronDown size="xs" class="ml-1 inline" />;
  };

  function toggleSort(prop: string): void {
    const q = query.value;
    if (q.sort !== prop) return setQuery({ sort: prop, order: "asc", page: 1 });
    if (q.order === "asc") {
      return setQuery({ sort: prop, order: "desc", page: 1 });
    }
    // 第三次点击：回到默认排序
    const ds0 = props.defaultSort;
    setQuery({
      sort: ds0?.prop ?? "",
      order: ds0?.order === "desc" ? "desc" : "asc",
      page: 1,
    });
  }

  /**
   * 页脚合计用的行：本地源（含 getRows，即只传 data）对当前过滤结果全集求和；
   * 分页接口／自定义源只对当前已加载的 `rows` 求和，不偷偷拉全量，也不读服务端 totals。
   */
  function rowsForColumnTotals(): Row[] {
    const local = ds as Partial<LocalDataSource>;
    // data+baseRoute 时 ds 是 API（失败回落的空本地源 getRows 是空的），合计须用已种子的 rows。
    if (typeof local.getRows === "function" && !seedDataWithApi) {
      const q = query.value;
      const filters = { ...q.filters, ...(props.fixed ?? {}) };
      return filterRows(local.getRows(), filters, searchDefs);
    }
    return rows.value;
  }
  /** 列 `total: true` 的页脚合计：面板按行数据自算。 */
  function footerTotals(): Record<string, number> {
    return sumColumnTotals(rowsForColumnTotals(), dataInputColumns);
  }

  function SelectAllBox(p: { data: Row[] }): JSXRenderable {
    return () => {
      const sel = selected.value;
      const selectableRows = p.data.filter((r) => !isSelectDisabled(r));
      const allSel = selectableRows.length > 0 &&
        selectableRows.every((r) => sel.includes(idOf(r)));
      const mixed = !allSel &&
        selectableRows.some((r) => sel.includes(idOf(r)));
      return (
        <input
          type="checkbox"
          class={SELECT_CB_CLS}
          {...bool("checked", allSel)}
          {...bool("disabled", selectableRows.length === 0)}
          data-testid="dp-select-all"
          aria-checked={mixed ? "mixed" : allSel ? "true" : "false"}
          ref={(el: HTMLInputElement | null) => {
            if (el) el.indeterminate = mixed;
          }}
          onChange={() => setSelected(allSel ? [] : selectableRows.map(idOf))}
        />
      );
    };
  }

  function RowSelectBox(p: { row: Row }): JSXRenderable {
    return () => {
      const r = p.row;
      const checked = selected.value.includes(idOf(r));
      return (
        <input
          type="checkbox"
          class={SELECT_CB_CLS}
          {...bool("disabled", isSelectDisabled(r))}
          {...bool("checked", checked)}
          data-testid={`dp-select-${idOf(r)}`}
          onChange={() => {
            if (isSelectDisabled(r)) return;
            const cur = selected.value;
            setSelected(
              cur.includes(idOf(r))
                ? cur.filter((x) => x !== idOf(r))
                : [...cur, idOf(r)],
            );
          }}
        />
      );
    };
  }

  const table = () => {
    const displayCols = columnsVisible();
    const cols = displayCols.filter((c) => !isSystemColumn(c));
    const data = rows.value;
    const t = footerTotals();
    const hasTotals = cols.some((c) => c.total) && data.length > 0;
    return (
      <div
        class={() => densityTableCls(density.value)}
        data-density={() => density.value}
      >
        {() =>
          loading.value
            ? (
              <div
                class="absolute inset-0 z-10 flex items-center justify-center bg-white/60 dark:bg-slate-900/60"
                data-testid="dp-loading"
                aria-busy="true"
              >
                <div class="flex flex-col items-center gap-2">
                  <Spinner size="md" messages={{ loading: m.loading }} />
                  <span class="text-sm text-slate-500">{m.loading}</span>
                </div>
              </div>
            )
            : null}
        <table class="w-full border-collapse text-sm" data-testid="dp-table">
          <thead>
            <tr class="bg-slate-100/80 text-left dark:bg-slate-800/80">
              {displayCols.map((c) => {
                if (isSelectionColumn(c)) {
                  return (
                    <th class="w-10 border border-slate-200 px-2 py-2 text-center dark:border-slate-700">
                      <SelectAllBox data={data} />
                    </th>
                  );
                }
                if (isIndexColumn(c)) {
                  return (
                    <th
                      class="w-12 border border-slate-200 px-2 py-2 text-center dark:border-slate-700"
                      data-testid="dp-colhead-index"
                    >
                      {indexColLabel()}
                    </th>
                  );
                }
                if (isActionsColumn(c)) {
                  return (
                    <th
                      class={`${
                        columnTableClass(c)
                      } border border-slate-200 px-3 py-2 text-center font-medium dark:border-slate-700`}
                      style={columnWidthStyle(c)}
                      data-testid="dp-colhead-actions"
                    >
                      {actionsColLabel()}
                    </th>
                  );
                }
                // 数据列：headerAlign 优先，否则跟 align，默认居中；支持 width／minWidth／maxWidth
                const headAlign = resolveColumnHeaderAlign(c);
                return (
                  <th
                    class={`${
                      columnTableClass(c)
                    } whitespace-nowrap border border-slate-200 px-3 py-2 font-medium dark:border-slate-700 ${
                      columnAlignTextClass(headAlign)
                    }`}
                    style={columnWidthStyle(c)}
                  >
                    {c.sortable && columnSortKey(c)
                      ? (
                        <button
                          type="button"
                          class={`inline-flex w-full items-center hover:text-blue-600 ${
                            columnAlignFlexJustify(headAlign)
                          }`}
                          data-testid={`dp-sort-${c.prop}`}
                          onClick={() => toggleSort(columnSortKey(c))}
                        >
                          {c.label}
                          {sortIcon(columnSortKey(c))}
                        </button>
                      )
                      : c.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {data.length === 0
              ? (
                <tr>
                  <td
                    colSpan={displayCols.length}
                    class="border border-slate-200 px-3 py-8 text-center text-slate-400 dark:border-slate-700"
                    data-testid="dp-empty"
                  >
                    {m.empty}
                  </td>
                </tr>
              )
              : data.map((r, i) => (
                <tr
                  class={`${ROW_CLS} ${
                    i % 2
                      ? "bg-slate-50 dark:bg-slate-900/40"
                      : "bg-white dark:bg-slate-900/70"
                  }${rowOpensView ? " cursor-pointer" : ""}`}
                  data-testid={`dp-row-${idOf(r)}`}
                  onClick={(e: Event) => {
                    const target = e.target as HTMLElement | null;
                    if (
                      target?.closest(
                        "input,button,a,label,select,textarea,[role='button']",
                      )
                    ) {
                      return;
                    }
                    if (props.onRowClick) {
                      props.onRowClick(r);
                      return;
                    }
                    if (props.openViewOnRowClick && viewAvailable) doView(r);
                  }}
                >
                  {displayCols.map((c) => {
                    if (isSelectionColumn(c)) {
                      return (
                        <td class="border border-slate-200 px-2 py-1.5 text-center dark:border-slate-700">
                          <RowSelectBox row={r} />
                        </td>
                      );
                    }
                    if (isIndexColumn(c)) {
                      return (
                        <td class="border border-slate-200 px-2 py-1.5 text-center text-slate-500 dark:border-slate-700 dark:text-slate-400">
                          {offset() + i + 1}
                        </td>
                      );
                    }
                    if (isActionsColumn(c)) {
                      return (
                        <td
                          class={`${
                            columnTableClass(c)
                          } whitespace-nowrap border border-slate-200 px-2 py-1.5 text-center dark:border-slate-700`}
                          style={columnWidthStyle(c)}
                        >
                          <span class={ACTS_CLS}>
                            {rowSlots(r).map((s) => {
                              if (s.kind === "custom") {
                                const tip = actionTipText(
                                  s.key,
                                  s.title,
                                  typeof s.label === "string"
                                    ? s.label
                                    : undefined,
                                );
                                const aria = typeof s.label === "string"
                                  ? s.label
                                  : s.key;
                                const ask = s.confirm;
                                const tok = `row:${idOf(r)}:${s.key}`;
                                const btn = (
                                  <Btn
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    class={`${ICON_BTN}${toneActCls(s.tone)}`}
                                    disabled={s.disable || isLocked(r)}
                                    aria-label={aria}
                                    data-testid={`dp-row-extra-${s.key}-${
                                      idOf(r)
                                    }`}
                                    onClick={() =>
                                      ask ? (popAct.value = tok) : s.action(r)}
                                  >
                                    {s.icon != null ? s.icon : s.label}
                                  </Btn>
                                );
                                const node = ask
                                  ? (
                                    <Popconfirm
                                      open={() => popAct.value === tok}
                                      placement="auto"
                                      danger={s.tone === "danger"}
                                      warning={s.tone === "warning"}
                                      title={ask}
                                      okText={typeof s.label === "string"
                                        ? s.label
                                        : m.confirm}
                                      cancelText={m.cancel}
                                      overlayClass={POP_OVERLAY_CLS}
                                      onOpenChange={(o: boolean) => {
                                        if (!o && popAct.value === tok) {
                                          popAct.value = null;
                                        }
                                      }}
                                      onConfirm={() => s.action(r)}
                                    >
                                      {btn}
                                    </Popconfirm>
                                  )
                                  : btn;
                                return tipWrap(
                                  tip,
                                  node,
                                  ask
                                    ? {
                                      disabled: () => popAct.value === tok,
                                    }
                                    : undefined,
                                );
                              }
                              if (s.name === "view") {
                                const run =
                                  () => (s.action ? s.action(r) : doView(r));
                                return tipWrap(
                                  actionTipText(
                                    "view",
                                    s.title,
                                    s.label,
                                    m.view,
                                  ),
                                  <Btn
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    class={`${ICON_BTN}${toneActCls(s.tone)}`}
                                    disabled={s.disable}
                                    aria-label={m.view}
                                    data-testid={`dp-view-${idOf(r)}`}
                                    onClick={run}
                                  >
                                    <IconEye size="xs" />
                                  </Btn>,
                                );
                              }
                              if (s.name === "edit") {
                                const run =
                                  () => (s.action ? s.action(r) : doEdit(r));
                                return tipWrap(
                                  actionTipText(
                                    "edit",
                                    s.title,
                                    s.label,
                                    m.edit,
                                  ),
                                  <Btn
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    class={`${ICON_BTN}${toneActCls(s.tone)}`}
                                    disabled={s.disable}
                                    aria-label={m.edit}
                                    data-testid={`dp-edit-${idOf(r)}`}
                                    onClick={run}
                                  >
                                    <IconEdit size="xs" />
                                  </Btn>,
                                );
                              }
                              // remove: custom action → direct; no action → builtin Popconfirm.
                              const remTone = s.tone ?? "danger";
                              if (s.action) {
                                return tipWrap(
                                  actionTipText(
                                    "remove",
                                    s.title,
                                    s.label,
                                    m.delete,
                                  ),
                                  <Btn
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    class={`${ICON_BTN}${toneActCls(remTone)}`}
                                    {...bool(
                                      "disabled",
                                      isLocked(r) || s.disable,
                                    )}
                                    aria-label={m.delete}
                                    data-testid={`dp-delete-${idOf(r)}`}
                                    onClick={() => s.action!(r)}
                                  >
                                    <IconTrash size="xs" />
                                  </Btn>,
                                );
                              }
                              return tipWrap(
                                actionTipText(
                                  "remove",
                                  s.title,
                                  undefined,
                                  m.delete,
                                ),
                                (
                                  <Popconfirm
                                    open={() => popRow.value === idOf(r)}
                                    placement="auto"
                                    danger
                                    title={tr(m.deleteAsk, {
                                      name: rowName(r),
                                    })}
                                    okText={m.delete}
                                    cancelText={m.cancel}
                                    overlayClass={POP_OVERLAY_CLS}
                                    onOpenChange={(o: boolean) => {
                                      if (!o && popRow.value === idOf(r)) {
                                        popRow.value = null;
                                      }
                                    }}
                                    onConfirm={() => void doRemove([idOf(r)])}
                                  >
                                    <Btn
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      class={`${ICON_BTN}${
                                        toneActCls(remTone)
                                      }`}
                                      {...bool(
                                        "disabled",
                                        isLocked(r) || s.disable,
                                      )}
                                      aria-label={m.delete}
                                      data-testid={`dp-delete-${idOf(r)}`}
                                      onClick={() => (popRow.value = idOf(r))}
                                    >
                                      <IconTrash size="xs" />
                                    </Btn>
                                  </Popconfirm>
                                ),
                                {
                                  // Popconfirm open: hide same-anchor Tooltip
                                  disabled: () => popRow.value === idOf(r),
                                },
                              );
                            })}
                          </span>
                        </td>
                      );
                    }
                    return (
                      <td
                        class={`${
                          columnTableClass(c)
                        } border border-slate-200 px-3 py-1.5 dark:border-slate-700 ${
                          columnAlignTextClass(resolveColumnAlign(c))
                        }`}
                        style={columnWidthStyle(c)}
                      >
                        <BodyCell c={c} row={r} />
                      </td>
                    );
                  })}
                </tr>
              ))}
          </tbody>
          {hasTotals && (
            <tfoot>
              <tr
                class="bg-slate-100/80 font-semibold dark:bg-slate-800/80"
                data-testid="dp-totals"
              >
                {displayCols.map((c, ci) => {
                  if (isSelectionColumn(c)) {
                    return (
                      <td class="border border-slate-200 dark:border-slate-700" />
                    );
                  }
                  if (isIndexColumn(c)) {
                    return (
                      <td class="border border-slate-200 px-2 py-2 text-center dark:border-slate-700">
                        {m.total}
                      </td>
                    );
                  }
                  if (isActionsColumn(c)) {
                    return (
                      <td
                        class={`${
                          columnTableClass(c)
                        } border border-slate-200 dark:border-slate-700`}
                        style={columnWidthStyle(c)}
                      />
                    );
                  }
                  const dataIdx = displayCols
                    .slice(0, ci)
                    .filter((x) => !isSystemColumn(x)).length;
                  const val = c.total
                    ? (c.type === "money"
                      ? formatMoney(t[c.prop])
                      : String(t[c.prop] ?? 0))
                    : "";
                  return (
                    <td
                      class={`${
                        columnTableClass(c)
                      } border border-slate-200 px-3 py-2 dark:border-slate-700 ${
                        columnAlignTextClass(resolveColumnAlign(c))
                      }`}
                      style={columnWidthStyle(c)}
                      data-testid={`dp-total-${c.prop}`}
                    >
                      {(() => {
                        if (!showIndexCol() && dataIdx === 0 && !val) {
                          return m.total;
                        }
                        if (!showIndexCol() && dataIdx === 0 && val) {
                          return `${m.total} ${val}`;
                        }
                        return val;
                      })()}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    );
  };

  // ---- 分页
  const pagination = () => {
    const q = query.value;
    const n = total.value;
    const last = Math.max(1, Math.ceil(n / q.pageSize));
    const from = n === 0 ? 0 : (q.page - 1) * q.pageSize + 1;
    const to = Math.min(n, q.page * q.pageSize);
    const go = (p: number, pageSize?: number) => {
      if (pageSize != null) {
        setQuery({ pageSize, page: 1 });
        return;
      }
      if (p < 1 || p > last || p === q.page) return;
      setQuery({ page: p });
    };
    const tier = viewportTier.value;
    const autoPg = dataPanelPaginationForTier(tier);
    const {
      preset,
      size: pgSize,
      rest: pgRest,
    } = resolvePanelPagination(
      props.pagination,
      autoPg,
    );
    const showPageSize = preset !== "simple";
    const showPanelJumper = pgRest.showQuickJumper === undefined &&
      preset === "full";
    const { messages: pgMessages, ...pgPass } = pgRest;
    return (
      <div
        class={PG_CLS}
        data-testid="dp-pagination"
        data-dp-pg-size={pgSize}
        data-dp-pg-preset={preset}
      >
        <span class={RANGE_CLS} data-testid="dp-range">
          {n === 0 ? m.rangeEmpty : tr(m.range, { from, to, total: n })}
        </span>
        <div class={PG_CTRLS_CLS}>
          {showPageSize && (
            <div
              class={PGSIZE_WRAP_CLS}
              data-testid="dp-pagesize"
              data-size={pgSize}
            >
              <Select
                size={pgSize}
                class={PGSIZE_SELECT_CLS}
                disabled={pgRest.disabled}
                value={createSignal(String(q.pageSize))}
                options={pageSizes.map((sz) => ({
                  value: String(sz),
                  label: tr(m.perPage, { n: sz }),
                }))}
                onChange={(e: Event) =>
                  setQuery({
                    pageSize: Number(
                      (e.target as unknown as { value: string }).value,
                    ),
                    page: 1,
                  })}
              />
            </div>
          )}
          <Pagination
            current={() => query.value.page}
            pageSize={() => query.value.pageSize}
            total={n}
            totalPages={last}
            preset={preset}
            size={pgSize}
            testIdPrefix="dp"
            showTotal={false}
            showQuickJumper={false}
            messages={{
              jumpTo: m.jump,
              pageUnit: m.page,
              pageSizeUnit: (sz) => tr(m.perPage, { n: sz }),
              ...pgMessages,
            }}
            onChange={go}
            {...pgPass}
          />
          {showPanelJumper && (
            <label class="flex items-center gap-1">
              {m.jump}
              <div class={JUMP_CLS} data-testid="dp-jump">
                <Input
                  size={pgSize}
                  disabled={pgRest.disabled}
                  type="text"
                  value={jump}
                  onInput={(e: Event) => {
                    const el = e.target as unknown as { value: string };
                    const v = el.value.replace(/\D+/g, "").slice(0, 7);
                    if (v !== el.value) el.value = v;
                    jump.value = v;
                  }}
                  onKeyDown={(e: Event) => {
                    if ((e as KeyboardEvent).key === "Enter") {
                      const p = Math.min(
                        last,
                        Math.max(1, Number.parseInt(jump.value, 10) || 1),
                      );
                      jump.value = "";
                      go(p);
                    }
                  }}
                />
              </div>
              {m.page}
            </label>
          )}
        </div>
      </div>
    );
  };

  // ---- 表单 Modal 内容
  const formBody = () => {
    const loaded = useLoadedFields();
    const Textarea = loaded.Textarea;
    const MultiSelect = loaded.MultiSelect;
    const InputNumber = loaded.InputNumber;
    const DatePicker = loaded.DatePicker;
    const DateTimePicker = loaded.DateTimePicker;
    const id = formId.value;
    const errs = formErrors.value;
    const mode: "create" | "edit" = id ? "edit" : "create";
    /** 有 form.render：整段替换内置 formBody（含确定／取消） */
    const bodyRender = props.form?.render;
    if (bodyRender) {
      const ctx: FormRenderCtx = {
        mode,
        row: formRow.value,
        id,
        busy: formBusy.value,
        errors: errs,
        topError: formTop.value,
        close: () => {
          formOpen.value = false;
        },
        submit: () => submitForm(),
        setBusy: (v) => {
          formBusy.value = v;
        },
        setErrors: (e) => {
          formErrors.value = e;
        },
        setTopError: (msg) => {
          formTop.value = msg;
        },
        reload: () => load(false),
      };
      return (
        <div data-testid="dp-form" data-dp-form-custom="1">
          {bodyRender(ctx)}
        </div>
      );
    }
    const formGrid = useFieldGrid(formDefs);
    return (
      <form
        ref={setFormGridRef}
        class={formGrid ? "grid grid-cols-12 gap-3" : "grid gap-3"}
        data-testid="dp-form"
        method="dialog"
        action="#"
        onSubmit={(e: Event) => {
          e.preventDefault();
          void submitForm();
        }}
      >
        {formDefs.map((f) => {
          const prop = fieldProp(f);
          const sig = fields[prop];
          const type = f.type ?? "text";
          // 仅禁用条件或实际选项变化时重建此控件，不重挂整表单。
          const disabledValue = createMemo(() =>
            typeof f.disabled === "function"
              ? f.disabled(formConditionCtx())
              : (f.disabled ?? false)
          );
          // 保留等价选项数组的引用：无关字段逐字输入不应重挂此控件或丢失焦点。
          let previousOptions: Option[] = [];
          const optionsValue = createMemo(() => {
            const next = typeof f.options === "function"
              ? resolveOptions(f.options, formConditionCtx())
              : (f.options ?? []);
            if (
              next.length === previousOptions.length && next.every((o, i) =>
                o.value === previousOptions[i].value &&
                o.label === previousOptions[i].label &&
                o.tone === previousOptions[i].tone
              )
            ) return previousOptions;
            previousOptions = next;
            return next;
          });
          const renderControl = () => {
            const disabled = disabledValue();
            const opts = optionsValue();
            let control: unknown;
            /** 字段级 render：替换单个控件；有 form.render 时已在上方 return */
            if (typeof f.render === "function") {
              const fieldCtx: FormFieldRenderCtx = {
                field: f,
                prop,
                value: sig,
                multiValue: mfields[prop],
                mode,
                row: formRow.value,
                disabled,
                error: errs[prop],
              };
              control = (
                <div class="w-full" data-testid={`dp-fld-${prop}`}>
                  {f.render(fieldCtx)}
                </div>
              );
            } else if (type === "textarea") {
              control = Textarea
                ? (
                  <div class="w-full" data-testid={`dp-fld-${fieldProp(f)}`}>
                    <Textarea
                      rows={f.rows ?? 4}
                      value={sig}
                      disabled={disabled}
                      maxLength={f.maxlength}
                      placeholder={f.placeholder}
                      onInput={(
                        e: Event,
                      ) => (sig.value =
                        (e.target as unknown as { value: string }).value)}
                    />
                  </div>
                )
                : null;
            } else if (type === "select") {
              control = (
                <div class="w-full" data-testid={`dp-fld-${fieldProp(f)}`}>
                  <Select
                    size="sm"
                    value={sig}
                    disabled={disabled}
                    placeholder={!f.required &&
                        !opts.some((o) =>
                          o.value === ""
                        )
                      ? "—"
                      : undefined}
                    options={opts.map((o) => ({
                      value: o.value,
                      label: o.label,
                    }))}
                  />
                </div>
              );
            } else if (type === "multiselect") {
              control = MultiSelect
                ? (
                  <div class="w-full" data-testid={`dp-fld-${fieldProp(f)}`}>
                    <MultiSelect
                      size="sm"
                      value={mfields[fieldProp(f)]}
                      disabled={disabled}
                      options={opts.map((o) => ({
                        value: o.value,
                        label: o.label,
                      }))}
                      onChange={(e: Event) => {
                        const v =
                          (e.target as unknown as { value: unknown }).value;
                        if (Array.isArray(v)) {
                          sig.value = v.join(",");
                        }
                      }}
                    />
                  </div>
                )
                : null;
            } else if (type === "switch") {
              const on = f.onOff ? f.onOff[0] : "true";
              const off = f.onOff ? f.onOff[1] : "false";
              control = (
                <span data-testid={`dp-fld-${fieldProp(f)}`}>
                  <Switch
                    checked={() => sig.value === on}
                    disabled={disabled}
                    onChange={(e: Event) => {
                      sig.value =
                        (e.target as unknown as { checked: boolean }).checked
                          ? on
                          : off;
                    }}
                  />
                </span>
              );
            } else if (type === "number") {
              control = InputNumber
                ? (
                  <div class="w-full" data-testid={`dp-fld-${fieldProp(f)}`}>
                    <InputNumber
                      size="sm"
                      value={sig}
                      disabled={disabled}
                      placeholder={f.placeholder}
                    />
                  </div>
                )
                : null;
            } else if (type === "date") {
              control = DatePicker
                ? (
                  <div class="w-full" data-testid={`dp-fld-${fieldProp(f)}`}>
                    <DatePicker
                      size="sm"
                      value={sig}
                      disabled={disabled}
                      placeholder={f.placeholder}
                      panelAttach="viewport"
                    />
                  </div>
                )
                : null;
            } else if (type === "datetime") {
              control = DateTimePicker
                ? (
                  <div class="w-full" data-testid={`dp-fld-${fieldProp(f)}`}>
                    <DateTimePicker
                      size="sm"
                      value={sig}
                      format="YYYY-MM-DD HH:mm"
                      disabled={disabled}
                      placeholder={f.placeholder}
                      panelAttach="viewport"
                    />
                  </div>
                )
                : null;
            } else {
              control = (
                <div class="w-full" data-testid={`dp-fld-${fieldProp(f)}`}>
                  <Input
                    type={type === "password" ? "password" : "text"}
                    value={sig}
                    disabled={disabled}
                    autoComplete={type === "password" ? "new-password" : "off"}
                    placeholder={f.placeholder}
                    onInput={(e: Event) => {
                      let v = (e.target as unknown as { value: string }).value;
                      if (f.maxlength != null && v.length > f.maxlength) {
                        v = v.slice(0, f.maxlength);
                      }
                      sig.value = v;
                    }}
                  />
                </div>
              );
            }
            return control;
          };
          const err = errs[fieldProp(f)];
          return (
            <div
              style={() => {
                if (!isFormFieldVisible(f, formConditionCtx())) {
                  return { display: "none" };
                }
                return fieldLayoutStyle(f, {
                  grid: formGrid,
                  containerWidth: formGridWidth.value,
                }) ?? {};
              }}
              class="min-w-0"
            >
              <FormItem
                label={f.label ?? fieldProp(f)}
                required={fieldRequired(f) && !(f.type === "password" && !!id)}
                error={err}
              >
                {renderControl}
              </FormItem>
              {f.hint && !err && (
                <p
                  class="m-0 -mt-1 text-xs text-slate-500 dark:text-slate-400"
                  data-testid={`dp-fld-hint-${fieldProp(f)}`}
                >
                  {f.hint}
                </p>
              )}
            </div>
          );
        })}
        {formTop.value && (
          <p class="m-0 text-sm text-red-600" data-testid="dp-form-error">
            {formTop.value}
          </p>
        )}
      </form>
    );
  };

  const formFooter = () => {
    if (props.form?.footer === false) return null;
    if (props.form?.render && !props.form?.actions) return null;
    const isEdit = !!formId.value;
    const ctx: FormActionContext = {
      values: collectValues(isEdit),
      mode: isEdit ? "edit" : "create",
      row: formRow.value,
      busy: formBusy.value,
      submit: submitForm,
      close: () => {
        formOpen.value = false;
      },
    };
    const slots = resolveFooterActions(
      props.form?.actions,
      ctx,
      [
        {
          key: "submit",
          label: isEdit ? m.update : m.save,
          fallbackShow: true,
        },
        { key: "cancel", label: m.cancel, fallbackShow: true },
      ],
      "submit",
    );
    return (
      <>
        {slots.map((s) => {
          const isSubmit = s.key === "submit";
          const isCancel = s.key === "cancel";
          const testid = isSubmit
            ? "dp-form-submit"
            : isCancel
            ? "dp-form-cancel"
            : `dp-form-action-${s.key}`;
          return (
            <Btn
              type="button"
              variant={s.tone ?? (isSubmit ? "primary" : "default")}
              loading={isSubmit && !s.action ? formBusy.value : undefined}
              disabled={s.disable || (isSubmit && formBusy.value)}
              data-testid={testid}
              onClick={() => {
                if (s.disable) return;
                if (isSubmit && !s.action) {
                  void submitForm();
                  return;
                }
                if (isCancel && !s.action) {
                  formOpen.value = false;
                  return;
                }
                s.action?.(ctx);
              }}
            >
              {s.label}
            </Btn>
          );
        })}
      </>
    );
  };

  const viewBody = () => {
    const r = viewRow.value;
    if (!r) return null;
    const items: {
      label: string;
      children: unknown;
      span?: number;
      labelAlign?: DescriptionsLabelAlign;
    }[] = [];
    const resolvedView = resolveViewFields(props.view, columns);
    const viewFields = resolvedView
      ? applyDateFormats(resolvedView, dateFormat, dateTimeFormat)
      : undefined;
    const viewBodyRender = props.view?.render;
    /** 无 view.render 时按 props／回落列构建 Descriptions rows */
    if (!viewBodyRender) {
      if (viewFields) {
        for (const f of viewFields) {
          const prop = colProp(f);
          let children: unknown = plainCell(f, r, r[prop]);
          if (children === undefined || children === null || children === "") {
            children = "—";
          }
          const defaultNode = children;
          /** 字段级 ViewItem.render */
          if (typeof f.render === "function") {
            children = f.render({
              item: f,
              prop,
              row: r,
              raw: r[prop],
              defaultNode,
            });
          }
          const click = f.click;
          if (click) {
            children = (
              <button
                type="button"
                class="cursor-pointer appearance-none border-0 bg-transparent p-0 text-left text-inherit"
                data-testid={`dp-view-click-${prop}`}
                onClick={() => {
                  if (click === "toggle") {
                    const next = toggleOptionValue(r[prop], f.options);
                    if (next !== undefined) void setField(r, prop, next);
                  } else {
                    click(r);
                  }
                }}
              >
                {children}
              </button>
            );
          }
          items.push({
            label: f.label ?? prop,
            children,
            labelAlign: f.labelAlign,
          });
        }
      } else {
        const seen = new Set<string>();
        for (const c of columns) {
          seen.add(c.prop);
          items.push({
            label: c.label,
            children: displayValue(c, r, m) || "—",
          });
        }
        for (const f of formDefs) {
          if (seen.has(fieldProp(f)) || f.type === "password") continue;
          const raw = r[fieldProp(f)];
          items.push({
            label: f.label ?? fieldProp(f),
            children: raw === undefined || raw === null || raw === ""
              ? "—"
              : String(raw),
          });
        }
      }
    }
    const viewCtx: ViewRenderCtx = {
      row: r,
      close: () => {
        viewRow.value = null;
      },
      reload: () => load(false),
    };
    return (
      <div data-testid="dp-view">
        {viewBodyRender
          ? (
            <div data-testid="dp-view-custom" data-dp-view-custom="1">
              {viewBodyRender(viewCtx)}
            </div>
          )
          : (
            <Descriptions
              rows={items}
              {...{ bordered: true, column: 1, size: "sm" as const }}
              {...pickViewDescriptionsProps(props.view)}
            />
          )}
      </div>
    );
  };

  const viewFooter = () => {
    const r = viewRow.value;
    if (!r) return null;
    const resolvedView = resolveViewFields(props.view, columns);
    const viewFields = resolvedView
      ? applyDateFormats(resolvedView, dateFormat, dateTimeFormat)
      : undefined;
    const slots = resolveViewFooterActions(
      viewFields || props.view?.render
        ? resolveViewActionsCfg(props.view)
        : undefined,
      r,
      m.close,
      { edit: m.edit },
    );
    return (
      <div
        data-testid="dp-view-footer"
        class="flex w-full items-center justify-end gap-2"
      >
        {slots.map((s) => {
          if (s.builtinClose) {
            return (
              <Btn
                type="button"
                variant={s.tone ?? "default"}
                disabled={s.disable}
                data-testid="dp-view-close"
                onClick={() => {
                  s.action?.(r);
                  viewRow.value = null;
                }}
              >
                {s.label}
              </Btn>
            );
          }
          if (s.key === "remove" && !s.action) {
            const id = idOf(r);
            return (
              <Popconfirm
                open={() => popRow.value === id}
                placement="auto"
                danger
                title={tr(m.deleteAsk, { name: rowName(r) })}
                okText={m.delete}
                cancelText={m.cancel}
                overlayClass={POP_OVERLAY_CLS}
                onOpenChange={(o: boolean) => {
                  if (!o && popRow.value === id) popRow.value = null;
                }}
                onConfirm={() => void doRemove([id])}
              >
                <Btn
                  type="button"
                  variant={s.tone ?? "danger"}
                  disabled={s.disable}
                  data-testid={`dp-view-action-${s.key}`}
                  onClick={() => {
                    if (!s.disable) popRow.value = id;
                  }}
                >
                  {s.label}
                </Btn>
              </Popconfirm>
            );
          }
          const onAct = () => {
            if (s.disable) return;
            if (s.href) {
              g.open?.(s.href, "_self");
              return;
            }
            // Open the follow-up first, then close the view in the same
            // turn so the mask never disappears between the two modals.
            if (s.key === "edit" && !s.action) {
              doEdit(r);
            } else {
              s.action?.(r);
            }
            viewRow.value = null;
          };
          return (
            <Btn
              type="button"
              variant={s.tone ?? "default"}
              disabled={s.disable}
              data-testid={`dp-view-action-${s.key}`}
              onClick={onAct}
            >
              {s.label}
            </Btn>
          );
        })}
      </div>
    );
  };

  return (
    <div class="contents" data-testid={`panel-${key}`}>
      <div
        ref={(el: HTMLElement | null) => {
          if (el) panelShell = el;
        }}
        class={() => (panelFs.value ? FS_CLS : "")}
        data-dp-shell={key}
        data-testid="dp-shell"
        data-fullscreen={() => (panelFs.value ? "true" : undefined)}
      >
        <Card
          bordered
          size="sm"
          class={`dp-card${props.class ? ` ${props.class}` : ""} ${CARD_STYLE}`}
          headerClass={headerBarCls(props.type)}
          title={
            <span
              class="inline-flex min-w-0 items-center gap-2"
              data-testid="data-panel"
            >
              <IconList class="h-[1.45em] w-[1.45em] text-current dark:text-current [&_svg]:stroke-[2.75]" />
              <span class="truncate">{props.title}</span>
            </span>
          }
          extra={
            <span class="text-sm font-normal" data-testid="dp-total-count">
              {() => tr(m.totalCount, { total: total.value })}
            </span>
          }
          bodyClass="p-0"
        >
          {() => {
            const defaultBody = (
              <>
                {/* 固定插槽：响应式子节点插在静态兄弟之后会落到卡片底部；批量条在表格下方，选中行不会把表格顶下去 */}
                <div
                  class={() =>
                    alertState.visible(props.alert) ||
                      noticeBarState.visible(props.noticeBar)
                      ? TABLE_WRAP_BELOW_ALERT_CLS
                      : TABLE_WRAP_CLS}
                >
                  {table}
                </div>
                <div data-testid="dp-batch-slot">{batchBar}</div>
                {pagination}
              </>
            );
            const pageNoticeBar = (
              <DataChromeNoticeBar
                noticeBar={props.noticeBar}
                testId="dp-notice-bar"
                state={noticeBarState}
              />
            );
            const pageAlert = (
              <DataChromeAlert
                alert={props.alert}
                testId="dp-alert"
                state={alertState}
              />
            );
            if (!props.tabs?.length) {
              return (
                <>
                  {toolbar}
                  {/* 空→有内容的函数子没有占位，更新时会插到数组尾锚（分页之后）。外壳必须一直在工具栏下面。 */}
                  {searchMode === "expand"
                    ? (
                      <div data-testid="dp-search-expand-slot">
                        {searchExpandBar}
                      </div>
                    )
                    : null}
                  {pageNoticeBar}
                  {pageAlert}
                  {defaultBody}
                </>
              );
            }
            const controlled = props.activeTab;
            if (
              controlled &&
              controlled !== lastControlledTab.value
            ) {
              lastControlledTab.value = controlled;
              const synced = resolveDataChromeTabKey(
                props.tabs,
                controlled,
                props.defaultActiveTab,
              );
              if (synced && synced !== tabKey.value) {
                tabKey.value = synced;
                rememberTabKey(key, synced);
                if (tabParam) writeTabToLocation(tabParam, synced);
                tabReload.run();
              }
            }
            return (
              <>
                {toolbar(
                  <DataChromeTabList
                    tabs={props.tabs}
                    activeTab={tabKey.value}
                    defaultActiveTab={props.defaultActiveTab}
                    onTabChange={handleTabChange}
                    type={props.tabType}
                  />,
                )}
                {searchMode === "expand"
                  ? (
                    <div data-testid="dp-search-expand-slot">
                      {searchExpandBar}
                    </div>
                  )
                  : null}
                {pageNoticeBar}
                {pageAlert}
                <DataChromeTabBody
                  tabs={props.tabs}
                  activeTab={tabKey.value}
                  defaultActiveTab={props.defaultActiveTab}
                  defaultBody={defaultBody}
                />
              </>
            );
          }}
        </Card>
      </div>

      {props.children}

      <Modal
        keyboard
        destroyOnClose
        {...props.form?.modal}
        zIndex={() => panelModalZ(props.form?.modal?.zIndex)}
        open={formOpen}
        title={() => {
          const ft = props.form?.title;
          if (typeof ft === "function") {
            return ft(formRow.value ?? ({} as Row));
          }
          if (typeof ft === "string") return ft;
          return `${formId.value ? m.edit : m.add} · ${props.title}`;
        }}
        width={() => resolveModalWidth(props.form?.modal?.width)}
        fullscreen={() => resolveModalStartFullscreen(props.form)}
        onClose={() => (formOpen.value = false)}
        // deno-lint-ignore jsx-no-children-prop
        children={formBody}
        footer={formFooter}
      />
      {searchMode === "modal" && (
        <Modal
          keyboard
          destroyOnClose
          {...props.search?.modal}
          zIndex={() => panelModalZ(props.search?.modal?.zIndex)}
          open={searchOpen}
          title={() => {
            const st = props.search?.title;
            if (typeof st === "function") return st();
            if (typeof st === "string") return st;
            return `${m.search} · ${props.title}`;
          }}
          width={() => resolveModalWidth(props.search?.modal?.width)}
          fullscreen={() => resolveModalStartFullscreen(props.search)}
          onClose={() => (searchOpen.value = false)}
          // deno-lint-ignore jsx-no-children-prop
          children={searchBody}
          footer={searchFooter}
        />
      )}
      <Modal
        keyboard
        destroyOnClose
        {...props.view?.modal}
        zIndex={() => panelModalZ(props.view?.modal?.zIndex)}
        open={() => viewRow.value !== null}
        title={() => {
          const vt = props.view?.title;
          const row = viewRow.value;
          if (typeof vt === "function") {
            return row ? vt(row) : `${m.view} · ${props.title}`;
          }
          if (typeof vt === "string") return vt;
          return `${m.view} · ${props.title}`;
        }}
        width={() => resolveModalWidth(props.view?.modal?.width)}
        fullscreen={() => resolveModalStartFullscreen(props.view)}
        onClose={() => (viewRow.value = null)}
        // deno-lint-ignore jsx-no-children-prop
        children={viewBody}
        footer={viewFooter}
      />
    </div>
  );
}

export default DataPanel;
