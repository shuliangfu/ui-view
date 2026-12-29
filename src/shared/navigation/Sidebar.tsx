/**
 * Sidebar 侧栏折叠菜单（View）。
 * 用于文档/后台：顶部可选「概览」链接、分组标题、可折叠的一级分类与二级链接；一级／二级均可选自定义 `icon`；手风琴、基于当前路径的 active 高亮。
 *
 * **为何不用 Signal 控制展开**：用 `button` + `createSignal` 时，只要在 `insert` 的任意 effect 里订阅了展开态，
 * 一次点击就会触发子树重插，整段 `aside` 在开发者工具里会像「整节点闪烁」；与是否把 `nav` 放进函数子无关（父链仍可能重跑）。
 * 一级分类改为原生 `<details>` + 相同 **`name`**：由浏览器做互斥展开，无框架级重渲染，二级链接仍在 `details` 内静态输出。
 *
 * **路径**：在组件函数体内同步调用 `getCurrentPath()`；dweb 客户端路由切换会重建布局树，侧栏会重新执行，高亮与 `open` 会与 URL 对齐。
 *
 * **窄屏适配**：传入 `drawerOpen`（与顶栏按钮共用 `Signal`）时，低于 {@link SidebarDrawerBreakpoint}（默认 max-md）隐藏固定侧栏，导航移入左侧 {@link Drawer}；
 * 大屏仍为固定 `aside`；抽屉内 `accordionGroupName` 与侧栏不同，避免两处 DOM 手风琴串线。文档站传 `xl`，使平板与移动端一样默认收起。
 */

import type { Signal } from "@dreamer/view";
import type { JSXRenderable } from "@dreamer/view";
import { twMerge } from "tailwind-merge";
import { Drawer } from "../feedback/Drawer.tsx";
import { Link } from "../basic/Link.tsx";
/** 按需：单文件图标，避免经 icons/mod 拉入全表 */
import { IconChevronRight } from "../basic/icons/ChevronRight.tsx";
import { localizedDefaults } from "../../locale.ts";

/** 二级子项：path、label、desc（展示为 "label — desc"），可选 icon */
export interface SidebarSubItem {
  path: string;
  label: string;
  desc: string;
  /** 自定义图标，显示在文案左侧；不传则只显示文字 */
  icon?: unknown;
}

/** 一级项：无 children 为单链接，有 children 为可折叠分组；均可自定义 icon */
export interface SidebarItem {
  path: string;
  label: string;
  /** 自定义图标，显示在文案左侧（分组项在展开箭头之后）；不传则只显示文字 */
  icon?: unknown;
  children?: ReadonlyArray<SidebarSubItem>;
}

/** 传入 `drawerOpen` 时收起固定侧栏的 Tailwind 断点。默认 `md`。 */
export type SidebarDrawerBreakpoint = "md" | "xl";

export interface SidebarProps {
  /** 顶部概览链接（如「组件概览」-> /desktop） */
  overview?: { path: string; label: string };
  /** 分组标题（如「组件」），不跳转 */
  sectionTitle?: string;
  /** 菜单项：有 children 的为折叠分组，无则为单链接 */
  items: ReadonlyArray<SidebarItem>;
  /** 获取当前路径用于 active 高亮，默认读 location.pathname 并去掉末尾斜杠 */
  getCurrentPath?: () => string;
  /** 根节点（aside）额外 class */
  class?: string;
  className?: string;
  /**
   * 有子菜单的一级项使用 `<details name={accordionGroupName}>` 互斥展开；
   * 同一页若会挂载多个 Sidebar，请传入不同字符串以免两组 details 互相牵连。
   */
  accordionGroupName?: string;
  /**
   * 与顶栏「菜单」等共用：为真时低于 {@link drawerBreakpoint} 将导航收入左侧 Drawer，
   * 固定侧栏仅在该断点及以上显示。
   */
  drawerOpen?: Signal<boolean>;
  /**
   * 传入 `drawerOpen` 时，低于该断点隐藏固定侧栏、改用左侧 Drawer。
   * 默认 `md`（768px）；文档站用 `xl`（1280px），使平板与移动端一样默认收起、可手动展开。
   */
  drawerBreakpoint?: SidebarDrawerBreakpoint;
  /** Drawer 标题；不传则用 `overview.label`，再无则「导航」 */
  drawerTitle?: string;
  /**
   * 抽屉内 details 的 `name`，须与 `accordionGroupName` 不同；
   * 默认在 `accordionGroupName` 后追加 `-drawer`。
   */
  drawerAccordionGroupName?: string;
  /** 多语言/自定义文案；未传字段走 {@link defaultSidebarMessages} */
  messages?: Partial<SidebarMessages>;
}

