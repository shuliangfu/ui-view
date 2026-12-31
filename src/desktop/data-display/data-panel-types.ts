/**
 * DataPanel 公共类型：列、搜索项、表单项、查询、数据源与文案。
 * 与具体后端无关：所有数据读写通过 {@link DataSource} 注入。
 */

import type { Signal } from "@dreamer/view";
import type {
  DescriptionsLabelAlign,
  DescriptionsProps,
} from "./Descriptions.tsx";
import type { PaginationProps } from "../navigation/Pagination.tsx";
import type { ModalProps } from "../feedback/Modal.tsx";
import { uiViewText } from "../../locale.ts";

/**
 * 可写在 {@link ViewConfig.descriptions} 上的 Descriptions 参数。
 * 不含 `rows`（由 view.props 生成）和 `title`（那是弹层／页面标题，不会传给 Descriptions）。
 */
export type ViewDescriptionsProps = Omit<DescriptionsProps, "rows" | "title">;

/**
 * 可写在 DataPanel `pagination` 上的 Pagination 参数。
 * 运行时的页码、当前每页条数、总数和 onChange 由面板托管，不必也不应在此写
 * current／onChange／syncUrl，也不要把 `page`／`total` 写成受控值或 getter。
 * 初始页码写 `page`（默认 1），初始每页条数写 `pageSize`（默认 20），
 * 首屏总条数种子写 `total`（与 `data` + `baseRoute` 同时用时作为首屏条数，
 * 未写则用 `data.length`），下拉选项写 `pageSizeOptions`（默认 [10, 20, 30, 40, 50, 100]）。
 * 地址栏同步仍用根上的 `syncUrl`。
 */
export type PanelPaginationConfig =
  & Omit<
    PaginationProps,
    | "current"
    | "defaultCurrent"
    | "defaultPageSize"
    | "total"
    | "totalPages"
    | "onChange"
    | "syncUrl"
    | "pageSize"
  >
  & {
    /**
     * 初始页码，默认 1。运行时页码仍由面板托管，不要写成 getter，
     * 不要当受控 current 传给底栏 Pagination（否则翻页会被钉死）。
     */
    page?: number;
    /** 初始每页条数，默认 20。运行时当前条数由面板托管，不要写成 getter。 */
    pageSize?: number;
    /**
     * 首屏总条数种子。运行时 total 仍由面板托管，不要把这个值当受控 total
     * 一直传给 Pagination。与 `data` + `baseRoute` 同时用时作为首屏条数；
     * 未写则用 `data.length`。只传 `baseRoute`、不传 `data` 时写了本字段
     * 也不会跳过首屏请求。
     */
    total?: number;
  };

/** 数据行：键值对；主键字段默认为 `id`（见 `PanelProps.rowKey`）。 */
export type Row = Record<string, unknown>;

/** 标签 / 提示色调 */
export type Tone =
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "default";

/** 列展示类型 */
export type ColumnType =
  | "text"
  | "number"
  | "money"
  | "date"
  | "datetime"
  | "tag"
  | "bool"
  | "image"
  | "link"
  /** 多选勾选列（只由 columns 声明 `{ type:"selection" }` 打开） */
  | "selection"
  /** 行号／序号列（columns 驱动；label 可省，默认 "#"） */
  | "index"
  /** 行操作列（columns 驱动；按钮配置写在列的 `actions`；label 可省，回落 messages.actions） */
  | "actions";

/** 选项（tag 列、select 搜索 / 表单项共用） */
export interface Option {
  value: string;
  label: string;
  tone?: Tone;
}

/** 列定义 */
export interface Column {
  /**
   * 行字段名。系统列可省：`selection`→`__select`，`index`→`__index`，`actions`→`__actions`（仍可显式覆盖）。
   * 自定义列（用 `formatter`／`value` 拼接或计算）也可省；面板会分配稳定键。也可自己写一个不在行数据上的键（如 `fullName`）。
   */
  prop?: string;
  /**
   * 表头文案（数据列建议必填）。
   * 系统列可省：`selection`→`""`（列设置用 messages.colSelect）；`index`→`"#"`；`actions`→`""`（表头回落 messages.actions）。
   * 仍可显式传自定义文案；空串按上列默认处理。
   */
  label?: string;
  /** 展示类型，默认 text；`selection`／`index`／`actions` 为系统列 */
  type?: ColumnType;
  /**
   * 日期／时间展示格式（优先于默认切片）。
   * 仅对 `type:"date"`／`type:"datetime"`（及未声明 type 但 raw 为日期时经 formatter 除外）生效。
   * 支持令牌：`YYYY` `MM` `DD` `HH` `mm` `ss`。
   * 例：`"YYYY-MM-DD HH:mm"` → `2026-11-10 10:30`（不要秒）。
   * 未写时回落面板的 `dateFormat`／`dateTimeFormat`，再缺省 `YYYY-MM-DD`／`YYYY-MM-DD HH:mm:ss`。
   * 更复杂节点请用 `formatter`／`value`（本字段不覆盖它们）。
   */
  format?: string;
  /** 是否可点击表头排序（服务端 / 本地数据源均走 `list(query)`） */
  sortable?: boolean;
  /**
   * 点击该列排序时发给 `list(query).sort` 的字段。
   * 自定义拼接列请指向用于排序的源字段（如姓名列把姓放在前，则 `sortProp: "lastName"`）。
   * 缺省用 `prop`；合成键（未写 prop 的自定义列）必须指定本字段才能排序。
   */
  sortProp?: string;
  /**
   * 单元格文本对齐（数据列）。默认 `center`。
   * 系统列 `selection`／`index`／`actions` 固定居中，忽略本字段。
   */
  align?: "left" | "center" | "right";
  /**
   * 表头标题对齐（数据列）。**不传**时与 `align` 一致；二者皆未设则为 `center`。
   * 用于「表头居中、单元格仍左／右」等；系统列忽略本字段。
   */
  headerAlign?: "left" | "center" | "right";
  /**
   * 列宽。默认 `"auto"`，按表头和单元格内容撑开，不均分剩余宽度。
   * 传数字为像素。
   */
  width?: number | "auto";
  /**
   * 列最小宽度（px）。
   * 与 `width`／`maxWidth` 一并写到表头与单元格 style。
   */
  minWidth?: number;
  /**
   * 列最大宽度（px）。
   * 与 `width`／`minWidth` 一并写到表头与单元格 style。
   */
  maxWidth?: number;
  /** tag 列：值 → 文案 / 色调；switch/select 行内编辑也用 */
  options?: Option[];
  /**
   * 行内编辑（单元格编辑）：
   * - `switch`：两个 options 的开关，点击即切换并保存；
   * - 其余类型双击进入编辑：`text` / `number` / `textarea` / `date` / `datetime` / `select`（单选，需 options）/
   *   `multiselect`（多选，需 options，值为数组）；
   * - 失焦或 Enter 保存并回到展示态；Esc 取消并恢复原值；保存失败提示错误并保持原值。
   */
  inline?:
    | "switch"
    | "select"
    | "multiselect"
    | "text"
    | "number"
    | "textarea"
    | "date"
    | "datetime";
  /**
   * 对齐旧 `columns[].edit`：为 true 且未写 `inline` 时，自动启用行内编辑
   * （两档 options → `switch`，否则 `text`）。新代码请直接写 `inline`。
   */
  edit?: boolean;
  /**
   * 页脚合计行：由面板根据行数据自动求和，不使用 `list()`／接口返回的 `totals`。
   * 只传 `data`（本地源）时对当前过滤结果全集求和；分页接口／自定义源只对当前已加载的行求和。
   */
  total?: boolean;
  /** 默认隐藏，可在「列设置」里打开 */
  hidden?: boolean;
  /** 不参与导出 */
  noExport?: boolean;
  /**
   * 按行禁用。可写 `true`，或 `(row) => boolean`（传入当前行数据）。
   * - `type:"selection"`：该行不可勾选（表头全选会跳过），也不能进入批量处理；
   * - `type:"actions"`：该行操作按钮全部禁用（仍可与各 `actions[key].disable` 叠加）；
   * - 数据列：禁用该行列内编辑。
   * 与面板级 `isRowDisabled`／`row.locked` 叠加（任一为真即禁用对应能力）。
   */
  disable?: boolean | ((row: Row) => boolean);
  /**
   * 仅 `type:"actions"`：行操作 Record（原顶层 rowActions）。
   * 内置 view／edit／remove＋自定义 key；写入序＝显示序；自定义必须 `action(item)`。
   * 省略键回落数据源推断的默认显隐；声明键请写明确 true｜false｜object。
   */
  actions?: RowActionsConfig;
  /**
   * 按行文案／节点（对齐旧 `options.value(row)`）。
   * 可返回：**任意可渲染节点**——string／number、JSX／VNode、组件（如 Icon）、DOM Node，
   * 或以 `<` 开头的**可信 HTML 字符串**（经面板注入；勿传入不可信用户输入）。
   * 声明式 `options[{value,label,tone}]` 仍保留；复杂按行逻辑走本函数。
   * 与 `formatter` 并存时以 `formatter` 为准；面板级 `renderCell[prop]` 最优先。
   */
  value?: (row: Row) => unknown;
  /**
   * 按行色调（对齐旧 `options.color(row)`）。返回 {@link Tone}。
   * 仅当 `value`／`formatter` 结果为原始文本（string／number／boolean）时包成 `dp-tag`；
   * 若返回自定义节点／HTML，由调用方自行上色，本字段忽略。
   */
  color?: (row: Row) => Tone;
  /**
   * 统一格式化：`(row, raw) =>` **任意可渲染节点**（同 {@link Column.value}）。
   * 覆盖默认展示与 `value`；导出／打印／详情只取可转文本的结果，节点／HTML 回落字段原文。
   */
  formatter?: (row: Row, raw: unknown) => unknown;
  /** 将列固定在表格左侧，横向滚动时保持可见 */
  fixed?: "left";
  /** 单元格超出宽度时截断并显示省略号；宜同时给出 width 或 maxWidth */
  ellipsis?: boolean;
  /** 该列的默认排序方向 */
  defaultSortOrder?: "ascend" | "descend";
}

