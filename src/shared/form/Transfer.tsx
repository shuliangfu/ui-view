/**
 * Transfer 穿梭框（View，归类为表单组件）。
 * 双列选择；支持搜索、禁用项、方向。左右列表用原生 `select multiple`：单击只选一项，Ctrl／Command+单击多选，Ctrl／Command+A 全选当前列。选中后通过中间按钮穿梭。移动端两列仍上下排列，中间两个按钮左右并排并用上／下箭头；桌面端两列左右并排，按钮用左／右箭头。自定义 `render` 若返回非文本，则回退为标题。`dataSource` 项可设 `group`，同组以 `optgroup` 显示；搜索默认也匹配分组名。
 *
 * **避免整块重挂载：**
 * 1. 外层 `return ()` **不读取** `leftSearchRef` / `rightSearchRef`，也**不读取** `selectedKeysRef.value`，
 *    仅追踪 `targetKeys`（及 dataSource 等），否则每点选一项或每键入一字都会重建整棵 `div.transfer`（含中间箭头区），导致失焦。
 * 2. 左右列 + 中间箭头为**同级 JSX**（视口 ≥640px 时 flex 一行，移动端上下排列；中间按钮在移动端左右并排并用上／下箭头，桌面端上下排列并用左／右箭头），避免「两列各包一层 **函数子响应式插入**、中间是本征 div」时浏览器分段绘制。布局用视口媒体查询，不读宽度 signal，以免重挂载失焦。
 * 3. 列表区用 **JSX 函数子** `{() => …}` + `listVersion`（在 {@link Transfer} 顶层 `createSignal`，勿在列函数内新建）作刷新节拍；
 *    搜索文案只用传入的 `searchRef`（与 {@link Transfer} 同源），列内**禁止** `createSignal` 否则父级 getter 重跑会新建信号、输入框重挂载失焦。
 *    `onSearch` 用 `queueMicrotask` 推迟。
 */

import {
  createSignal,
  getDocument,
  type JSXRenderable,
  type Signal,
  useContext,
} from "@dreamer/view";
import { readSignalValue, writeSignalValue } from "../safe-signal.ts";
import { twMerge } from "tailwind-merge";
import type { SizeVariant } from "../types.ts";
import {
  resolveFormControlDisabled,
  resolveFormControlSize,
} from "./form-control-context.ts";
import { FormItemControlIdContext } from "./form-item-control-id.ts";
import { controlErrorBorder } from "./input-focus-ring.ts";
import { createOptionalValueState, type MaybeSignal } from "./maybe-signal.ts";
import {
  resolveListBoxStyle,
  type TransferListBoxStyle,
} from "./transfer-list-style.ts";
import { localizedDefaults } from "../../locale.ts";

export interface TransferItem {
  /** 唯一 key */
  key: string;
  /** 标题 */
  title: string | unknown;
  /** 是否禁用 */
  disabled?: boolean;
  /** 分组名；相同值的项在列表里归入同一个 `optgroup` */
  group?: string;
}

/**
 * Transfer 内置文案。
 */
export interface TransferMessages {
  /** 左侧标题默认文案；与 {@link TransferProps.titles}[0] 同义，后者优先 */
  sourceTitle: string;
  /** 右侧标题默认文案；与 {@link TransferProps.titles}[1] 同义，后者优先 */
  targetTitle: string;
  /** 搜索框默认占位；与 {@link TransferProps.searchPlaceholder} 同义，后者优先 */
  searchPlaceholder: string;
  /** 列表底部「N 项」文案，参数为过滤后总数 */
  count: (n: number) => string;
  /** 列表底部「，已选 N」文案，参数为已选数；要求开头自带分隔符 */
  selectedSuffix: (n: number) => string;
  /** 中间向右移动按钮 `aria-label` */
  moveRight: string;
  /** 中间向左移动按钮 `aria-label` */
  moveLeft: string;
}