/** Sidebar 内置文案 */
export interface SidebarMessages {
  /** 导航 `aria-label` */
  navAriaLabel: string;
  /** 抽屉默认标题（无 `drawerTitle` 与 `overview.label` 时回退） */
  drawerTitleFallback: string;
}

/** 默认中文文案 */
export const defaultSidebarMessages: SidebarMessages =
  /* @__PURE__ */ localizedDefaults(
    {
      navAriaLabel: "侧栏导航",
      drawerTitleFallback: "导航",
    },
    { navAriaLabel: "Sidebar navigation", drawerTitleFallback: "Navigation" },
    {
      navAriaLabel: "側欄導航",
      drawerTitleFallback: "導航",
    },
  );

const defaultGetCurrentPath = (): string => {
  const loc = typeof globalThis.location !== "undefined"
    ? globalThis.location
    : null;
  const p = loc?.pathname ?? "/";
  return p.replace(/\/$/, "") || "/";
};

const linkBase =
  "block rounded-md py-2 pl-3 pr-3 text-sm transition-colors whitespace-nowrap ";
const linkNormal = linkBase +
  "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100 ";
/** active 仅保留字体颜色，无背景色 */
const linkActive = linkBase +
  "text-teal-700 dark:text-teal-300 font-medium ";
const overviewBase =
  "block rounded-md py-2 pl-3 pr-3 text-sm font-medium transition-colors ";
const overviewNormal = overviewBase +
  "text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-slate-100 ";
const overviewActive = overviewBase +
  "text-teal-700 dark:text-teal-300 ";
/** summary 本体用 block；flex 排布放在唯一子节点上，见下「summary 单子节点」注释 */
const categoryBtnNormal =
  "block w-full cursor-pointer list-none rounded-md py-1.5 pl-3 pr-3 text-left text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors [&::-webkit-details-marker]:hidden";
const categoryBtnActive =
  "block w-full cursor-pointer list-none rounded-md py-1.5 pl-3 pr-3 text-left text-sm font-medium text-teal-700 dark:text-teal-300 [&::-webkit-details-marker]:hidden";
/** 图标 + 文案的 flex 行（作为 summary 的唯一直接子元素） */
const summaryInnerRow = "flex w-full min-w-0 items-center gap-1";
/** 自定义菜单图标：固定 16px，继承当前文字色 */
const itemIconWrap =
  "inline-flex h-4 w-4 shrink-0 items-center justify-center [&_svg]:h-4 [&_svg]:w-4";

function SidebarMenuIcon(icon: unknown) {
  if (icon == null) return null;
  return (
    <span class={itemIconWrap} aria-hidden>
      {icon}
    </span>
  );
}

/** 叶子链接：有图标时改为横向排列 */
const leafLinkRow = "flex items-center gap-1.5";

/**
 * 侧栏与文档主区常用底纹（与 docs 根布局 `bg-slate-50 dark:bg-slate-950` 一致），
 * 固定 `aside` 与小屏 {@link Drawer} 共用，避免 Drawer 默认 `bg-white / dark:bg-slate-800` 与电脑端侧栏色差。
 */
const sidebarChromeBg = "bg-slate-50 dark:bg-slate-950";

/** 抽屉内导航：去块间距；左缘与列表对齐由 leafLink/summary 控制 */
const drawerNavExtras = {
  nav:
    "min-h-0 w-full flex-1 space-y-0 overflow-y-auto overscroll-y-contain py-0",
  overviewWrap:
    "mb-0 shrink-0 border-b border-slate-200 dark:border-slate-700/90",
  overviewLink: "rounded-none px-4 py-3",
  sectionTitle: "m-0 px-4 py-2",
  ul: "m-0 space-y-0 p-0 pl-0",
  summary: "rounded-none py-2 pl-4 pr-4",
  /** 二级项仅保留必要左缩进，不再加额外外边距 */
  subUl: "m-0 space-y-0 border-0 p-0 py-0 pl-4",
  leafLink: "rounded-none px-4 py-2.5",
} as const;