/**
 * 详情项（`PanelProps.view.props` 数组，写法同列字段）。
 * 与列同一套字段配置；另可 `click`。底部按钮写在与 title 平级的 `view.actions`，不要写在 props 里。
 */
export type ViewClick = "toggle" | ((row: Row) => void);

/**
 * 详情字段级自定义渲染上下文（仅当未设 `view.render` 时生效）。
 */
export interface ViewItemRenderCtx {
  /** 当前详情项配置 */
  item: ViewItem;
  /** 字段键 */
  prop: string;
  /** 当前行 */
  row: Row;
  /** 原始字段值 */
  raw: unknown;
  /** 内置 plainCell 结果，便于包裹或回落 */
  defaultNode: unknown;
}

export interface ViewItem extends Column {
  /**
   * 详情字段点击：`toggle` 在两档 options 间切换并走 setField／update；
   * 或自定义 `(row)=>…`。
   */
  click?: ViewClick;
  /**
   * 字段级自定义展示节点。有 {@link ViewConfig.render} 时忽略本字段。
   */
  render?: (ctx: ViewItemRenderCtx) => unknown;
  /**
   * 该行标签对齐，传给 Descriptions。
   * vertical：top 上对齐／center 垂直居中／bottom 下对齐；
   * horizontal：left 左／center 中／right 右。
   * 未写时沿用 Descriptions 默认（上对齐、右对齐）。
   */
  labelAlign?: DescriptionsLabelAlign;
}

/** 搜索项（键统一 `prop`；旧 `name` 等同 prop，兼容保留） */
/** 表单／搜索字段校验规则（对齐旧 schemas.rules；简单＋复杂） */
export interface FieldRule {
  /** 必填 */
  required?: boolean;
  /**
   * 下限：`type:"number"`／字段 type number → 数值最小；
   * 否则按字符串最小长度。
   */
  min?: number;
  /**
   * 上限：数值最大或字符串最大长度（同上）。
   */
  max?: number;
  /** 正则（string 或 RegExp） */
  pattern?: string | RegExp;
  /** 内置类型检查 */
  type?: "string" | "number" | "email" | "url";
  /**
   * 同步自定义校验。返回：
   * - `string` → 错误文案；
   * - `false` → 失败，用 `message` 或内置文案；
   * - `true`／`void` → 通过。
   */
  validator?: (
    value: unknown,
    values: Record<string, unknown>,
  ) => string | boolean | void;
  /** 失败文案（对齐旧 `rules[].message`） */
  message?: string;
  /** 触发时机（面板提交时一律校验；预留 blur／change） */
  trigger?: "blur" | "change" | "submit";
}

/** 搜索控件类型（向 FormType 看齐：日期用 DatePicker，数字用文本输入而非 native number） */
export type SearchType =
  | "text"
  | "select"
  | "date"
  | "datetime"
  | "number"
  | "multiselect";

/** 搜索字段 show／disabled／options 的上下文（当前筛选值） */
export interface SearchFieldConditionCtx {
  /** 当前搜索表单值（字段 → 字符串；多选为逗号串） */
  values: Record<string, unknown>;
}

/**
 * 搜索字段级自定义控件上下文（仅当未设 `search.render` 时生效）。
 */
export interface SearchFieldRenderCtx {
  field: SearchField;
  prop: string;
  value: Signal<string>;
  multiValue: Signal<string[]>;
  values: Record<string, unknown>;
  disabled: boolean;
  error?: string;
}

/**
 * 搜索 Modal 主体自定义渲染上下文。
 * 有 `search.render` 时替换内置字段区；底部 `search.actions` 仍由官方脚渲染。
 */
export interface SearchRenderCtx {
  /** 当前搜索表单值 */
  values: Record<string, unknown>;
  errors: Record<string, string>;
  /** 关闭弹窗，或收起展开中的搜索表单 */
  close: () => void;
  /** 走内置校验＋提交筛选 */
  submit: () => void;
  /** 清空搜索字段并重置筛选 */
  reset: () => void;
}

