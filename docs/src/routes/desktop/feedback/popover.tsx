/**
 * Popover 组件文档页（标准文档结构：概述、引入、示例、API）
 * 路由: /desktop/feedback/popover
 */

import { Paragraph, Title } from "@dreamer/ui-view/basic";

import { CodeBlock } from "@dreamer/ui-view/data-display";

import { Popover } from "@dreamer/ui-view/feedback";
import { DOCS_DEMO_CODE_MAX_HEIGHT } from "../../../components/DocsDemo.tsx";

/** API 属性行类型 */
interface ApiRow {
  name: string;
  type: string;
  default: string;
  description: string;
}

const POPOVER_API: ApiRow[] = [
  {
    name: "title",
    type: "string | null",
    default: "-",
    description: "面板标题（可选）",
  },
  {
    name: "content",
    type: "string | unknown",
    default: "-",
    description: "面板内容",
  },
  {
    name: "placement",
    type: "auto | top | right | bottom | left | …",
    default: "top",
    description:
      "气泡位置。auto 优选上方。写死方位也是优选方向：该侧被浏览器视口或裁切容器挡住时改到相反方向（上挡→下、右挡→左），箭头跟随实际方位。",
  },
  { name: "children", type: "unknown", default: "-", description: "触发元素" },
  {
    name: "trigger",
    type: '"hover" | "click"',
    default: "hover",
    description:
      "触发方式。hover 为悬停显示；click 为点击开关，再次点击、点击外部或按 Escape 关闭。",
  },
  {
    name: "open",
    type: "boolean | Signal<boolean> | (() => boolean)",
    default: "-",
    description:
      "受控展开。不传则内部维护。请传 signal 或 getter，不要传 sig.value 快照。",
  },
  {
    name: "onOpenChange",
    type: "(open: boolean) => void",
    default: "-",
    description: "打开或关闭时回调；受控时须在此写回 open",
  },
  {
    name: "disabled",
    type: "boolean | (() => boolean)",
    default: "false",
    description: "为 true 时不响应触发并收起面板；可传 getter",
  },
  {
    name: "hoverOpenDelay",
    type: "number",
    default: "0",
    description: "trigger 为 hover 时，进入触发区后多少 ms 再显示",
  },
  {
    name: "hoverCloseDelay",
    type: "number",
    default: "100",
    description: "trigger 为 hover 时，离开触发或浮层后多少 ms 再收起",
  },
  {
    name: "arrow",
    type: "boolean",
    default: "true",
    description: "是否显示箭头",
  },
  { name: "class", type: "string", default: "-", description: "包装器 class" },
  {
    name: "overlayClass",
    type: "string",
    default: "-",
    description: "面板容器 class",
  },
];

const importCode = `import { Popover } from "@dreamer/ui-view/feedback";

<Popover
  title="标题"
  content="面板内容"
  placement="top"
>
  <span>悬停我</span>
</Popover>`;

const exampleWithTitle = `<Popover
  title="标题"
  content="这里是面板内容，可放置简短说明或操作链接。"
  placement="top"
>
  <span>带标题 Top</span>
</Popover>`;

const exampleNoTitle = `<Popover
  content="无标题的纯内容面板"
  placement="bottom"
>
  <span>无标题 Bottom</span>
</Popover>`;

const exampleNoArrow = `<Popover
  content="不显示箭头"
  placement="top"
  arrow={false}
>
  <span>无箭头</span>
</Popover>`;

const exampleClick = `<Popover
  title="说明"
  content="点击触发器打开，再点一次或点外部关闭。"
  placement="top"
  trigger="click"
>
  <button type="button">点击我</button>
</Popover>`;

const exampleAuto = `<div class="flex justify-end">
  <Popover
    title="贴边翻转"
    content="优先上方，空间不足时选择其它方位，箭头跟随实际方位"
    placement="auto"
  >
    <span>靠右悬停</span>
  </Popover>
</div>`;

/** 路由元数据：浏览器 <title> / SEO（dweb resolveMetadata） */
export const metadata = {
  title: "Popover 弹出面板 · ui-view",
};