/** 默认中文文案 */
export const defaultTransferMessages: TransferMessages =
  /* @__PURE__ */ localizedDefaults({
    sourceTitle: "源列表",
    targetTitle: "目标列表",
    searchPlaceholder: "搜索",
    count: (n) => `${n} 项`,
    selectedSuffix: (n) => `，已选 ${n}`,
    moveRight: "右移",
    moveLeft: "左移",
  }, {
    sourceTitle: "Source",
    targetTitle: "Target",
    searchPlaceholder: "Search",
    count: (n) => `${n} items`,
    selectedSuffix: (n) => `, ${n} selected`,
    moveRight: "Move right",
    moveLeft: "Move left",
  }, {
    sourceTitle: "源列表",
    targetTitle: "目標列表",
    searchPlaceholder: "搜尋",
    count: (n) => `${n} 項`,
    selectedSuffix: (n) => `，已選 ${n}`,
    moveRight: "右移",
    moveLeft: "左移",
  });

export interface TransferProps {
  /** 控件尺寸，与 Input 相同；也可由外层 Form 的 size 注入 */
  size?: SizeVariant;
  /** 数据源 */
  dataSource: TransferItem[];
  /** 右侧（已选）key 列表（受控）；见 {@link MaybeSignal} */
  targetKeys: MaybeSignal<string[]>;
  /** 变更回调（targetKeys 更新后） */
  onChange?: (targetKeys: string[]) => void;
  /** 左侧标题 */
  titles?: [string, string];
  /** 是否显示搜索框 */
  showSearch?: boolean;
  /** 搜索框占位 */
  searchPlaceholder?: [string, string];
  /**
   * 可选：左右列搜索框的**初始**文案（仅在组件实例首次创建时生效）。
   * 勿与「每键更新」的受控 state 绑定，否则父级重绘会重建整块 DOM 导致输入失焦。
   */
  searchValue?: [string, string];
  /** 搜索输入回调（用户输入时通知父级，不参与受控绑定） */
  onSearch?: (direction: "left" | "right", value: string) => void;
  /** 自定义筛选（不传则按 title 字符串包含过滤） */
  filterOption?: (inputValue: string, item: TransferItem) => boolean;
  /** 自定义列表项渲染 */
  render?: (item: TransferItem) => unknown;
  /**
   * 列表样式。
   * `width` 为列宽基准（窄容器内可收缩），
   * `height` / `minHeight` / `maxHeight` 为整列高度（含标题、搜索和计数；像素数字或 CSS 值），
   * 与顶层同名参数同时存在时，顶层优先；`height` 默认 200，
   * `itemHeight` 为每一项的行高（像素）；不传时按 `size` 使用默认行高。
   */
  listStyle?: {
    width?: number;
    height?: number | string;
    minHeight?: number | string;
    maxHeight?: number | string;
    itemHeight?: number;
  };
  /** 整列高度（含标题、搜索和计数；像素数字）；优先于 listStyle.height，默认 200。CSS 值请写在 listStyle.height */
  height?: number;
  /** 整列最小高度（像素数字）；优先于 listStyle.minHeight。CSS 值请写在 listStyle.minHeight */
  minHeight?: number;
  /** 整列最大高度（像素数字）；优先于 listStyle.maxHeight。CSS 值请写在 listStyle.maxHeight */
  maxHeight?: number;
  /** 是否禁用 */
  disabled?: boolean;
  /** 错误状态（外框红边）；可与 FormItem / createForm bindTargetKeys 联用 */
  error?: boolean;
  /** 控件 id（label for）；未传时取 FormItemControlIdContext */
  id?: string;
  /** 额外 class */
  class?: string;
  /** 多语言/自定义文案；未传字段走 {@link defaultTransferMessages} */
  messages?: Partial<TransferMessages>;
}

/**
 * 按关键词筛选穿梭项（默认匹配 title 子串，忽略大小写）。
 */
function filterTransferItems(
  items: TransferItem[],
  q: string,
  filterOption?: (inputValue: string, item: TransferItem) => boolean,
): TransferItem[] {
  if (!q.trim()) return items;
  const fn = filterOption ??
    ((input: string, item: TransferItem) => {
      const needle = input.toLowerCase();
      return String(item.title).toLowerCase().includes(needle) ||
        (item.group != null && item.group.toLowerCase().includes(needle));
    });
  return items.filter((i) => fn(q, i));
}