export interface SearchField {
  /** 字段键（与 columns.prop／URL query key 对齐）；缺省回落 `name` */
  prop?: string;
  /** @deprecated 用 `prop`；二者都写时以 `prop` 为准 */
  name?: string;
  /** 缺省时从同 prop 的 column.label 继承 */
  label?: string;
  type?: SearchType;
  /** 缺省时从同 prop 的 column.options 继承；也可 `(ctx)=>…` 做级联 */
  options?: Option[] | ((ctx: SearchFieldConditionCtx) => Option[]);
  /**
   * 是否显示。`false`／fn→false 时不渲染、不校验、不提交。
   * 也可 `(ctx)=>boolean`。
   */
  show?: boolean | ((ctx: SearchFieldConditionCtx) => boolean);
  /** 是否禁用。`true`／fn→true 时控件不可改，仍显示。 */
  disabled?: boolean | ((ctx: SearchFieldConditionCtx) => boolean);
  /**
   * 字段级自定义控件。有 {@link SearchConfig.render} 时忽略本字段。
   */
  render?: (ctx: SearchFieldRenderCtx) => unknown;
  /** 本地数据源匹配方式：contains（text 默认）/ eq（select 默认）/ from / to / num */
  match?: "contains" | "eq" | "from" | "to" | "num";
  /** 行字段名，缺省与 prop／name 相同 */
  field?: string;
  /** 输入占位（对齐旧 search.schemas.placeholder） */
  placeholder?: string;
  /** 下方提示；有校验错误时隐藏（对齐旧 hint） */
  hint?: string;
  /** 校验规则（提交搜索时执行；对齐旧 schemas.rules） */
  rules?: FieldRule[];
  /** 无 rules 时，简写 required／pattern 失败的默认文案 */
  message?: string;
  /** 搜索必填（无 rules 时的简写） */
  required?: boolean;
  /** 搜索正则简写 */
  pattern?: string;
  /**
   * 栅格跨列（1–12）。有任一字段写 span／cols／width 时容器切 12 列；缺省整行（12）。
   * 与 `cols` 同义，同写以 `span` 为准。
   * 容器宽度 ≤639.98px（移动端，按表单／搜索自身宽度而非视口）时一律整行，避免并排挤窄。
   */
  span?: number;
  /** @see span */
  cols?: number;
  /** 控件／项宽度（CSS 长度或 px 数字），对齐旧 schemas.width（如 `"50%"`／200） */
  width?: string | number;
  /** 输入最大字符数（对齐 maxlength；传给 Input） */
  maxlength?: number;
}

/** 表单控件类型 */
export type FormType =
  | "text"
  | "textarea"
  | "number"
  | "select"
  | "multiselect"
  | "switch"
  | "password"
  | "date"
  | "datetime";

/**
 * 增改表单字段级自定义控件上下文（仅当未设 `form.render` 时生效）。
 */
export interface FormFieldRenderCtx {
  /** 当前表单项配置 */
  field: FormField;
  /** 字段键 */
  prop: string;
  /** 字符串值信号（与内置 fields 同源） */
  value: Signal<string>;
  /** 多选数组镜像信号（与内置 mfields 同源） */
  multiValue: Signal<string[]>;
  /** 新增／编辑 */
  mode: "create" | "edit";
  /** 编辑时为当前行；新增为 null */
  row: Row | null;
  /** 控件禁用（如字段级自定义 render） */
  disabled: boolean;
  /** 当前字段校验错误 */
  error?: string;
}

/** 表单字段 show／disabled／options 的上下文 */
export interface FormFieldConditionCtx {
  /** 当前表单值（可见与隐藏字段均包含） */
  values: Record<string, unknown>;
  /** 新增／编辑 */
  mode: "create" | "edit";
  /** 编辑时为当前行；新增为 null */
  row: Row | null;
}

/** 新增 / 编辑 Modal 里的表单项（键统一 `prop`；旧 `name` 等同 prop） */
export interface FormField {
  /** 字段键（与 columns.prop 对齐）；缺省回落 `name` */
  prop?: string;
  /** @deprecated 用 `prop`；二者都写时以 `prop` 为准 */
  name?: string;
  /** 缺省时从同 prop 的 column.label 继承 */
  label?: string;
  type?: FormType;
  /** 缺省时从同 prop 的 column.options 继承（select／switch 等）；也可 `(ctx)=>…` 做级联 */
  options?: Option[] | ((ctx: FormFieldConditionCtx) => Option[]);
  /**
   * 是否显示。`false`／fn→false 时不渲染、不校验、不提交。
   * ctx 为 `{ values, mode, row }`。仍受 createOnly／editOnly 约束。
   */
  show?: boolean | ((ctx: FormFieldConditionCtx) => boolean);
  /** 是否禁用。`true`／fn→true 时控件不可改，仍显示。 */
  disabled?: boolean | ((ctx: FormFieldConditionCtx) => boolean);
  required?: boolean;
  min?: number;
  max?: number;
  /** 正则（字符串）；复杂场景请用 `rules` */
  pattern?: string;
  placeholder?: string;
  /** 下方提示；有校验错误时隐藏（对齐旧 form.schemas.hint） */
  hint?: string;
  /**
   * 校验规则数组（对齐旧 `rules:[{ required, message, min, max, pattern, type, validator }]`）。
   * 有 `rules` 时优先走规则；仍兼容字段级 required／min／max／pattern 简写。
   */
  rules?: FieldRule[];
  /** 简写校验失败时的默认文案（无 rules[].message 时回落） */
  message?: string;
  /** 新建时的初始值 */
  initial?: string | number | boolean;
  /** 仅新建时显示（编辑时不渲染、不校验、不提交；如密码） */
  createOnly?: boolean;
  /** 仅编辑时显示（新建时不渲染） */
  editOnly?: boolean;
  /**
   * 栅格跨列（1–12）。有任一字段写 span／cols／width 时容器切 12 列；缺省整行（12）。
   * 与 `cols` 同义，同写以 `span` 为准。
   * 容器宽度 ≤639.98px（移动端，按表单／搜索自身宽度而非视口）时一律整行，避免并排挤窄。
   */
  span?: number;
  /** @see span */
  cols?: number;
  /** 项宽度（CSS 长度或 px 数字），对齐旧 form.schemas.width */
  width?: string | number;
  /** 输入最大字符数（text／textarea／password）；校验亦作字符串上限 */
  maxlength?: number;
  /** textarea 行数，默认 4 */
  rows?: number;
  /**
   * @deprecated switch 默认吃同 prop 列的两档 options（[0]=开，[1]=关）；
   * 仅无对应列时再写 onOff，默认 ["true","false"]。
   */
  onOff?: [string, string];
  /**
   * 字段级自定义控件。有 {@link FormConfig.render} 时忽略本字段。
   */
  render?: (ctx: FormFieldRenderCtx) => unknown;
}

/**
 * 增改 Modal 主体自定义渲染上下文。
 * 有 `form.render` 时整段替换内置 formBody（含确定／取消）；调用方自管底栏或调用 submit／close。
 */