export default function FeedbackPopover() {
  return (
    <div class="space-y-10">
      <section>
        <Title level={1}>Popover 弹出面板</Title>
        <Paragraph class="mt-2">
          弹出面板：默认悬停触发，也可 trigger=&quot;click&quot;
          点击开关；支持受控 open / onOpenChange 与 disabled；带标题与内容；支持
          placement（含 auto 贴边翻转）、箭头。使用 Tailwind v4，支持 light/dark
          主题。
        </Paragraph>
      </section>

      <section class="space-y-3">
        <Title level={2}>引入</Title>
        <CodeBlock
          title="代码示例"
          code={importCode}
          language="tsx"
          showLineNumbers
          wrapLongLines
          maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
        />
      </section>

      <section class="space-y-8">
        <Title level={2}>示例</Title>

        <div class="space-y-4">
          <Title level={3}>带标题与四向位置</Title>
          <div class="flex flex-wrap gap-6 pt-4">
            <Popover
              title="标题"
              content="这里是面板内容，可放置简短说明或操作链接。"
              placement="top"
            >
              <span class="px-3 py-1.5 rounded bg-slate-200 dark:bg-slate-600 cursor-default">
                带标题 Top
              </span>
            </Popover>
            <Popover
              content="无标题的纯内容面板"
              placement="bottom"
            >
              <span class="px-3 py-1.5 rounded bg-slate-200 dark:bg-slate-600 cursor-default">
                无标题 Bottom
              </span>
            </Popover>
            <Popover
              title="左侧"
              content="placement=left"
              placement="left"
            >
              <span class="px-3 py-1.5 rounded bg-slate-200 dark:bg-slate-600 cursor-default">
                Left
              </span>
            </Popover>
            <Popover
              title="右侧"
              content="placement=right"
              placement="right"
            >
              <span class="px-3 py-1.5 rounded bg-slate-200 dark:bg-slate-600 cursor-default">
                Right
              </span>
            </Popover>
          </div>
          <CodeBlock
            title="代码示例"
            code={exampleWithTitle}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
          <CodeBlock
            title="代码示例（无标题）"
            code={exampleNoTitle}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
        </div>

        <div class="space-y-4">
          <Title level={3}>无箭头（arrow=false）</Title>
          <div class="pt-4">
            <Popover content="不显示箭头" placement="top" arrow={false}>
              <span class="px-3 py-1.5 rounded bg-slate-200 dark:bg-slate-600 cursor-default">
                无箭头
              </span>
            </Popover>
          </div>
          <CodeBlock
            title="代码示例"
            code={exampleNoArrow}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
        </div>
        <div class="space-y-4">
          <Title level={3}>点击触发（trigger=click）</Title>
          <div class="pt-4">
            <Popover
              title="说明"
              content="点击触发器打开，再点一次或点外部关闭。"
              placement="top"
              trigger="click"
            >
              <button
                type="button"
                class="px-3 py-1.5 rounded bg-slate-200 dark:bg-slate-600"
              >
                点击我
              </button>
            </Popover>
          </div>
          <CodeBlock
            title="代码示例（点击触发）"
            code={exampleClick}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
        </div>
        <div class="space-y-4" data-demo="auto-flip-right">
          <Title level={3}>贴边自动翻转（placement=auto）</Title>
          <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
            触发器贴在视口最右侧。{" "}
            <code class="text-xs">placement=&quot;auto&quot;</code>{" "}
            时优先上方；空间不足时选择其它可用方位，并夹在视口内，箭头跟随实际方位。
          </Paragraph>
          <div class="-mr-3 sm:-mr-6 lg:-mr-10 pr-2">
            <div class="rounded-lg border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/40 px-3 py-3">
              <div class="flex justify-end">
                <Popover
                  title="贴边翻转"
                  content="优先上方，空间不足时选择其它方位，箭头跟随实际方位"
                  placement="auto"
                >
                  <span
                    data-demo-trigger="popover-auto-right"
                    class="px-3 py-1.5 rounded bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 cursor-default"
                  >
                    靠右悬停
                  </span>
                </Popover>
              </div>
            </div>
          </div>
          <CodeBlock
            title="代码示例（贴右边，auto 自适应）"
            code={exampleAuto}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
        </div>
      </section>

      <section class="space-y-3">
        <Title level={2}>API</Title>
        <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
          组件接收以下属性，content 为必填。
        </Paragraph>
        <div class="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-600">
          <table class="w-full min-w-lg text-sm">
            <thead>
              <tr class="border-b border-slate-200 bg-slate-50 dark:border-slate-600 dark:bg-slate-800/80">
                <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                  属性
                </th>
                <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                  类型
                </th>
                <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                  默认值
                </th>
                <th class="px-4 py-3 text-left font-medium text-slate-900 dark:text-slate-100">
                  说明
                </th>
              </tr>
            </thead>
            <tbody>
              {POPOVER_API.map((row) => (
                <tr
                  key={row.name}
                  class="border-b border-slate-100 dark:border-slate-700 last:border-b-0"
                >
                  <td class="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                    {row.name}
                  </td>
                  <td class="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                    {row.type}
                  </td>
                  <td class="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                    {row.default}
                  </td>
                  <td class="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                    {row.description}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