/** 按 `group` 保序分组；无分组的项排在前面，不包 `optgroup`。 */
export function groupTransferItems(
  items: TransferItem[],
): Array<{ group?: string; items: TransferItem[] }> {
  const ungrouped: TransferItem[] = [];
  const map = new Map<string, TransferItem[]>();
  const order: string[] = [];
  for (const item of items) {
    const name = item.group?.trim();
    if (!name) {
      ungrouped.push(item);
      continue;
    }
    let list = map.get(name);
    if (!list) {
      list = [];
      map.set(name, list);
      order.push(name);
    }
    list.push(item);
  }
  const out: Array<{ group?: string; items: TransferItem[] }> = [];
  if (ungrouped.length) out.push({ items: ungrouped });
  for (const group of order) out.push({ group, items: map.get(group)! });
  return out;
}

/** Option label for the native select: prefer a string `render` result, else title. */
function transferOptionLabel(
  item: TransferItem,
  render?: (item: TransferItem) => unknown,
): string {
  if (render) {
    const out = render(item);
    if (typeof out === "string" || typeof out === "number") return String(out);
  }
  if (typeof item.title === "string" || typeof item.title === "number") {
    return String(item.title);
  }
  return String(item.key);
}

const transferListShellCls =
  "border border-slate-200 dark:border-slate-600 rounded-lg overflow-hidden flex flex-col bg-slate-100 shadow-inner dark:bg-slate-900/70 dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)]";

const transferTitleCls: Record<SizeVariant, string> = {
  xs: "px-2 py-1 text-xs",
  sm: "px-2.5 py-1.5 text-sm",
  md: "px-3 py-2 text-sm",
  lg: "px-3 py-2.5 text-base",
};
const transferSearchCls: Record<SizeVariant, string> = {
  xs: "px-2 py-0.5 text-xs",
  sm: "px-2 py-1 text-sm",
  md: "px-2 py-1 text-sm",
  lg: "px-2.5 py-1.5 text-base",
};
const transferItemCls: Record<SizeVariant, string> = {
  xs: "px-1.5 py-1 text-xs",
  sm: "px-2 py-1 text-sm",
  md: "px-2 py-1.5 text-sm",
  lg: "px-2.5 py-2 text-base",
};
const transferBtnCls: Record<SizeVariant, string> = {
  xs: "px-1.5 py-0.5 text-xs",
  sm: "px-2 py-1 text-sm",
  md: "px-2 py-1 text-sm",
  lg: "px-2.5 py-1.5 text-base",
};

const TRANSFER_ACTIONS_STYLE_ID = "dreamer-ui-view-transfer-actions";
const TRANSFER_ACTIONS_CSS =
  ".transfer-actions .transfer-icon-mobile{display:none}" +
  ".transfer-actions .transfer-icon-desktop{display:inline}" +
  "@media (max-width:639px){" +
  ".transfer-actions{flex-direction:row}" +
  ".transfer-actions .transfer-icon-mobile{display:inline}" +
  ".transfer-actions .transfer-icon-desktop{display:none}" +
  "}";

function ensureTransferActionsStyle(): void {
  const doc = getDocument() as Document | null;
  if (!doc?.head || doc.getElementById(TRANSFER_ACTIONS_STYLE_ID)) return;
  const el = doc.createElement("style");
  el.id = TRANSFER_ACTIONS_STYLE_ID;
  el.textContent = TRANSFER_ACTIONS_CSS;
  doc.head.appendChild(el);
}

const defaultItemHeight: Record<SizeVariant, number> = {
  xs: 16,
  sm: 18,
  md: 18,
  lg: 20,
};

const optionFontSize: Record<SizeVariant, number> = {
  xs: 12,
  sm: 14,
  md: 14,
  lg: 16,
};

/** Resolve option row height in px; `listStyle.itemHeight` wins when positive. */
function resolveItemHeight(
  listStyle: { itemHeight?: number },
  size: SizeVariant,
): number {
  const n = listStyle.itemHeight;
  if (typeof n === "number" && Number.isFinite(n) && n > 0) return n;
  return defaultItemHeight[size];
}