export interface FormRenderCtx {
  /** 新增／编辑 */
  mode: "create" | "edit";
  /** 编辑时为当前行；新增为 null */
  row: Row | null;
  /** 行主键；新增为空串 */
  id: string;
  /** 提交中 */
  busy: boolean;
  /** 字段级错误 */
  errors: Record<string, string>;
  /** 顶部错误文案 */
  topError: string;
  /** 关闭弹窗 */
  close: () => void;
  /**
   * 走内置 validateForm + ds.create／update（依赖 `form.props` 字段信号）。
   * 完全自管提交时可忽略，自行写数后 close／reload。
   * true 仅表示校验与写入成功；校验失败、忙碌或服务端拒绝均为 false。
   */
  submit: () => Promise<boolean>;
  /** 设置提交中状态 */
  setBusy: (v: boolean) => void;
  /** 设置字段错误 */
  setErrors: (e: Record<string, string>) => void;
  /** 设置顶部错误 */
  setTopError: (msg: string) => void;
  /** 重新拉取当前列表页 */
  reload: () => Promise<void>;
}

/**
 * 详情 Modal 字段区自定义渲染上下文。
 * 有 `view.render` 时替换 Descriptions 字段区；底部 `view.actions` 脚仍由面板渲染。
 */
export interface ViewRenderCtx {
  /** 当前详情行 */
  row: Row;
  /** 关闭详情弹窗 */
  close: () => void;
  /** 重新拉取当前列表页 */
  reload: () => Promise<void>;
}

/**
 * 弹层宽度：预设名 xs/sm/md/lg/xl，或 CSS 长度 / 数字像素；也可零参 getter。缺省 md。
 */
export type ModalShellWidth =
  | string
  | number
  | (() => string | number | undefined);

/**
 * form / search / view 的统一段配置：`title` 为弹层标题，`props` 为字段数组
 * （与列同一套字段配置）；底部按钮写在与 title 平级的 `actions`（不要写在 props 末项）。
 *
 * 扩展优先级：`form.render`（整页字段区）＞ `FormField.render`（字段）＞ 内置控件；
 * 底部由官方脚渲染 `form.actions`（内置 submit／cancel 可覆写、可追加自定义键）。
 * 仅有 `form.render` 且未声明 `actions` 时不渲染官方脚（兼容旧的整页自管）。
 * 要在自定义主体上仍用官方脚（例如「保存并继续」），声明 `form.actions` 即可。
 * `footer: false` 可显式关掉官方脚。
 * 旁路层仍可用 DataPanel `children` + 自定义 `action` 自管 Modal。
 */
/**
 * form／search／view 的 `modal`：透传给 Modal 的全部参数。
 * `open`／`onClose`／`title`／`children`／`footer`／`fullscreen` 由面板接管，写入无效。
 * 打开是否全屏由 form／search／view 上的 `autoFullscreen`／`mobileAutoFullscreen` 决定。
 * 未写 `width` 时面板缺省 `md`。
 */
export type DataChromeModalConfig = Omit<
  ModalProps,
  "open" | "onClose" | "title" | "children" | "footer" | "fullscreen"
>;

export interface FormConfig {
  title?: string | ((row: Row) => string);
  /**
   * 表单项数组。有 {@link FormConfig.render} 时可省略或留空。
   * 若仍提供 props，内置 `submit()` 可按 props 校验／收集值。
   */
  props?: FormField[];
  /**
   * 底部按钮 Record。内置键：`cancel`（取消，在左）、`submit`（保存／更新，靠右最后）。
   * 自定义键须提供 `action(ctx)`；ctx 含 `values`／`mode`／`row`／`submit`／`close`／`busy`。
   * 有本字段时，即便同时写了 `form.render` 也会渲染官方脚。
   */
  actions?: FooterActionsConfig<FormActionContext>;
  /**
   * 为 false 时不渲染官方底部（无论是否有 render／actions）。
   */
  footer?: false;
  /**
   * 替换增改 Modal 字段区。有本字段且未声明 `actions` 时不渲染官方确定／取消（调用方可在 render 内自管）。
   * 有本字段时忽略各 {@link FormField.render}。
   */
  render?: (ctx: FormRenderCtx) => unknown;
  /**
   * 透传给增改 Modal 的参数（width、maxHeight、fullscreenable、centered、draggable…）。
   * 未写 width 时面板缺省 md。open／onClose／title／children／footer／fullscreen 由面板接管。
   */
  modal?: DataChromeModalConfig;
  /** 打开增改弹层时所有端自动全屏；默认 false。与 mobileAutoFullscreen 同时为 true 时以本项为准 */
  autoFullscreen?: boolean;
  /** 打开增改弹层时仅移动端（视口 ≤639.98px）自动全屏；默认 false */
  mobileAutoFullscreen?: boolean;
}

/** 搜索展示方式：弹窗或工具栏下方展开 */
export type SearchMode = "modal" | "expand";

export interface SearchConfig {
  title?: string | (() => string);
  /**
   * 搜索展示方式。默认 `modal`（弹窗）；`expand` 时点击工具栏搜索，
   * 在工具栏下方展开或收起表单。`modal`／`autoFullscreen`／`mobileAutoFullscreen` 仅在 `modal` 模式下生效。
   */
  mode?: SearchMode;
  props: SearchField[];
  /**
   * 底部按钮 Record。内置键：`submit`（搜索）、`reset`（重置，默认靠右最后）。
   * 自定义键须提供 `action(ctx)`；ctx 含当前筛选值与 `submit`／`reset`／`close`。
   * 内置搜索／重置始终可由官方脚渲染，自定义键挨着它们。
   */
  actions?: FooterActionsConfig<SearchActionContext>;
  /**
   * 为 false 时不渲染官方底部。
   */
  footer?: false;
  /**
   * 替换搜索 Modal 字段区；底部 `actions` 脚仍由面板渲染。
   * 有本字段时忽略各 {@link SearchField.render}。
   */
  render?: (ctx: SearchRenderCtx) => unknown;
  /**
   * 透传给搜索 Modal 的参数（width、maxHeight、fullscreenable、centered、draggable…）。
   * 未写 width 时面板缺省 md。open／onClose／title／children／footer／fullscreen 由面板接管。
   */
  modal?: DataChromeModalConfig;
  /** 打开搜索弹层时所有端自动全屏；默认 false。与 mobileAutoFullscreen 同时为 true 时以本项为准 */
  autoFullscreen?: boolean;
  /** 打开搜索弹层时仅移动端（视口 ≤639.98px）自动全屏；默认 false */
  mobileAutoFullscreen?: boolean;
}

/**
 * 详情配置（DataPanel 弹层与 DataView 正文共用）。
 * Modal 参数写在 {@link ViewConfig.modal}；Descriptions 参数写在 {@link ViewConfig.descriptions}。
 * `title` 仍是弹层／页面标题，不会传给 Descriptions。有 `render` 时 descriptions 不再生效。
 * `modal` 与自动全屏只在 DataPanel 详情弹层上生效；DataView 的 view 是页面本身，不是弹层。
 */