/** 导航树（不含 aside），供固定侧栏与抽屉内复用 */
function SidebarNavigation(props: {
  overview?: { path: string; label: string };
  sectionTitle?: string;
  items: ReadonlyArray<SidebarItem>;
  getCurrentPath: () => string;
  accordionGroupName: string;
  /** `drawer`：全宽铺满、无块级间距，用于小屏 {@link Drawer} */
  variant?: "default" | "drawer";
  /** 由 {@link Sidebar} 注入：合并后的 `aria-label` 文案 */
  navAriaLabel?: string;
}) {
  const {
    overview,
    sectionTitle,
    items,
    getCurrentPath,
    accordionGroupName,
    variant = "default",
    navAriaLabel = defaultSidebarMessages.navAriaLabel,
  } = props;

  const pathNorm = getCurrentPath();
  const norm = (p: string) => p.replace(/\/$/, "") || "/";

  const isActiveExact = (path: string) => pathNorm === norm(path);
  const isCategoryActive = (path: string) => {
    const base = norm(path);
    return pathNorm === base || pathNorm.startsWith(base + "/");
  };

  const d = variant === "drawer";

  return (
    <nav
      class={twMerge("space-y-3", d ? drawerNavExtras.nav : "")}
      aria-label={navAriaLabel}
    >
      {overview != null && (
        <div class={d ? drawerNavExtras.overviewWrap : "mb-4"}>
          <Link
            href={overview.path}
            class={twMerge(
              pathNorm === norm(overview.path)
                ? overviewActive
                : overviewNormal,
              d ? drawerNavExtras.overviewLink : "",
            )}
          >
            {overview.label}
          </Link>
        </div>
      )}
      {sectionTitle != null && (
        <p
          class={twMerge(
            "px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400",
            d ? drawerNavExtras.sectionTitle : "",
          )}
        >
          {sectionTitle}
        </p>
      )}
      <ul
        class={twMerge(
          "m-0 list-none space-y-1 p-0 pl-3",
          d ? drawerNavExtras.ul : "",
        )}
        role="list"
      >
        {items.map((item) => (
          <li key={item.path} class="min-w-0">
            {item.children != null && item.children.length > 0
              ? (
                /**
                 * `name` 相同的一组 details 在支持该特性的浏览器中互斥展开（手风琴）。
                 * 当前 URL 落在此分类下时设 `open`，否则不设置，保留用户在本页手动展开/收起的空间。
                 */
                <details
                  name={accordionGroupName}
                  class="group min-w-0"
                  open={isCategoryActive(item.path) ? true : undefined}
                >
                  {
                    /*
                     * summary 下须为唯一直接子节点：两个兄弟会走数组 insert，view 会插 display:contents 壳，
                     * 破坏原生 details/summary，浏览器会显示「详情」而非 item.label。
                     */
                  }
                  <summary
                    class={twMerge(
                      isCategoryActive(item.path)
                        ? categoryBtnActive
                        : categoryBtnNormal,
                      d ? drawerNavExtras.summary : "",
                    )}
                  >
                    <span class={summaryInnerRow}>
                      <span
                        class="shrink-0 w-4 h-4 flex items-center justify-center text-slate-500 transition-transform group-open:rotate-90 dark:text-slate-400"
                        aria-hidden
                      >
                        <IconChevronRight class="w-4 h-4" />
                      </span>
                      {SidebarMenuIcon(item.icon)}
                      <span class="min-w-0 truncate">{item.label}</span>
                    </span>
                  </summary>
                  <ul
                    class={twMerge(
                      "m-0 list-none space-y-0.5 p-0 pl-6 pt-0.5",
                      d ? drawerNavExtras.subUl : "",
                    )}
                    role="list"
                  >
                    {item.children.map((sub) => (
                      <li key={sub.path}>
                        <Link
                          href={sub.path}
                          class={twMerge(
                            isActiveExact(sub.path) ? linkActive : linkNormal,
                            leafLinkRow,
                            d ? drawerNavExtras.leafLink : "",
                          )}
                        >
                          {SidebarMenuIcon(sub.icon)}
                          <span class="min-w-0 truncate">
                            {sub.label} — {sub.desc}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </details>
              )
              : (
                <Link
                  href={item.path}
                  class={twMerge(
                    isActiveExact(item.path) ? linkActive : linkNormal,
                    leafLinkRow,
                    d ? drawerNavExtras.leafLink : "",
                  )}
                >
                  {SidebarMenuIcon(item.icon)}
                  <span class="min-w-0 truncate">{item.label}</span>
                </Link>
              )}
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * 抽屉布局类名必须是完整字面量，供 Tailwind 扫描；勿拼接断点前缀。
 * `md`：<768px 收起；`xl`：<1280px 收起（含平板）。
 */
const drawerLayoutByBreakpoint = {
  md: {
    shell:
      "relative h-full min-h-0 w-0 shrink-0 overflow-visible md:w-72 md:shrink-0",
    aside:
      "hidden h-full min-h-0 overflow-y-auto overscroll-y-contain md:block",
    drawerHost: "md:hidden",
  },
  xl: {
    shell:
      "relative h-full min-h-0 w-0 shrink-0 overflow-visible xl:w-72 xl:shrink-0",
    aside:
      "hidden h-full min-h-0 overflow-y-auto overscroll-y-contain xl:block",
    drawerHost: "xl:hidden",
  },
} as const;

export function resolveSidebarDrawerLayout(
  breakpoint: SidebarDrawerBreakpoint = "md",
): { shell: string; aside: string; drawerHost: string } {
  return drawerLayoutByBreakpoint[breakpoint];
}

/**
 * 侧栏：概览链接、分组标题、可折叠分类（details）与叶子链接；可选窄屏 Drawer。
 */
export function Sidebar(props: SidebarProps): JSXRenderable {
  const {
    overview,
    sectionTitle,
    items,
    getCurrentPath = defaultGetCurrentPath,
    class: classProp,
    className: classNameProp,
    accordionGroupName = "dreamer-ui-view-sidebar",
    drawerOpen,
    drawerTitle: drawerTitleProp,
    drawerAccordionGroupName,
    drawerBreakpoint = "md",
  } = props;
  /** 合并默认中文文案与外部传入 messages */
  const m: SidebarMessages = {
    ...defaultSidebarMessages,
    ...(props.messages ?? {}),
  };

  const asideClass = twMerge(
    sidebarChromeBg,
    "w-72 shrink-0 border-r border-slate-100 dark:border-slate-700 py-8 pl-6 pr-4",
    classProp ?? classNameProp,
  );

  const navShared = {
    overview,
    sectionTitle,
    items,
    getCurrentPath,
  };

  if (drawerOpen != null) {
    const layout = resolveSidebarDrawerLayout(drawerBreakpoint);
    const drawerTitle = drawerTitleProp ?? overview?.label ??
      m.drawerTitleFallback;
    const drawerGroup = drawerAccordionGroupName ??
      `${accordionGroupName}-drawer`;

    const closeDrawerOnLink = (ev: Event) => {
      const t = ev.target;
      if (t == null || typeof t !== "object") return;
      const el = t as HTMLElement;
      if (el.closest?.("a[href]")) {
        drawerOpen.value = false;
      }
    };

    return (
      <div class={layout.shell} data-sidebar-drawer={drawerBreakpoint}>
        {
          /*
           * 大屏固定侧栏；窄屏不占横向宽度（w-0），避免与正文并排挤压。
           */
        }
        <aside
          class={twMerge(
            asideClass,
            layout.aside,
          )}
        >
          <SidebarNavigation
            {...navShared}
            accordionGroupName={accordionGroupName}
            navAriaLabel={m.navAriaLabel}
          />
        </aside>
        {
          /*
           * 小屏：Drawer 挂在此节点（通常不占布局流宽度）；面板经 Portal 挂到 body。
           */
        }
        <div class={layout.drawerHost}>
          {
            /*
             * 宽度不超过固定侧栏的 18rem；手机上再按 `100vw - 8rem` 收一截，右侧留出遮罩与正文。
             * 平板若只用 `100vw - 8rem` 会铺得太宽。
             */
          }
          <Drawer
            open={drawerOpen}
            onClose={() => {
              drawerOpen.value = false;
            }}
            placement="left"
            width="min(18rem, calc(100vw - 8rem))"
            title={drawerTitle}
            destroyOnClose
            class={twMerge(
              "rounded-none border-0 shadow-none",
              sidebarChromeBg,
            )}
            titleBarClass="shrink-0 border-slate-200 px-3 py-3 dark:border-slate-700"
            contentClass="min-h-0 flex-1 overflow-hidden p-0"
          >
            <div
              class="flex min-h-0 max-h-full min-w-0 flex-1 flex-col bg-inherit"
              onClick={closeDrawerOnLink}
            >
              <SidebarNavigation
                {...navShared}
                accordionGroupName={drawerGroup}
                variant="drawer"
                navAriaLabel={m.navAriaLabel}
              />
            </div>
          </Drawer>
        </div>
      </div>
    );
  }

  return (
    <aside class={asideClass}>
      <SidebarNavigation
        {...navShared}
        accordionGroupName={accordionGroupName}
        navAriaLabel={m.navAriaLabel}
      />
    </aside>
  );
}
