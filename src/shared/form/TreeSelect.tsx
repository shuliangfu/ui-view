/** 树选择展示形态：`dropdown` 缩进浮层；`native` 单原生 select，选项文案为完整路径（移动触控） */
export type TreeSelectAppearance = "dropdown" | "native";

/**
 * TreeSelect 树选择（共享实现，桌面/移动由 `appearance` 区分）。
 *
 * **和 {@link Select} 的差别：**
 * - **Select**：`options` 已是**平铺**列表，每项一条 `{ value, label }`。
 * - **TreeSelect**：`options` 是**嵌套树**（`children`），适合接口直接返回部门树、类目树；组件负责展平，并在**下拉内用缩进 + 节点名**表现层级；**触发条**上仍显示完整路径（如 `研发 / 前端`），避免只显示「前端」时语义不清。
 *
 * 选中后对外 `value` 仍是节点 `value`（如 `fe`），`onChange` 与 Select 一样可用 `target.value`。
 */

import {
  createEffect,
  createSignal,
  type JSXRenderable,
  onCleanup,
  useContext,
} from "@dreamer/view";
import {
  bindFixedDropdownPanelWhenOpen,
  installInlineDropdownOutsideClickClose,
  pickInlineDropdownOption,
  syncInlineDropdownPanelVisibility,
} from "./inline-dropdown-outside-click.ts";
import {
  pickerPortalZClass,
  resolvePickerViewportAttach,
} from "./picker-portal-attach.ts";
import { ensurePickerPortalUtils } from "./picker-portal-load.ts";
import { twMerge } from "tailwind-merge";
import { IconChevronDown } from "../basic/icons/ChevronDown.tsx";
import {
  controlBlueFocusRing,
  controlErrorBorder,
  controlErrorFocusRing,
  nativeSelectSurface,
  pickerTriggerSurface,
} from "./input-focus-ring.ts";
import {
  resolveFormControlDisabled,
  resolveFormControlSize,
} from "./form-control-context.ts";
import { FieldClearSlot } from "./field-clear-button.tsx";
import { FormItemControlIdContext } from "./form-item-control-id.ts";
import { createOptionalValueState, type MaybeSignal } from "./maybe-signal.ts";
import type { SizeVariant } from "../types.ts";
import { autoFocusAttr, bindAutoFocusRef } from "./auto-focus.ts";
import { localizedDefaults } from "../../locale.ts";

export interface TreeSelectOption {
  value: string;
  label: string;
  children?: TreeSelectOption[];
}

/**
 * TreeSelect 内置文案。
 */
export interface TreeSelectMessages {
  /** 占位默认文案；与 {@link TreeSelectProps.placeholder} 同义，后者优先 */
  placeholder: string;
  /** 触发条 `aria-label` 的兜底文案（无选中、无 placeholder 时使用） */
  triggerFallback: string;
  /** 下拉列表 `aria-label` */
  listbox: string;
  /** 清除按钮 `aria-label` */
  clear: string;
  /** 搜索框占位 */
  searchPlaceholder: string;
  /** 无匹配选项 */
  noMatch: string;
  /** 加载中文案 */
  loading: string;
}

/** 默认中文文案 */
export const defaultTreeSelectMessages: TreeSelectMessages =
  /* @__PURE__ */ localizedDefaults({
    placeholder: "请选择",
    triggerFallback: "树形选择",
    listbox: "树形选项",
    clear: "清除",
    searchPlaceholder: "搜索",
    noMatch: "无匹配选项",
    loading: "加载中…",
  }, {
    placeholder: "Please select",
    triggerFallback: "Tree select",
    listbox: "Tree options",
    clear: "Clear",
    searchPlaceholder: "Search",
    noMatch: "No matching options",
    loading: "Loading…",
  }, {
    placeholder: "請選擇",
    triggerFallback: "樹形選擇",
    listbox: "樹形選項",
    clear: "清除",
    searchPlaceholder: "搜尋",
    noMatch: "無匹配選項",
    loading: "載入中…",
  });