export interface ViewConfig {
  /** 详情弹层标题；支持 `(row)=>string`，如 `` `详情 · ${row.name}` `` */
  title?: string | ((row: Row) => string);
  /**
   * 详情字段数组。有 {@link ViewConfig.render} 时可省略或留空（字段区完全自定义）。
   */
  props?: ViewItem[];
  /**
   * 底部按钮（与列操作同一套 Record）。内置只有 close（默认显示、靠右最后）。
   * 自定义：`action(row)` 或 `href`。不写时底部只留关闭。
   * 有 {@link ViewConfig.render} 时本脚仍渲染；连底栏一起自管可设 `close: false` 并在 render 内画按钮。
   */
  actions?: RowActionsConfig;
  /**
   * 替换详情 Descriptions 字段区；底部 actions 脚仍由面板渲染。
   * 有本字段时忽略各 {@link ViewItem.render}，且 DataPanel 不再请求
   * {@link DataSource.view}／{@link DataSource.get}，由自定义内容自行拉数。
   */
  render?: (ctx: ViewRenderCtx) => unknown;
  /**
   * 透传给详情 Modal 的参数（width、maxHeight、fullscreenable、centered、draggable…）。
   * 未写 width 时面板缺省 md。open／onClose／title／children／footer／fullscreen 由面板接管。
   * 仅 DataPanel 详情弹层生效；DataView 的 view 是页面本身，不是弹层。
   */
  modal?: DataChromeModalConfig;
  /**
   * 透传给内置详情 Descriptions 的参数（column、size、bordered、layout、colon、labelAlign、labelColPercent、labelMinWidth…）。
   * rows／title 由面板接管：rows 由 view.props 生成，title 是弹层／页面标题，不会传给 Descriptions。
   * 本插槽缺省 column=1、size=sm、bordered=true。有 render 或 DataView children 时不生效。
   */
  descriptions?: ViewDescriptionsProps;
  /** 打开详情弹层时所有端自动全屏；默认 false。与 mobileAutoFullscreen 同时为 true 时以本项为准。仅 DataPanel 详情弹层生效 */
  autoFullscreen?: boolean;
  /** 打开详情弹层时仅移动端（视口 ≤639.98px）自动全屏；默认 false。仅 DataPanel 详情弹层生效 */
  mobileAutoFullscreen?: boolean;
}

/** 列表查询（page 从 1 起；order 对外统一 asc｜desc） */
export interface Query {
  page: number;
  pageSize: number;
  sort: string;
  order: "asc" | "desc";
  /** 搜索字段 → 原始字符串（仅非空） */
  filters: Record<string, string>;
}

/**
 * `list()` 返回。数据源内部字段为 `rows`。
 * 解析接口响应时，`rows` 与 `items` 都接受（如 `return { rows: [] }` 或 `return { items: [] }`）；两者都有时以 `rows` 为准。类型与写出只用 `rows`。
 */
export interface ListResult {
  rows: Row[];
  total: number;
  /**
   * 合计行数据（兼容字段，列 prop → 数值）。
   * 面板对 `total: true` 的列会自行按行求和，页脚不读取此字段。
   */
  totals?: Record<string, number>;
}

/** 新增 / 编辑结果；失败时可带整体或字段级错误 */
export type WriteResult =
  | void
  | { ok: true; item?: Row }
  | {
    ok: false;
    /** 整体错误文案；无字段错误时以轻提示展示，不写在弹窗底部 */
    message?: string;
    /** 出错的字段名 */
    fields?: string[];
    /** 字段名 → 错误文案 */
    messages?: Record<string, string>;
  };

/** 批量操作结果 */
export interface BulkResult {
  /** 成功处理条数 */
  removed: number;
  failed: { id: string; error: string }[];
}

/** 导入结果 */
export interface ImportResult {
  created: number;
  failed: number;
}

type MaybePromise<T> = T | Promise<T>;

/**
 * 数据源：所有读写都经过它。`list` 必需，其余按需提供，缺省的能力对应按钮 / 列会自动隐藏。
 * `list` 同步返回时首屏可 SSR 直出（`createLocalDataSource` 即如此）。
 */
export interface DataSource {
  /** 为 true 表示 `list` 同步返回：首帧（含 SSR）直接渲染，无需挂载后再请求 */
  sync?: boolean;
  list(query: Query): MaybePromise<ListResult>;
  create?(values: Record<string, unknown>): MaybePromise<WriteResult>;
  update?(
    id: string,
    values: Record<string, unknown>,
  ): MaybePromise<WriteResult>;
  /**
   * 单条删除（行内按钮／详情工具栏）。面板保证只在用户确认后才会调用。
   * 官方 API 源默认 POST …/remove（action）或 DELETE 根/:id（restful）。
   * 若直接传入多个 id，官方 API 源会改走 {@link DataSource.removeBatch}。
   */
  remove?(ids: string[]): MaybePromise<BulkResult>;
  /**
   * 批量删除（批量条）。缺省时面板回落 {@link DataSource.remove}。
   * 官方 API 源默认 POST …/remote-batch。
   */
  removeBatch?(ids: string[]): MaybePromise<BulkResult>;
  /** 给多行设置同一字段（行内编辑；自定义批量操作也可调用） */
  setField?(
    ids: string[],
    field: string,
    value: unknown,
  ): MaybePromise<BulkResult>;
  /** 导入 CSV / JSON 解析后的行 */
  importRows?(
    rows: Record<string, string>[],
  ): MaybePromise<ImportResult>;
  /**
   * 拉取单条明细。打开详情或 DataView 刷新时调用；失败或返回空则回落当前行。
   * 与 {@link DataSource.get} 二选一即可（优先 view）。
   * API 源解析接口时，`data` 与 `row` 都接受（如 `return { data }` 或 `return { row }`）；两者都有时以 `data` 为准。也可直接返回行对象。
   */
  view?(id: string): MaybePromise<Row | null>;
  /**
   * 拉取单条明细（`view` 的别名）。自定义源可只提供其一。
   */
  get?(id: string): MaybePromise<Row | null>;
}

/**
 * DataPanel 工具栏／批量条按钮上下文。
 * `selected` 为当前页已选中的行对象（不是 id）。
 */
export interface PanelActionContext {
  selected: Row[];
  rows: Row[];
  query: Query;
}

/** DataView 工具栏按钮上下文。 */
export interface ViewActionContext {
  /** 当前详情记录；尚未加载时为 null */
  record: Row | null;
}

/**
 * 表单底部按钮上下文。
 */
export interface FormActionContext {
  values: Record<string, unknown>;
  mode: "create" | "edit";
  row: Row | null;
  busy: boolean;
  /** true 仅表示校验与写入成功；校验失败、忙碌或服务端拒绝均为 false。 */
  submit: () => Promise<boolean>;
  close: () => void;
}

/**
 * 搜索底部按钮上下文。
 */
export interface SearchActionContext {
  values: Record<string, unknown>;
  submit: () => void;
  reset: () => void;
  close: () => void;
}

