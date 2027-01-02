/**
 * Popconfirm 组件文档页（标准文档结构：概述、引入、示例、API）
 * 路由: /desktop/feedback/popconfirm
 */

import { createSignal } from "@dreamer/view";
import { Button, Paragraph, Title } from "@dreamer/ui-view/basic";
import { CodeBlock } from "@dreamer/ui-view/data-display";
import { Popconfirm } from "@dreamer/ui-view/feedback";
import { DocsMessagesSection } from "../../../components/DocsMessagesSection.tsx";
import { MESSAGES_POPCONFIRM } from "../../../data/component-messages-rows.ts";
import { DOCS_DEMO_CODE_MAX_HEIGHT } from "../../../components/DocsDemo.tsx";

/** API 属性行类型 */
interface ApiRow {
  name: string;
  type: string;
  default: string;
  description: string;
}

const POPCONFIRM_API: ApiRow[] = [
  {
    name: "open",
    type: "boolean | (() => boolean) | Signal<boolean>",
    default: "-",
    description:
      "是否打开；推荐 open={sig}，勿 open={sig.value}（手写 JSX 快照）",
  },
  {
    name: "onOpenChange",
    type: "(open: boolean) => void",
    default: "-",
    description: "打开/关闭回调",
  },
  { name: "title", type: "string", default: "-", description: "确认标题/描述" },
  {
    name: "onConfirm",
    type: "() => void | Promise<void>",
    default: "-",
    description:
      "确定后回调；可返回 Promise，成功后再关气泡，失败保持打开。同步回调仍立即关闭。不必再写 open.value = false",
  },
  {
    name: "confirmLoading",
    type: "boolean",
    default: "false",
    description:
      "确定按钮 loading；不传时，onConfirm 返回的 Promise pending 期间也会自动进入 loading，此时取消与点外部不可关",
  },
  {
    name: "onCancel",
    type: "() => void",
    default: "-",
    description: "取消后回调；关闭由组件内部完成，此处只写业务逻辑（可不传）",
  },
  {
    name: "okText",
    type: "string",
    default: "确定",
    description: "确定按钮文案；脚序固定取消在左、确定在右",
  },
  {
    name: "cancelText",
    type: "string",
    default: "取消",
    description: "取消按钮文案",
  },
  {
    name: "danger",
    type: "boolean",
    default: "false",
    description: "危险操作（确定按钮红色）；与 warning 同时为 true 时优先本项",
  },
  {
    name: "warning",
    type: "boolean",
    default: "false",
    description: "警告类确认（确定按钮琥珀色）；与 danger 互斥语义二选一",
  },
  {
    name: "showIcon",
    type: "boolean",
    default: "true",
    description: "是否显示问号图标",
  },
  {
    name: "placement",
    type:
      "auto | top | topLeft | topRight | bottom | bottomLeft | bottomRight | left | right | …",
    default: "auto",
    description:
      "气泡相对触发器的位置。默认 auto，优选上方。写死方位也是优选方向：该侧被浏览器视口或裁切容器挡住时改到相反方向（右挡→左、上挡→下），箭头跟随实际方位。",
  },
  {
    name: "arrow",
    type: "boolean",
    default: "true",
    description: "是否显示指向触发器的小箭头（与 Popover 同向）",
  },
  {
    name: "children",
    type: "unknown",
    default: "-",
    description: "触发元素（需在 onClick 中打开）",
  },
  { name: "class", type: "string", default: "-", description: "包装器 class" },
  {
    name: "messages",
    type: "Partial<PopconfirmMessages>",
    default: "-",
    description:
      "本地化文案；okText/cancelText 优先于 messages；字段见上文「文案（messages）」表",
  },
];

const importCode = `import { createSignal } from "@dreamer/view";
import { Button } from "@dreamer/ui-view/basic";

const open = createSignal(false);

<Popconfirm
  open={open}
  onOpenChange={(o) => {
    open.value = o;
  }}
  title="确定要执行吗？"
  onConfirm={() => {
    console.log("确认");
  }}
  onCancel={() => {
    console.log("取消");
  }}
>
  <Button type="button" onClick={() => {
    open.value = true;
  }}>打开</Button>
</Popconfirm>`;

const exampleBasic = `<Popconfirm
  open={open}
  onOpenChange={(o) => {
    open.value = o;
  }}
  title="确定要执行该操作吗？"
  placement="bottom"
  okText="确定"
  cancelText="取消"
  onConfirm={() => {
    console.log("普通确认：已确定");
  }}
  onCancel={() => {
    console.log("普通确认：已取消");
  }}
>
  <Button type="button" variant="default" onClick={() => {
    open.value = true;
  }}>普通确认</Button>
</Popconfirm>`;