export interface TreeSelectProps {
  options: TreeSelectOption[];
  /** 当前选中节点的 value；见 {@link MaybeSignal} */
  value?: MaybeSignal<string>;
  /** 错误状态；可与 FormItem / createForm bind 联用 */
  error?: boolean;
  size?: SizeVariant;
  disabled?: boolean;
  onChange?: (e: Event) => void;
  onBlur?: (e: Event) => void;
  placeholder?: string;
  class?: string;
  name?: string;
  id?: string;
  /**
   * 挂载后自动聚焦触发器或可输入框。会写出原生 `autofocus`，并在插入 DOM 时调用 `focus()`，
   * 以便动态出现的控件也能聚焦。
   */
  autoFocus?: boolean;
  /** 为 true 时隐藏聚焦激活态边框；默认 false 显示 ring */
  hideFocusRing?: boolean;
  /** `native` 时用原生 select + 大触控区，选项文案为展平后的完整路径 */
  appearance?: TreeSelectAppearance;
  /** 多语言/自定义文案；未传字段走 {@link defaultTreeSelectMessages} */
  messages?: Partial<TreeSelectMessages>;
  /** 有值时显示清除按钮 */
  allowClear?: boolean;
  /** 在浮层顶部显示搜索框，按路径或节点名过滤 */
  showSearch?: boolean;
  /** 加载中：触发器不可打开 */
  loading?: boolean;
  /**
   * 浮层挂载。默认 `anchored`（相对触发器 absolute）。
   * 位于 Modal 或其它会裁切的 overflow 祖先内时自动升级为视口 `fixed`，避免被底栏挡住。
   */
  panelAttach?: "anchored" | "viewport";
}

/** 展平后的每一项：下拉里用 nodeLabel + depth，触发条用 fullPath */
interface FlatTreeItem {
  value: string;
  nodeLabel: string;
  fullPath: string;
  depth: number;
}

/**
 * 前序展平树：记录深度供缩进，并生成完整路径供触发条与无障碍文案。
 *
 * @param opts - 当前层节点
 * @param ancestors - 祖先节点的展示名（不含当前节点）
 */
function flattenTreeSelectOptions(
  opts: TreeSelectOption[],
  ancestors: string[] = [],
): FlatTreeItem[] {
  const out: FlatTreeItem[] = [];
  const depth = ancestors.length;
  for (const o of opts) {
    const fullPath = ancestors.length > 0
      ? `${ancestors.join(" / ")} / ${o.label}`
      : o.label;
    out.push({
      value: o.value,
      nodeLabel: o.label,
      fullPath,
      depth,
    });
    if (o.children?.length) {
      out.push(
        ...flattenTreeSelectOptions(o.children, [...ancestors, o.label]),
      );
    }
  }
  return out;
}

const sizeClassesDropdown: Record<SizeVariant, string> = {
  xs: "px-2.5 py-1 text-xs rounded-md",
  sm: "px-3 py-1.5 text-sm rounded-md",
  md: "px-3 py-2 text-sm rounded-lg",
  lg: "px-4 py-2.5 text-base rounded-lg",
};

const sizeClassesNative: Record<SizeVariant, string> = {
  xs: "px-3 py-2 text-sm rounded-md min-h-[44px]",
  sm: "px-4 py-2.5 text-sm rounded-lg min-h-[44px]",
  md: "px-4 py-3 text-base rounded-lg min-h-[48px]",
  lg: "px-5 py-3.5 text-base rounded-lg min-h-[52px]",
};

/** 选项行：左右内边距由 depth 与内联 paddingLeft 控制（子层左侧递增缩进） */
const optionRowCls =
  "py-2 pr-3 text-sm text-left w-full cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed first:rounded-t-lg last:rounded-b-lg";

/** 与 Select / Dropdown 共用 Esc 关闭 */
const DROPDOWN_ESC_KEY = "__lastDropdownClose" as const;