/**
 * Unified toolbar／batch-bar entry (no row).
 * - `true` / `false` = show only (`disable` defaults false → clickable)
 * - object may override show / disable / icon / label / action
 * - omit `show` → true; omit `disable` → false (both optional)
 * - show / disable / action / title 可接收上下文（DataPanel：`{ selected, rows, query }`；
 *   DataView：`{ record }`）。零参函数仍然有效（调用时传入 ctx，不使用即可）。
 * - `disable: true` (or fn→true) = still visible, button disabled — NOT the same as show:false
 * - 未声明的内置键 → 回落数据源推断的默认显隐（一层真相）；声明则须明确 true｜false｜object（勿用 undefined 走未声明回落）
 * - unknown keys are custom; custom keys MUST provide `action` (asserted at mount), or `false` to hide
 * - object literal key order = display order; undeclared builtins append after, in default order
 * - toolbar 无 `confirm` 字段：需要确认时在 `action` 内打开 Popconfirm／对话框
 */
/**
 * Action button tone — full Button ColorVariant set.
 * Toolbar custom keys map to Button `variant`; row icon buttons use hover color classes.
 * Builtin remove defaults to `danger`.
 */
export type ActionTone =
  | "default"
  | "primary"
  | "secondary"
  | "success"
  | "warning"
  | "danger"
  | "ghost";

export type ActionCtrl<Ctx = unknown> =
  | boolean
  | {
    show?: boolean | ((ctx: Ctx) => boolean);
    /** Default false. true / fn→true = disabled but still visible. */
    disable?: boolean | ((ctx: Ctx) => boolean);
    icon?: unknown;
    /**
     * Visible text when no icon (toolbar custom) / aria. Omit → fall back to `title` then key.
     */
    label?: string;
    /**
     * Optional Tooltip text. Empty string treated as omit.
     * Final tip = title ?? label ?? builtinMessages ?? key.
     * Also used as display text when `label` is omitted.
     */
    title?: string | ((ctx: Ctx) => string);
    /** Visual tone (Button ColorVariant). Default "default". Toolbar → variant; row icons → hover color. */
    tone?: ActionTone;
    /** Builtin: omit → default handler. Custom key: required (assert throws if missing). */
    action?: (ctx: Ctx) => void;
  };

/** 表单／搜索底部按钮 Record（与工具栏同一套 ActionCtrl，上下文不同）。 */
export type FooterActionsConfig<Ctx = unknown> = Record<
  string,
  ActionCtrl<Ctx>
>;

/**
 * Row-action entry; show / disable / action / title may be per-item functions
 * (`item` = current row).
 * `disable: true` (or fn→true) = still visible, button disabled.
 */
export type RowActionCtrl =
  | boolean
  | {
    show?: boolean | ((item: Row) => boolean);
    /** Default false. true / fn→true = disabled but still visible. */
    disable?: boolean | ((item: Row) => boolean);
    icon?: unknown;
    /**
     * Visible / aria text. Omit → fall back to resolved `title` then key.
     */
    label?: string;
    /**
     * Optional Tooltip text (may be (item)=>…). Empty string treated as omit.
     * Final tip = title ?? label ?? builtinMessages ?? key.
     * Also used as display text when `label` is omitted.
     */
    title?: string | ((item: Row) => string);
    /**
     * Optional confirm bubble. Non-empty string or `(item)=>string` wraps the
     * row button in Popconfirm; omit / empty → click runs `action` immediately.
     */
    confirm?: string | ((item: Row) => string);
    /** Visual tone (Button ColorVariant). Default "default"; builtin remove uses danger. */
    tone?: ActionTone;
    /** Builtin: omit → default handler. Custom key: required unless `href` is set. */
    action?: (item: Row) => void;
    /** 打开链接（string 或 (row)=>string）。自定义键可与 action 二选一。 */
    href?: string | ((item: Row) => string);
  };

export type ToolbarBuiltin =
  | "create"
  | "search"
  | "refresh"
  | "print"
  | "import"
  | "export"
  | "columns"
  | "density"
  | "fullscreen"
  | "copy";

export type RowBuiltin = "view" | "edit" | "remove";

/** 批量条内置键（remove／clear 为默认，不必写入配置）。 */
export type BatchBuiltin = "remove" | "clear";

/** Default toolbar display order for undeclared builtins. */
export const TOOLBAR_BUILTINS: readonly ToolbarBuiltin[] = [
  "create",
  "search",
  "refresh",
  "print",
  "import",
  "export",
  "columns",
  "density",
  "fullscreen",
  "copy",
] as const;

/** Default row-action display order for undeclared builtins. */
export const ROW_BUILTINS: readonly RowBuiltin[] = [
  "view",
  "edit",
  "remove",
] as const;

/** 批量条内置显示序；未声明时默认追加 remove 与 clear（clear 靠右最后）。 */
export const BATCH_BUILTINS: readonly BatchBuiltin[] = [
  "remove",
  "clear",
] as const;

const TOOLBAR_BUILTIN_SET = new Set<string>(TOOLBAR_BUILTINS);
const ROW_BUILTIN_SET = new Set<string>(ROW_BUILTINS);
const BATCH_BUILTIN_SET = new Set<string>(BATCH_BUILTINS);

export function isToolbarBuiltin(key: string): key is ToolbarBuiltin {
  return TOOLBAR_BUILTIN_SET.has(key);
}

export function isRowBuiltin(key: string): key is RowBuiltin {
  return ROW_BUILTIN_SET.has(key);
}

export function isBatchBuiltin(key: string): key is BatchBuiltin {
  return BATCH_BUILTIN_SET.has(key);
}

/**
 * Unified Record config. Key write order = display order.
 * Builtins: create/search/… Custom keys sit beside them; must have `action`.
 * Abolished: `extra` arrays and `order` mix fields.
 */
/**
 * Unified Record config（对齐旧 tools 一眼 true｜false）。
 * 省略键 → 内置回落数据源推断的默认显隐；声明键请写明确 true｜false｜object（勿传 undefined 走未声明回落）。
 * Abolished: `extra` arrays and `order` mix fields.
 */
export type PanelToolbarConfig = Record<string, ActionCtrl<PanelActionContext>>;

/** DataView 工具栏 Record（上下文为当前记录）。 */
export type ViewToolbarConfig = Record<string, ActionCtrl<ViewActionContext>>;

/**
 * 批量条单项。与工具栏同形，另可写 `confirm`（字符串或 `(ctx)=>string`）以使用官方 Popconfirm。
 */
export type BatchActionCtrl =
  | boolean
  | (Exclude<ActionCtrl<PanelActionContext>, boolean> & {
    confirm?: string | ((ctx: PanelActionContext) => string);
  });

/**
 * 批量条 Record。默认只显示 `remove`（批量删除；未声明时回落是否存在 dataSource.remove／removeBatch）和
 * `clear`（取消勾选，靠右最后），不必把这两项写进配置。
 * 自定义键必须提供 `action`；可按选中行 disable／confirm。
 */