const exampleWarning = `<Popconfirm
  open={openWarning}
  onOpenChange={(o) => {
    openWarning.value = o;
  }}
  title="该操作可能影响性能或产生额外费用，是否继续？"
  warning
  okText="继续"
  cancelText="取消"
  showIcon
  onConfirm={() => {
    console.log("警告确认：已继续");
  }}
  onCancel={() => {
    console.log("警告确认：已取消");
  }}
>
  <Button type="button" variant="warning" onClick={() => {
    openWarning.value = true;
  }}>warning</Button>
</Popconfirm>`;

const exampleDanger = `<Popconfirm
  open={openDanger}
  onOpenChange={(o) => {
    openDanger.value = o;
  }}
  title="删除后无法恢复，确定删除吗？"
  danger
  okText="删除"
  cancelText="取消"
  showIcon
  onConfirm={() => {
    console.log("危险操作：已确认删除");
  }}
  onCancel={() => {
    console.log("危险操作：已取消删除");
  }}
>
  <Button type="button" variant="danger" onClick={() => {
    openDanger.value = true;
  }}>删除</Button>
</Popconfirm>`;

const exampleAsync = `<Popconfirm
  open={openAsync}
  title="确认发送重置邮件？"
  onConfirm={() => sendMail()}
  onOpenChange={(o) => {
    openAsync.value = o;
  }}
>
  <Button type="button" onClick={() => (openAsync.value = true)}>
    发送
  </Button>
</Popconfirm>`;

const exampleAuto = `<Popconfirm
  open={openAuto}
  placement="auto"
  danger
  title="删除后无法恢复，确定删除吗？"
  okText="删除"
  cancelText="取消"
  onOpenChange={(o) => {
    openAuto.value = o;
  }}
>
  <Button type="button" variant="danger" onClick={() => (openAuto.value = true)}>
    靠右删除
  </Button>
</Popconfirm>`;

/** 路由元数据：浏览器 <title> / SEO（dweb resolveMetadata） */
export const metadata = {
  title: "Popconfirm 气泡确认框 · ui-view",
};