/**
 * 原生单 select：展平树为 option，展示完整路径，适合移动端。
 *
 * @param props - 树选择 props（不含 appearance）
 */
function TreeSelectNativeBranch(props: Omit<TreeSelectProps, "appearance">) {
  const {
    options,
    size: sizeProp,
    onChange,
    onBlur,
    class: className,
    name,
    id,
    autoFocus = false,
    error = false,
    hideFocusRing = false,
    value,
    messages,
  } = props;
  const disabled = resolveFormControlDisabled(props.disabled);
  const selected = createOptionalValueState(value, "");
  const m = { ...defaultTreeSelectMessages, ...messages };
  const placeholder = props.placeholder ?? m.placeholder;
  const flat = flattenTreeSelectOptions(options);
  const size = resolveFormControlSize(sizeProp);
  const sizeCls = sizeClassesNative[size];
  const fromFormItem = useContext(FormItemControlIdContext);
  const resolvedId = id ?? fromFormItem;

  /**
   * 选中值变更：写回 Signal 并触发 `onChange`。
   *
   * @param e - change 事件
   */
  const handleChange = (e: Event) => {
    const v = (e.target as HTMLSelectElement).value;
    selected.commit(v);
    onChange?.(e);
  };

  return (
    <select
      ref={bindAutoFocusRef(undefined, autoFocus)}
      id={resolvedId}
      name={name}
      value={value}
      disabled={disabled}
      {...autoFocusAttr(autoFocus)}
      aria-invalid={error}
      class={twMerge(
        "w-full touch-manipulation",
        nativeSelectSurface,
        controlBlueFocusRing(!hideFocusRing && !error),
        error && controlErrorBorder,
        error && !hideFocusRing && controlErrorFocusRing(true),
        sizeCls,
        className,
      )}
      onChange={handleChange}
      onBlur={onBlur}
    >
      <option value="">{placeholder}</option>
      {flat.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.fullPath}
        </option>
      ))}
    </select>
  );
}

/**
 * 树形单选：内部展平 + 自绘下拉（与 Select 视觉与交互一致）。
 * 展开态订阅隔离方式同 {@link Select}，避免双层 thunk + `openState` 导致无法展开。
 */