export type BatchBarConfig = Record<string, BatchActionCtrl>;

/**
 * 操作列按钮 Record（写在 `Column.actions`，`type:"actions"`）。
 * 同形：show／disable／action 可 (item)=>…；省略键 → 内置回落数据源推断的默认显隐；声明键请写明确 true｜false｜object。
 * Abolished: 顶层 `rowActions`、`extra` arrays、`order`。
 */
export type RowActionsConfig = Record<string, RowActionCtrl>;

/** Evaluate boolean | ((ctx) => boolean); undefined → fallback. 零参函数仍可用。 */
export function evalFlag<Ctx = unknown>(
  val: boolean | ((ctx: Ctx) => boolean) | undefined,
  fallback: boolean,
  ctx?: Ctx,
): boolean {
  if (val === undefined) return fallback;
  return typeof val === "function"
    ? !!(val as (ctx?: Ctx) => boolean)(ctx)
    : val;
}

/** Evaluate field／搜索 options：数组或 `(ctx)=>数组`。 */
export function resolveOptions<Ctx>(
  options: Option[] | ((ctx: Ctx) => Option[]) | undefined,
  ctx: Ctx,
): Option[] {
  if (options == null) return [];
  return typeof options === "function" ? (options(ctx) ?? []) : options;
}

/**
 * 表单字段是否渲染：叠加 createOnly／editOnly 与 `show`。
 */
export function isFormFieldVisible(
  field: FormField,
  ctx: FormFieldConditionCtx,
): boolean {
  if (ctx.mode === "edit" && field.createOnly) return false;
  if (ctx.mode === "create" && field.editOnly) return false;
  return evalFlag(field.show, true, ctx);
}

/** 搜索字段是否渲染。 */
export function isSearchFieldVisible(
  field: SearchField,
  ctx: SearchFieldConditionCtx,
): boolean {
  return evalFlag(field.show, true, ctx);
}

/**
 * Evaluate column `disable`: boolean | ((row) => boolean).
 * `undefined` → false.
 */
export function evalColumnDisable(
  val: boolean | ((row: Row) => boolean) | undefined,
  row: Row,
): boolean {
  if (val === undefined) return false;
  return typeof val === "function" ? !!val(row) : !!val;
}

/** Evaluate boolean | ((item) => boolean); undefined → fallback. */
function evalRowFlag(
  val: boolean | ((item: Row) => boolean) | undefined,
  item: Row,
  fallback: boolean,
): boolean {
  if (val === undefined) return fallback;
  return typeof val === "function" ? val(item) : val;
}

/** Evaluate title; omit / empty → undefined (no Tooltip). 零参函数仍可用。 */
function evalTitle<Ctx = unknown>(
  val: string | ((ctx: Ctx) => string) | undefined,
  ctx?: Ctx,
): string | undefined {
  if (val === undefined) return undefined;
  const s = typeof val === "function"
    ? (val as (ctx?: Ctx) => string)(ctx)
    : val;
  return s === "" ? undefined : s;
}

function evalRowTitle(
  val: string | ((item: Row) => string) | undefined,
  item: Row,
): string | undefined {
  if (val === undefined) return undefined;
  const s = typeof val === "function" ? val(item) : val;
  return s === "" ? undefined : s;
}

/**
 * Final Tooltip / accessible tip for a toolbar/row action:
 * `title ?? label ?? builtinDefault ?? key` (empty strings = omit).
 * Builtin messages stay preferred over bare English key.
 * Display text helper: {@link actionDisplayText}.
 */
export function actionTipText(
  key: string,
  title?: string,
  label?: string,
  builtinDefault?: string,
): string {
  if (title) return title;
  if (label) return label;
  if (builtinDefault != null && builtinDefault !== "") return builtinDefault;
  return key;
}

/**
 * Visible button text / aria when rendering a custom (or labeled) control:
 * `label ?? title ?? key` (empty strings = omit).
 */
export function actionDisplayText(
  key: string,
  label?: string,
  title?: string,
): string {
  if (label) return label;
  if (title) return title;
  return key;
}

/**
 * Resolve toolbar／batch／footer ActionCtrl → { show, disable, action? }.
 * - 未声明（调用方传入 undefined／省略）→ show = fallbackShow（数据源推断）；disable = false
 * - boolean → show = that value; disable = false
 * - object → omit show defaults **true**；omit disable defaults false（声明即 caller 真相，不回落数据源推断）
 * show／disable／title 函数接收可选 ctx；零参函数仍然有效。
 */
export function resolveActionCtrl<Ctx = unknown>(
  ctrl: ActionCtrl<Ctx> | undefined,
  fallbackShow: boolean,
  ctx?: Ctx,
): {
  show: boolean;
  disable: boolean;
  title?: string;
  tone?: ActionTone;
  label?: string;
  icon?: unknown;
  action?: (ctx: Ctx) => void;
} {
  if (ctrl === undefined) return { show: fallbackShow, disable: false };
  if (typeof ctrl === "boolean") return { show: ctrl, disable: false };
  return {
    show: evalFlag(ctrl.show, true, ctx),
    disable: evalFlag(ctrl.disable, false, ctx),
    title: evalTitle(ctrl.title, ctx),
    tone: ctrl.tone,
    label: ctrl.label,
    icon: ctrl.icon,
    action: typeof ctrl.action === "function" ? ctrl.action : undefined,
  };
}

/** Resolve a batch-bar entry; also evaluates optional `confirm`. */
export function resolveBatchActionCtrl(
  ctrl: BatchActionCtrl | undefined,
  fallbackShow: boolean,
  ctx: PanelActionContext,
): {
  show: boolean;
  disable: boolean;
  title?: string;
  tone?: ActionTone;
  label?: string;
  icon?: unknown;
  action?: (ctx: PanelActionContext) => void;
  confirm?: string;
} {
  const base = resolveActionCtrl(ctrl, fallbackShow, ctx);
  if (ctrl === undefined || typeof ctrl === "boolean") return base;
  const raw = ctrl.confirm;
  let confirm: string | undefined;
  if (typeof raw === "function") {
    const s = raw(ctx);
    confirm = s === "" ? undefined : s;
  } else if (typeof raw === "string" && raw !== "") {
    confirm = raw;
  }
  return confirm !== undefined ? { ...base, confirm } : base;
}

/**
 * Resolve a row-action entry for one item (current row).
 * Same defaults: object omit show → true; omit disable → false;
 * 未声明 → fallbackShow（数据源推断）。
 */
export function resolveRowActionCtrl(
  ctrl: RowActionCtrl | undefined,
  item: Row,
  fallbackShow: boolean,
): {
  show: boolean;
  disable: boolean;
  icon?: unknown;
  label?: string;
  title?: string;
  tone?: ActionTone;
  action?: (item: Row) => void;
  href?: string;
  confirm?: string;
} {
  if (ctrl === undefined) return { show: fallbackShow, disable: false };
  if (typeof ctrl === "boolean") return { show: ctrl, disable: false };
  const href = ctrl.href;
  const confirm = evalRowTitle(ctrl.confirm, item);
  return {
    show: evalRowFlag(ctrl.show, item, true),
    disable: evalRowFlag(ctrl.disable, item, false),
    icon: ctrl.icon,
    label: ctrl.label,
    title: evalRowTitle(ctrl.title, item),
    tone: ctrl.tone,
    action: ctrl.action,
    href: typeof href === "function" ? href(item) : href,
    ...(confirm !== undefined ? { confirm } : {}),
  };
}