/** 穿梭列参数 */
type TransferColumnProps = {
  title: string;
  items: TransferItem[] | (() => TransferItem[]);
  searchPlaceholder: string;
  showSearch: boolean;
  searchRef: Signal<string>;
  /** 与 {@link searchRef} 配套：仅在输入时自增，驱动列表函数子重算，须在 Transfer 顶层创建 */
  listVersion: Signal<number>;
  selectedKeysRef: Signal<string[]>;
  filterOption?: (inputValue: string, item: TransferItem) => boolean;
  onSearch?: (value: string) => void;
  render?: (item: TransferItem) => unknown;
  listStyle: {
    width?: number;
    height?: number | string;
    minHeight?: number | string;
    maxHeight?: number | string;
    itemHeight?: number;
  };
  listBoxStyle: TransferListBoxStyle;
  onTransfer: (keys: string[]) => void;
  disabled?: boolean;
  /** 列底部「N 项」格式化函数 */
  countFormatter: (n: number) => string;
  /** 列底部「，已选 N」格式化函数 */
  selectedSuffixFormatter: (n: number) => string;
  size: SizeVariant;
};

/**
 * 单列：标题、可选搜索、列表+页脚由 **函数子响应式插入** 注入，避免在外层 getter 订阅搜索文案。
 */
function TransferColumn(props: TransferColumnProps) {
  const {
    title,
    items,
    searchPlaceholder,
    showSearch,
    searchRef,
    listVersion,
    selectedKeysRef,
    filterOption,
    onSearch,
    render,
    listStyle,
    listBoxStyle,
    onTransfer,
    countFormatter,
    selectedSuffixFormatter,
    size,
  } = props;
  const disabled = resolveFormControlDisabled(props.disabled);
  const getItems = () => typeof items === "function" ? items() : items;

  // 搜索框绑定上层 searchRef（非列内 createSignal），父级 getter 重跑时仍为同一信号，避免输入框重挂载失焦。
  const applySelectChange = (select: HTMLSelectElement) => {
    const visible = new Set(
      filterTransferItems(
        getItems(),
        readSignalValue(searchRef) ?? "",
        filterOption,
      ).map((item) => item.key),
    );
    const hiddenSelected = (readSignalValue(selectedKeysRef) ?? [])
      .filter((key) => !visible.has(key));
    const fromSelect = [...select.selectedOptions].map((opt) => opt.value);
    writeSignalValue(selectedKeysRef, [...hiddenSelected, ...fromSelect]);
  };

  return (
    <div
      class={twMerge(transferListShellCls, "min-w-0 flex-1")}
      style={{
        flex: `1 1 ${listStyle.width ?? 200}px`,
        width: "auto",
        minWidth: 0,
        ...listBoxStyle,
      }}
      data-transfer-disabled={disabled ? "true" : undefined}
    >
      <div
        class={twMerge(
          "border-b border-slate-200 dark:border-slate-600 font-medium text-slate-700 dark:text-slate-300",
          transferTitleCls[size],
        )}
      >
        {title}
      </div>
      {showSearch && (
        <input
          type="text"
          role="searchbox"
          autocomplete="off"
          class={twMerge(
            "m-2 border border-slate-300 dark:border-slate-600 rounded bg-slate-100 shadow-inner dark:bg-slate-900/70 dark:shadow-[inset_0_2px_5px_rgb(0_0_0_/_0.55),inset_0_-1px_0_rgb(255_255_255_/_0.06)] w-[calc(100%-1rem)]",
            transferSearchCls[size],
          )}
          placeholder={searchPlaceholder}
          value={() => readSignalValue(searchRef) ?? ""}
          onInput={(e: Event) => {
            const v = (e.target as HTMLInputElement).value;
            writeSignalValue(searchRef, v);
            writeSignalValue(listVersion, readSignalValue(listVersion) + 1);
            if (onSearch != null) {
              queueMicrotask(() => onSearch(v));
            }
          }}
        />
      )}
      <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
        <select
          multiple
          disabled={disabled}
          aria-label={title}
          class={twMerge(
            "h-full min-h-0 w-full flex-1 m-0 border-0 bg-transparent text-slate-800 dark:text-slate-100 outline-none cursor-default dark:[color-scheme:dark] focus:ring-1 focus:ring-inset focus:ring-sky-300/45 dark:focus:ring-sky-400/30",
            transferItemCls[size],
          )}
          style={{ height: "100%", minHeight: 0, boxSizing: "border-box" }}
          onChange={(event: Event) => {
            applySelectChange(event.currentTarget as HTMLSelectElement);
          }}
          onDblClick={(event: Event) => {
            if (disabled) return;
            const select = event.currentTarget as HTMLSelectElement;
            const keys = [...select.selectedOptions]
              .filter((opt) => !opt.disabled)
              .map((opt) => opt.value);
            if (keys.length > 0) onTransfer(keys);
          }}
        >
          {() => {
            readSignalValue(listVersion);
            const filtered = filterTransferItems(
              getItems(),
              readSignalValue(searchRef) ?? "",
              filterOption,
            );
            const selectedKeys = readSignalValue(selectedKeysRef) ?? [];
            const itemHeight = resolveItemHeight(listStyle, size);
            const fontSize = optionFontSize[size];
            const pad = Math.max(0, (itemHeight - fontSize) / 2);
            const optionStyle = {
              boxSizing: "border-box",
              fontSize,
              lineHeight: `${fontSize}px`,
              paddingTop: pad,
              paddingBottom: pad,
              verticalAlign: "middle",
            };
            return groupTransferItems(filtered).flatMap((block) => {
              const options = block.items.map((item) => (
                <option
                  key={item.key}
                  value={item.key}
                  disabled={item.disabled || disabled}
                  selected={selectedKeys.includes(item.key)}
                  style={optionStyle}
                >
                  {transferOptionLabel(item, render)}
                </option>
              ));
              if (!block.group) return options;
              return [
                <optgroup key={block.group} label={block.group}>
                  {options}
                </optgroup>,
              ];
            });
          }}
        </select>
        {() => {
          readSignalValue(listVersion);
          const filtered = filterTransferItems(
            getItems(),
            readSignalValue(searchRef) ?? "",
            filterOption,
          );
          const selectedKeys = readSignalValue(selectedKeysRef) ?? [];
          return (
            <div class="px-2 py-1 text-xs text-slate-500 dark:text-slate-400">
              {countFormatter(filtered.length)}
              {selectedKeys.length > 0 &&
                selectedSuffixFormatter(selectedKeys.length)}
            </div>
          );
        }}
      </div>
    </div>
  );
}