function TreeSelectDropdownBranch(props: Omit<TreeSelectProps, "appearance">) {
  const {
    options,
    size: sizeProp,
    onChange,
    onBlur,
    class: className,
    name,
    id,
    autoFocus = false,
    error = false,
    hideFocusRing = false,
    value,
    messages,
    allowClear = false,
    showSearch = false,
    loading = false,
    panelAttach = "anchored",
  } = props;
  const disabled = resolveFormControlDisabled(props.disabled);
  const selected = createOptionalValueState(value, "");
  const m = { ...defaultTreeSelectMessages, ...messages };
  const placeholder = props.placeholder ?? m.placeholder;
  const size = resolveFormControlSize(sizeProp);
  const fromFormItem = useContext(FormItemControlIdContext);
  const resolvedId = id ?? fromFormItem;

  const openState = createSignal(false);
  const searchQuery = createSignal("");
  const sizeCls = sizeClassesDropdown[size];
  let rootEl: HTMLElement | null = null;
  let panelEl: HTMLElement | null = null;
  let listboxEl: HTMLElement | null = null;
  const triggerRef: { current: HTMLElement | null } = { current: null };
  const viewportPanel = createSignal(panelAttach === "viewport");
  const useViewportPanel = () =>
    resolvePickerViewportAttach(
      panelAttach === "viewport" || viewportPanel.value
        ? "viewport"
        : "anchored",
      triggerRef.current ?? rootEl,
    );
  const refreshViewportAttach = () => {
    viewportPanel.value = resolvePickerViewportAttach(
      panelAttach,
      triggerRef.current ?? rootEl,
    );
  };
  /** 展平结果仅随 props.options 变；在同步体中计算即可 */
  const flat = flattenTreeSelectOptions(options);

  const closePanel = () => {
    openState.value = false;
    searchQuery.value = "";
  };

  const scheduleClosePanel = () => {
    closePanel();
    queueMicrotask(() => {
      if (openState.value) {
        openState.value = false;
      }
    });
  };

  installInlineDropdownOutsideClickClose(
    () => openState.value,
    () => rootEl,
    closePanel,
  );

  syncInlineDropdownPanelVisibility(
    () => openState.value,
    () => panelEl,
  );

  bindFixedDropdownPanelWhenOpen(
    useViewportPanel,
    () => openState.value,
    () => listboxEl,
    triggerRef,
    closePanel,
  );

  createEffect(() => {
    if (!openState.value) return;
    const g = globalThis as unknown as Record<
      string,
      (() => void) | undefined
    >;
    g[DROPDOWN_ESC_KEY] = closePanel;
    onCleanup(() => {
      if (g[DROPDOWN_ESC_KEY] === closePanel) {
        delete g[DROPDOWN_ESC_KEY];
      }
    });
  });

  /**
   * 选中某项。同值重复调用（pointerdown + click）只派发一次 onChange。
   */
  const triggerChange = (newValue: string) => {
    const prev = selected.read();
    selected.commit(newValue);
    if (prev !== newValue) {
      const synthetic = { target: { value: newValue } } as unknown as Event;
      onChange?.(synthetic);
    }
    scheduleClosePanel();
  };

  return (
    <span
      ref={(el: HTMLElement | null) => {
        rootEl = el;
        if (el) refreshViewportAttach();
      }}
      class={twMerge("relative block w-full min-w-0", className)}
    >
      <input
        type="hidden"
        name={name}
        value={selected.bind}
      />
      <span class="relative block w-full">
        <button
          type="button"
          ref={(el: HTMLElement | null) => {
            triggerRef.current = el;
            const af = bindAutoFocusRef(undefined, autoFocus);
            if (typeof af === "function") af(el);
          }}
          id={resolvedId}
          disabled={disabled || loading}
          aria-busy={loading || undefined}
          aria-invalid={error}
          aria-haspopup="listbox"
          {...autoFocusAttr(autoFocus)}
          aria-expanded={() => openState.value}
          aria-label={() => {
            const rv = selected.read();
            const selectedOption = flat.find((o) => o.value === rv);
            const displayText = selectedOption?.fullPath ?? placeholder;
            return displayText || placeholder || m.triggerFallback;
          }}
          class={twMerge(
            "w-full min-w-0",
            pickerTriggerSurface,
            controlBlueFocusRing(!hideFocusRing && !error),
            error && controlErrorBorder,
            error && !hideFocusRing && controlErrorFocusRing(true),
            sizeCls,
          )}
          onBlur={onBlur}
          onClick={() => {
            if (disabled || loading) return;
            if (openState.value) {
              closePanel();
              return;
            }
            queueMicrotask(() => {
              void (async () => {
                if (disabled || loading || openState.value) return;
                refreshViewportAttach();
                // 视口模式先加载定位，再展开，避免 listbox 仍 visibility:hidden 时 aria-expanded 已是 true。
                if (useViewportPanel()) await ensurePickerPortalUtils();
                if (disabled || loading || openState.value) return;
                openState.value = true;
              })();
            });
          }}
        >
          <span
            class={() => {
              const rv = selected.read();
              const selectedOption = flat.find((o) => o.value === rv);
              return twMerge(
                "truncate min-w-0 text-left",
                selectedOption
                  ? "text-slate-900 dark:text-slate-100"
                  : "text-slate-400 dark:text-slate-500",
              );
            }}
          >
            {() => {
              const rv = selected.read();
              const selectedOption = flat.find((o) => o.value === rv);
              return selectedOption?.fullPath ?? placeholder;
            }}
          </span>
          <span
            class={() =>
              twMerge(
                "inline-flex shrink-0 text-slate-400 dark:text-slate-500 transition-transform",
                !loading && openState.value && "rotate-180",
              )}
          >
            {loading
              ? (
                <span
                  class="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
                  aria-hidden
                />
              )
              : <IconChevronDown size="sm" />}
          </span>
        </button>
        {allowClear && !disabled && (
          <FieldClearSlot
            class="absolute right-8 top-1/2 z-1 -translate-y-1/2"
            visible={() => Boolean(selected.read()) && !loading}
            label={m.clear}
            onClear={() => triggerChange("")}
          />
        )}
      </span>
      <div
        ref={(el: HTMLElement | null) => {
          panelEl = el;
        }}
        class="hidden"
        aria-hidden="true"
        data-ui-treeselect-panel=""
      >
        {() =>
          useViewportPanel() ? null : (
            <div
              class="fixed inset-0 z-40"
              aria-hidden="true"
              onClick={closePanel}
            />
          )}
        <div
          ref={(el: HTMLElement | null) => {
            listboxEl = el;
          }}
          role="listbox"
          aria-label={m.listbox}
          class={() =>
            twMerge(
              "max-h-60 overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-600 dark:bg-slate-800",
              useViewportPanel()
                ? twMerge("fixed", pickerPortalZClass)
                : "absolute z-50 top-full left-0 right-0 mt-1",
            )}
        >
          {showSearch && (
            <div
              class="sticky top-0 z-1 px-2 py-1 bg-white dark:bg-slate-800"
              onPointerDown={(e: Event) => e.stopPropagation()}
            >
              <input
                type="search"
                class="w-full rounded-md border border-slate-200 dark:border-slate-600 bg-transparent px-2 py-1 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                placeholder={m.searchPlaceholder}
                value={() => searchQuery.value}
                onInput={(e: Event) => {
                  searchQuery.value = (e.target as HTMLInputElement).value;
                }}
              />
            </div>
          )}
          <button
            type="button"
            role="option"
            aria-selected={() => (selected.read()) === ""}
            class={() =>
              twMerge(
                optionRowCls,
                "pl-3",
                (selected.read()) === "" &&
                  "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
              )}
            onPointerDown={(e: Event) => {
              pickInlineDropdownOption(e, () => triggerChange(""));
            }}
            onClick={() => triggerChange("")}
          >
            {placeholder}
          </button>
          {() => {
            const q = searchQuery.value.trim().toLowerCase();
            const filtered = q
              ? flat.filter((opt) =>
                opt.fullPath.toLowerCase().includes(q) ||
                opt.nodeLabel.toLowerCase().includes(q) ||
                opt.value.toLowerCase().includes(q)
              )
              : flat;
            if (filtered.length === 0) {
              return (
                <div class="px-3 py-2 text-sm text-slate-400 dark:text-slate-500">
                  {loading ? m.loading : m.noMatch}
                </div>
              );
            }
            return filtered.map((opt) => (
              <button
                type="button"
                key={opt.value}
                role="option"
                aria-selected={() => (selected.read()) === opt.value}
                aria-label={opt.fullPath}
                title={opt.fullPath}
                class={() =>
                  twMerge(
                    optionRowCls,
                    opt.depth === 0 && "pl-3",
                    (selected.read()) === opt.value &&
                      "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
                  )}
                style={opt.depth > 0
                  ? { paddingLeft: `${0.75 + opt.depth * 0.75}rem` }
                  : undefined}
                onPointerDown={(e: Event) => {
                  pickInlineDropdownOption(e, () => triggerChange(opt.value));
                }}
                onClick={() => triggerChange(opt.value)}
              >
                {opt.nodeLabel}
              </button>
            ));
          }}
        </div>
      </div>
    </span>
  );
}

/**
 * 树形单选：默认自绘下拉；`appearance="native"` 时为原生大触控 select。
 */
export function TreeSelect(props: TreeSelectProps): JSXRenderable {
  const { appearance = "dropdown", ...rest } = props;
  if (appearance === "native") {
    return TreeSelectNativeBranch(rest);
  }
  return TreeSelectDropdownBranch(rest);
}