/** Throw if any custom toolbar key lacks `action`. Call at mount / before render. */
export function assertToolbarConfig(
  cfg: PanelToolbarConfig | false | undefined,
): void {
  if (!cfg) return;
  for (const [key, val] of Object.entries(cfg)) {
    if (isToolbarBuiltin(key)) continue;
    if (
      typeof val === "object" && val !== null &&
      typeof val.action === "function"
    ) {
      continue;
    }
    throw new Error(
      uiViewText(
        `DataPanel toolbar 自定义 key "${key}" 需要提供 action()；实际得到 $\${`,
        `DataPanel toolbar 自訂 key "${key}" 需要提供 action()；實際得到 $\${`,
        `DataPanel toolbar custom key "${key}" requires action(); got $\${`,
      ) +
        `${
          val === null
            ? "null"
            : typeof val === "object"
            ? typeof (val as { action?: unknown }).action
            : typeof val
        }`,
    );
  }
}

/** Throw if any custom batch-bar key lacks `action`. */
export function assertBatchBarConfig(
  cfg: BatchBarConfig | false | undefined,
): void {
  if (!cfg) return;
  for (const [key, val] of Object.entries(cfg)) {
    if (isBatchBuiltin(key)) continue;
    if (
      typeof val === "object" && val !== null &&
      typeof val.action === "function"
    ) {
      continue;
    }
    throw new Error(
      uiViewText(
        `DataPanel batchBar 自定义 key "${key}" 需要提供 action()；实际得到 $\${`,
        `DataPanel batchBar 自訂 key "${key}" 需要提供 action()；實際得到 $\${`,
        `DataPanel batchBar custom key "${key}" requires action(); got $\${`,
      ) +
        `${
          val === null
            ? "null"
            : typeof val === "object"
            ? typeof (val as { action?: unknown }).action
            : typeof val
        }`,
    );
  }
}

/** Throw if any custom form／search footer key lacks `action`. */
export function assertFooterActionsConfig<Ctx = unknown>(
  cfg: FooterActionsConfig<Ctx> | undefined,
  builtinKeys: readonly string[],
  label: string,
): void {
  if (!cfg) return;
  const set = new Set(builtinKeys);
  for (const [key, val] of Object.entries(cfg)) {
    if (set.has(key)) continue;
    if (
      typeof val === "object" && val !== null &&
      typeof val.action === "function"
    ) {
      continue;
    }
    throw new Error(
      uiViewText(
        `${label} 自定义 key "${key}" 需要提供 action()；实际得到 $\${`,
        `${label} 自訂 key "${key}" 需要提供 action()；實際得到 $\${`,
        `${label} custom key "${key}" requires action(); got $\${`,
      ) +
        `${
          val === null
            ? "null"
            : typeof val === "object"
            ? typeof (val as { action?: unknown }).action
            : typeof val
        }`,
    );
  }
}

/** Throw if any custom `Column.actions` key lacks `action`. Call at mount / before render. */
export function assertRowActionsConfig(
  cfg: RowActionsConfig | undefined,
): void {
  if (!cfg) return;
  for (const [key, val] of Object.entries(cfg)) {
    if (isRowBuiltin(key) || key === "close") continue;
    if (val === false) continue;
    if (
      typeof val === "object" && val !== null &&
      (typeof val.action === "function" || val.href != null)
    ) {
      continue;
    }
    throw new Error(
      uiViewText(
        `DataPanel column.actions 自定义 key "${key}" 需要提供 action(row) 或 href；实际得到 $\${`,
        `DataPanel column.actions 自訂 key "${key}" 需要提供 action(row) 或 href；實際得到 $\${`,
        `DataPanel column.actions custom key "${key}" requires action(row) or href; got $\${`,
      ) +
        `${
          val === null
            ? "null"
            : typeof val === "object"
            ? typeof (val as { action?: unknown }).action
            : typeof val
        }`,
    );
  }
}

/** 表格行高密度 */
export type Density = "compact" | "comfortable" | "loose";

/**
 * 地址栏同步。默认（省略或 `true`）把分页／排序／搜索写入 URL。
 * `false` 关闭，避免同页多面板或抽屉抢参数。
 * `{ prefix }` 给参数加前缀（如 `"p1"` → `p1_page`、`p1_name`）。
 */
export type SyncUrl = boolean | { prefix?: string };

/** 导出格式 */
export type ExportFormat = "xlsx" | "csv" | "json" | "xml" | "html";

/** 导入格式（无 html） */
export type ImportFormat = "xlsx" | "csv" | "json" | "xml";

/** 界面语言 */
export type Locale = "zh-CN" | "zh-TW" | "en-US";

/** 可本地化文案；`{x}` 为占位符 */
export interface Messages {
  search: string;
  create: string;
  refresh: string;
  /** 工具栏刷新成功提示 */
  refreshed: string;
  print: string;
  import: string;
  export: string;
  columns: string;
  resetColumns: string;
  /** 行高／密度 */
  density: string;
  densityCompact: string;
  densityComfortable: string;
  densityLoose: string;
  /** 切换密度后的提示，{mode} 为当前档文案 */
  densitySet: string;
  enterFullscreen: string;
  exitFullscreen: string;
  copy: string;
  /** 已复制 {n} 行 */
  copyDone: string;
  /** 无选中时的提示 */
  copyEmpty: string;
  copyFailed: string;
  /** 列设置里「多选」列的显示名 */
  colSelect: string;
  /** 列设置里「序号」列的显示名 */
  colIndex: string;
  all: string;
  reset: string;
  searchSubmit: string;
  total: string;
  totalCount: string;
  range: string;
  rangeEmpty: string;
  perPage: string;
  jump: string;
  page: string;
  selected: string;
  batchDelete: string;
  clearSelection: string;
  deleteTitle: string;
  deleteAsk: string;
  deleteMany: string;
  batchConfirmTitle: string;
  partial: string;
  importDone: string;
  importBad: string;
  doubleClickToEdit: string;
  add: string;
  edit: string;
  view: string;
  delete: string;
  actions: string;
  confirm: string;
  /** 新建表单提交按钮（无行数据） */
  save: string;
  /** 编辑表单提交按钮（有行数据） */
  update: string;
  cancel: string;
  /** 查看详情弹窗页脚的「关闭」按钮 */
  close: string;
  saved: string;
  deleted: string;
  loading: string;
  empty: string;
  networkError: string;
  invalid: string;
  required: string;
  min: string;
  max: string;
  patternMismatch: string;
  yes: string;
  no: string;
  exportFailed: string;
  formatXlsx: string;
  formatCsv: string;
  formatJson: string;
  formatXml: string;
  formatHtml: string;
}