export function Transfer(props: TransferProps): JSXRenderable {
  const {
    dataSource,
    targetKeys,
    onChange,
    showSearch = false,
    searchValue,
    onSearch,
    filterOption,
    render,
    listStyle = { width: 200, height: 200 },
    height,
    minHeight,
    maxHeight,
    error = false,
    id,
    class: className,
    messages,
  } = props;
  const disabled = resolveFormControlDisabled(props.disabled);
  const selected = createOptionalValueState(targetKeys, [] as string[]);
  const size = resolveFormControlSize(props.size);
  const listBoxStyle = resolveListBoxStyle(listStyle, {
    height,
    minHeight,
    maxHeight,
  });
  const fromFormItem = useContext(FormItemControlIdContext);
  const resolvedId = id ?? fromFormItem;
  const m = { ...defaultTransferMessages, ...messages };
  const titles: [string, string] = props.titles ??
    [m.sourceTitle, m.targetTitle];
  const searchPlaceholder: [string, string] = props.searchPlaceholder ??
    [m.searchPlaceholder, m.searchPlaceholder];

  const leftSearchRef = createSignal(searchValue?.[0] ?? "");
  const rightSearchRef = createSignal(searchValue?.[1] ?? "");
  /** 左右列表过滤区刷新节拍；必须在 Transfer 内只创建一次，不可放在 TransferColumn 内 */
  const leftListVersion = createSignal(0);
  const rightListVersion = createSignal(0);
  const leftSelectedKeysRef = createSignal<string[]>([]);
  const rightSelectedKeysRef = createSignal<string[]>([]);

  const getTargetKeys = () => selected.read();

  const moveToRight = (keys: string[]) => {
    if (keys.length === 0) return;
    const current = getTargetKeys();
    const next = [...new Set([...current, ...keys])];
    selected.commit(next);
    onChange?.(next);
    writeSignalValue(leftSelectedKeysRef, []);
  };

  const moveToLeft = (keys: string[]) => {
    if (keys.length === 0) return;
    const current = getTargetKeys();
    const next = current.filter((k) => !keys.includes(k));
    selected.commit(next);
    onChange?.(next);
    writeSignalValue(rightSelectedKeysRef, []);
  };

  const btnCls = twMerge(
    "border border-slate-300 dark:border-slate-600 rounded hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed",
    transferBtnCls[size],
  );

  return () => {
    if (getDocument() == null) {
      return <span class="hidden" aria-hidden="true" />;
    }
    ensureTransferActionsStyle();

    // Read selection only in the columns' local render effects, not this parent
    // getter: otherwise an enclosing Form subscribes and remounts all its children.
    const leftItems = () => {
      const targetSet = new Set(getTargetKeys());
      return dataSource.filter((i) => !targetSet.has(i.key));
    };
    const rightItems = () => {
      const targetSet = new Set(getTargetKeys());
      return dataSource.filter((i) => targetSet.has(i.key));
    };

    return (
      <div class="w-full min-w-0 max-w-full">
        <div
          id={resolvedId}
          class={twMerge(
            "transfer flex w-full max-w-full min-w-0 items-stretch gap-2 rounded-lg",
            "flex-col sm:flex-row sm:gap-4",
            disabled && "opacity-60 pointer-events-none",
            error &&
              twMerge(
                "p-1 ring-1 ring-red-500 dark:ring-red-500",
                controlErrorBorder,
              ),
            className,
          )}
          aria-invalid={error}
        >
          <TransferColumn
            title={titles[0]}
            items={leftItems}
            searchPlaceholder={searchPlaceholder[0]}
            showSearch={showSearch}
            searchRef={leftSearchRef}
            listVersion={leftListVersion}
            selectedKeysRef={leftSelectedKeysRef}
            filterOption={filterOption}
            onSearch={(v) => onSearch?.("left", v)}
            render={render}
            listStyle={listStyle}
            listBoxStyle={listBoxStyle}
            size={size}
            onTransfer={(keys) => moveToRight(keys)}
            disabled={disabled}
            countFormatter={m.count}
            selectedSuffixFormatter={m.selectedSuffix}
          />
          <div class="transfer-actions flex shrink-0 flex-col items-center justify-center gap-1 md:gap-2">
            <button
              type="button"
              class={btnCls}
              disabled={disabled}
              aria-label={m.moveRight}
              onClick={() => {
                {
                  const selected = readSignalValue(leftSelectedKeysRef) ?? [];
                  moveToRight(
                    selected.length > 0 ? selected : filterTransferItems(
                      leftItems(),
                      readSignalValue(leftSearchRef) ?? "",
                      filterOption,
                    )
                      .filter((i) => !i.disabled)
                      .map((i) => i.key),
                  );
                }
              }}
            >
              <span class="transfer-icon-mobile" aria-hidden="true">↓</span>
              <span class="transfer-icon-desktop" aria-hidden="true">→</span>
            </button>
            <button
              type="button"
              class={btnCls}
              disabled={disabled}
              aria-label={m.moveLeft}
              onClick={() => {
                {
                  const selected = readSignalValue(rightSelectedKeysRef) ?? [];
                  moveToLeft(
                    selected.length > 0 ? selected : filterTransferItems(
                      rightItems(),
                      readSignalValue(rightSearchRef) ?? "",
                      filterOption,
                    )
                      .filter((i) => !i.disabled)
                      .map((i) => i.key),
                  );
                }
              }}
            >
              <span class="transfer-icon-mobile" aria-hidden="true">↑</span>
              <span class="transfer-icon-desktop" aria-hidden="true">←</span>
            </button>
          </div>
          <TransferColumn
            title={titles[1]}
            items={rightItems}
            searchPlaceholder={searchPlaceholder[1]}
            showSearch={showSearch}
            searchRef={rightSearchRef}
            listVersion={rightListVersion}
            selectedKeysRef={rightSelectedKeysRef}
            filterOption={filterOption}
            onSearch={(v) => onSearch?.("right", v)}
            render={render}
            listStyle={listStyle}
            listBoxStyle={listBoxStyle}
            size={size}
            onTransfer={(keys) => moveToLeft(keys)}
            disabled={disabled}
            countFormatter={m.count}
            selectedSuffixFormatter={m.selectedSuffix}
          />
        </div>
      </div>
    );
  };
}