export default function FeedbackPopconfirm() {
  const open = createSignal(false);
  const openWarning = createSignal(false);
  const openDanger = createSignal(false);
  const openAuto = createSignal(false);
  const openAsync = createSignal(false);

  return (
    <div class="space-y-10">
      <section>
        <Title level={1}>Popconfirm 气泡确认框</Title>
        <Paragraph class="mt-2">
          气泡确认框：title、onConfirm、onCancel、okText、cancelText；支持
          open/onOpenChange 受控、danger、warning、showIcon、placement（默认
          auto，贴边自动翻转）、arrow、confirmLoading。
          <code class="text-xs">onConfirm</code>{" "}
          可返回 Promise，pending 期间确定钮
          loading，成功后再关，失败保持打开。点击确定（同步）或取消后{" "}
          <strong>关闭浮层由组件内部完成</strong>（写回{" "}
          <code class="text-xs">open</code>
          与 <code class="text-xs">onOpenChange(false)</code>
          ），<code class="text-xs">onConfirm</code> /{" "}
          <code class="text-xs">onCancel</code>
          中只需写业务逻辑，不必再设{" "}
          <code class="text-xs">open.value = false</code>
          。open 须传 createSignal 返回值（如{" "}
          <code class="text-xs">open={"{"}open{"}"}</code>
          ），勿写 <code class="text-xs">open.value</code>
          ，否则手写 JSX 只求一次快照、点击打不开。使用 Tailwind v4，支持
          light/dark 主题。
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
          <Title level={3}>受控示例：普通 / 警告 / 危险</Title>
          <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
            「普通确认」使用{" "}
            <code class="text-xs">placement=&quot;bottom&quot;</code>
            ，气泡在按钮正下方；其余两个为默认 <code class="text-xs">top</code>
            。确定钮依次为
            primary、warning（琥珀色）、danger（红色）；问号图标颜色与语义略同向。
            默认带指向触发器的小箭头（<code class="text-xs">arrow</code>
            可关）。气泡挂在触发器外包的 <code class="text-xs">relative</code>
            内，用 <code class="text-xs">absolute</code>
            定位，与按钮同滚动子树。若祖先{" "}
            <code class="text-xs">overflow: hidden</code>
            可能裁切面板。演示条使用 <code class="text-xs">sticky</code> 与{" "}
            <code class="text-xs">overflow-visible</code>
            便于展示。
          </Paragraph>
          <div class="sticky top-3 z-20 flex flex-wrap gap-2 overflow-visible rounded-lg border border-slate-200 bg-white/90 px-3 py-3 backdrop-blur-sm dark:border-slate-600 dark:bg-slate-900/90">
            <Popconfirm
              open={open}
              onOpenChange={(o) => {
                open.value = o;
              }}
              title="确定要执行该操作吗？"
              placement="bottom"
              okText="确定"
              cancelText="取消"
              onConfirm={() => {
                console.log("普通确认：已确定");
              }}
              onCancel={() => {
                console.log("普通确认：已取消");
              }}
            >
              <Button
                type="button"
                variant="default"
                onClick={() => {
                  open.value = true;
                }}
              >
                普通确认
              </Button>
            </Popconfirm>
            <Popconfirm
              open={openWarning}
              onOpenChange={(o) => {
                openWarning.value = o;
              }}
              title="该操作可能影响性能或产生额外费用，是否继续？"
              warning
              okText="继续"
              cancelText="取消"
              showIcon
              onConfirm={() => {
                console.log("警告确认：已继续");
              }}
              onCancel={() => {
                console.log("警告确认：已取消");
              }}
            >
              <Button
                type="button"
                variant="warning"
                onClick={() => {
                  openWarning.value = true;
                }}
              >
                warning
              </Button>
            </Popconfirm>
            <Popconfirm
              open={openDanger}
              onOpenChange={(o) => {
                openDanger.value = o;
              }}
              title="删除后无法恢复，确定删除吗？"
              danger
              okText="删除"
              cancelText="取消"
              showIcon
              onConfirm={() => {
                console.log("危险操作：已确认删除");
              }}
              onCancel={() => {
                console.log("危险操作：已取消删除");
              }}
            >
              <Button
                type="button"
                variant="danger"
                onClick={() => {
                  openDanger.value = true;
                }}
              >
                删除
              </Button>
            </Popconfirm>
          </div>
          <CodeBlock
            title="代码示例（普通 · 右侧 placement）"
            code={exampleBasic}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
          <CodeBlock
            title="代码示例（warning）"
            code={exampleWarning}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
          <CodeBlock
            title="代码示例（danger）"
            code={exampleDanger}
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
            触发器贴在视口最右侧，使气泡右侧被挡住。默认{" "}
            <code class="text-xs">placement=&quot;auto&quot;</code>{" "}
            会改向左展开，取消按钮完整可见；箭头跟随实际方位。写死{" "}
            <code class="text-xs">top</code>{" "}
            等方位在该侧放得下时保持，被挡住时同样会翻到对侧。
          </Paragraph>
          <div class="-mr-3 sm:-mr-6 lg:-mr-10 pr-2">
            <div class="rounded-lg border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900/40 px-3 py-3">
              <div class="flex justify-end">
                <Popconfirm
                  open={openAuto}
                  placement="auto"
                  danger
                  title="删除后无法恢复，确定删除吗？"
                  okText="删除"
                  cancelText="取消"
                  onOpenChange={(o) => {
                    openAuto.value = o;
                  }}
                  onConfirm={() => {
                    console.log("auto：已确认删除");
                  }}
                >
                  <Button
                    type="button"
                    variant="danger"
                    data-demo-trigger="popconfirm-auto-right"
                    onClick={() => {
                      openAuto.value = true;
                    }}
                  >
                    靠右删除
                  </Button>
                </Popconfirm>
              </div>
            </div>
          </div>
          <CodeBlock
            title="代码示例（贴右边，auto 向左展开）"
            code={exampleAuto}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
        </div>
        <div class="space-y-4">
          <Title level={3}>异步确认（onConfirm 返回 Promise）</Title>
          <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
            确定回调返回 Promise 时，完成前确定钮进入
            loading，取消与点外部不会关闭；成功后再关气泡。也可另外传{" "}
            <code class="text-xs">confirmLoading</code> 由外部控制。
          </Paragraph>
          <div class="pt-1">
            <Popconfirm
              open={openAsync}
              title="确认发送重置邮件？"
              onConfirm={() =>
                new Promise((resolve) => setTimeout(resolve, 800))}
              onOpenChange={(o) => {
                openAsync.value = o;
              }}
            >
              <Button
                type="button"
                onClick={() => {
                  openAsync.value = true;
                }}
              >
                发送
              </Button>
            </Popconfirm>
          </div>
          <CodeBlock
            title="代码示例"
            code={exampleAsync}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
        </div>
      </section>

      <DocsMessagesSection
        interfaceName="PopconfirmMessages"
        defaultExportName="defaultPopconfirmMessages"
        rows={MESSAGES_POPCONFIRM}
      />

      <section class="space-y-3">
        <Title level={2}>API</Title>
        <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
          组件接收以下属性，title 为必填；触发器 onClick 中设置 signal 为 true
          或调用 onOpenChange(true)；open 请传 Signal（createSignal
          返回值），勿传 .value。确定/取消关闭 由组件处理，onConfirm、onCancel
          仅作业务回调。onConfirm 返回 Promise 时等完成后再关。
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
              {POPCONFIRM_API.map((row) => (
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
