/**
 * InputNumber 组件文档页（标准文档结构：概述、引入、示例、API）
 * 路由: /desktop/form/input-number
 */

import { Button, Link, Paragraph, Title } from "@dreamer/ui-view/basic";

import { createForm } from "@dreamer/ui-view/form/create-form";
import { Form } from "@dreamer/ui-view/form/form";
import { FormItem } from "@dreamer/ui-view/form/form-item";
import { formRules } from "@dreamer/ui-view/form/form-rules";
import { InputNumber } from "@dreamer/ui-view/form/input-number";

import { CodeBlock } from "@dreamer/ui-view/data-display";
import { message } from "@dreamer/ui-view/feedback";
import { createSignal } from "@dreamer/view";
import { DocsMessagesSection } from "../../../components/DocsMessagesSection.tsx";
import { MESSAGES_INPUT_NUMBER } from "../../../data/component-messages-rows.ts";
import { DOCS_DEMO_CODE_MAX_HEIGHT } from "../../../components/DocsDemo.tsx";

interface ApiRow {
  name: string;
  type: string;
  default: string;
  description: string;
}

const INPUT_NUMBER_API: ApiRow[] = [
  {
    name: "value",
    type: "number | string | (() => number | string) | Signal<number | string>",
    default: "-",
    description:
      "当前值（数字或输入中间态字符串）。与全库表单一致为 MaybeSignal：字面量、`() => T`、`createSignal` 返回值；勿直接绑 `sig.value`（快照失步或误订阅）。",
  },
  { name: "min", type: "number", default: "-", description: "最小值" },
  { name: "max", type: "number", default: "-", description: "最大值" },
  { name: "step", type: "number", default: "1", description: "步进值" },
  {
    name: "controls",
    type: '"right" | "split"',
    default: "right",
    description:
      "步进按钮摆放。right：减号和加号都在右侧。split：减号在左，加号在右，颜色与默认按钮相同",
  },
  {
    name: "align",
    type: '"left" | "center" | "right"',
    default: "left",
    description: "数字对齐。left 靠左，center 居中，right 靠右",
  },
  {
    name: "placeholder",
    type: "string",
    default: "-",
    description: "占位文案",
  },
  {
    name: "size",
    type: "SizeVariant",
    default: "md",
    description: "尺寸：xs、sm、md、lg",
  },
  {
    name: "disabled",
    type: "boolean",
    default: "false",
    description: "是否禁用",
  },
  {
    name: "autoFocus",
    type: "boolean",
    default: "false",
    description:
      "挂载后自动聚焦。会写出原生 autofocus，并在插入 DOM 时调用 focus()，以便动态出现的输入框也能聚焦",
  },
  {
    name: "error",
    type: "boolean",
    default: "false",
    description: "错误状态（红框）",
  },
  {
    name: "hideFocusRing",
    type: "boolean",
    default: "false",
    description: "为 true 时隐藏聚焦时的蓝色激活边框（ring）；默认 false 显示",
  },
  { name: "class", type: "string", default: "-", description: "额外 class" },
  {
    name: "onChange",
    type: "(e: Event) => void",
    default: "-",
    description: "变更回调",
  },
  {
    name: "onInput",
    type: "(e: Event) => void",
    default: "-",
    description: "输入过程回调（透传至内层 number input）",
  },
  {
    name: "onBlur",
    type: "(e: Event) => void",
    default: "-",
    description: "失焦回调（透传至内层 number input）",
  },
  {
    name: "onFocus",
    type: "(e: Event) => void",
    default: "-",
    description: "聚焦回调（透传至内层 number input）",
  },
  {
    name: "onKeyDown",
    type: "(e: Event) => void",
    default: "-",
    description: "键盘按下（透传至内层 number input）",
  },
  {
    name: "onKeyUp",
    type: "(e: Event) => void",
    default: "-",
    description: "键盘抬起（透传至内层 number input）",
  },
  {
    name: "onClick",
    type: "(e: Event) => void",
    default: "-",
    description: "点击（透传至内层 number input）",
  },
  {
    name: "onPaste",
    type: "(e: Event) => void",
    default: "-",
    description: "粘贴（透传至内层 number input）",
  },
  { name: "name", type: "string", default: "-", description: "原生 name" },
  { name: "id", type: "string", default: "-", description: "原生 id" },
  {
    name: "messages",
    type: "Partial<InputNumberMessages>",
    default: "-",
    description: "本地化文案；字段见上文「文案（messages）」表，勿将键摊入本表",
  },
  ,
  {
    name: "prefix",
    type: "unknown",
    default: "-",
    description: "输入框前缀（外壳内、输入左侧）",
  },
  {
    name: "suffix",
    type: "unknown",
    default: "-",
    description: "输入框后缀（外壳内、步进按钮左侧）",
  },
  {
    name: "precision",
    type: "number",
    default: "-",
    description: "失焦后保留的小数位数",
  },
  {
    name: "formatter",
    type: "(value: number) => string",
    default: "-",
    description: "未聚焦时的展示格式化；聚焦时仍显示原始数字",
  },
  {
    name: "allowClear",
    type: "boolean",
    default: "false",
    description: "有值时显示清除按钮",
  },
];

/**
 * 各示例字段的响应式状态。
 *
 * 1）须**模块级**：View 文档页在依赖变化时会重跑整页组件函数，若在函数体内 `createSignal`，会反复新建信号、状态丢失（与 FormList / Tree 文档一致）。
 * 2）**受控**用法必须同时提供可变的 `value`（getter）与 `onChange`；写死 `value="0"` 或未写回时，步进按钮无法改变界面上的数字。
 */
const qtyStep5 = createSignal("10");
const qtyRight = createSignal("1");
const qtySplit = createSignal("1");
const qtyDecimal = createSignal("0");
const qtyPlaceholder = createSignal("");
const qtySizeXs = createSignal("0");
const qtySizeSm = createSignal("1");
const qtySizeMd = createSignal("50");
const qtySizeLg = createSignal("5");

/** createForm 演示字段形状（模块级，避免文档页重跑丢失状态） */
type InputNumberFormValues = { qty: string };

/** InputNumber + createForm 联用演示 store */
const inputNumberForm = createForm<InputNumberFormValues>({
  initialValues: { qty: "" },
  fields: {
    qty: { rules: [formRules.required()] },
  },
});

const importCode = `import { Form } from "@dreamer/ui-view/form/form";
import { FormItem } from "@dreamer/ui-view/form/form-item";
import { InputNumber } from "@dreamer/ui-view/form/input-number";

const qty = createSignal("10");
<FormItem label="数量">
  <InputNumber
    value={qty}
    min={0}
    max={100}
    step={5}
  />
</FormItem>`;

/** 路由元数据：浏览器 <title> / SEO（dweb resolveMetadata） */
const qtyPrefixFmt = createSignal("1234.567");

const examplePrefixFmt = `<InputNumber
  value={val}
  prefix="¥"
  suffix="元"
  precision={2}
  formatter={(n) => n.toLocaleString("zh-CN")}
  allowClear
/>`;

export const metadata = {
  title: "InputNumber 数字输入 · ui-view",
};

export default function FormInputNumber() {
  return (
    <div class="space-y-10">
      <section>
        <Title level={1}>InputNumber 数字输入</Title>
        <Paragraph class="mt-2">
          数字输入框，带步进按钮。默认减号和加号都在右侧；
          controls="split" 时减号在左、加号在右，按钮仍用默认灰色。支持
          value、min、max、step、placeholder、size、disabled、onChange。宽度由
          class 控制，表单中需占满一列时传 class="w-full"。与{" "}
          <Link
            href="/desktop/form/form-containers"
            className="text-teal-600 hover:underline dark:text-teal-400"
          >
            Form / createForm
          </Link>{" "}
          联用时展开{" "}
          <code class="rounded bg-slate-100 px-1 dark:bg-slate-800">
            {"{...form.bind(name)}"}
          </code>
          。Tailwind v4 + light/dark。下方示例用多个{" "}
          <code class="text-sm">createSignal</code>{" "}
          作表单字段（信号在**模块顶层**定义，{" "}
          <code class="text-sm">value={"{"}qtyStep5{"}"}</code> 或{" "}
          <code class="text-sm">{"value={() => qtyStep5()}"}</code>，再加
          onChange 写回 <code class="text-sm">.value</code>
          ）；受控时勿写死 <code class="text-sm">value="0"</code>{" "}
          且不写 onChange，否则步进无效。也可用 store 等组合状态。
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

        <section class="space-y-4">
          <Title level={3}>与 createForm</Title>
          <Form
            form={inputNumberForm}
            layout="vertical"
            class="w-full max-w-md"
            onFinish={() => {
              message.success("ok");
            }}
          >
            <FormItem name="qty" label="数量" rules={[formRules.required()]}>
              <InputNumber
                {...inputNumberForm.bind("qty")}
                min={0}
                max={100}
                step={1}
                placeholder="必填"
                class="w-full"
              />
            </FormItem>
            <Button type="submit" variant="primary">
              校验
            </Button>
          </Form>
          <CodeBlock
            title="代码示例"
            code={`const inputNumberForm = createForm({
  initialValues: { qty: "" },
  fields: { qty: { rules: [formRules.required()] } },
});

<Form
  form={inputNumberForm}
  layout="vertical"
  class="w-full max-w-md"
  onFinish={() => { message.success("ok"); }}
>
  <FormItem name="qty" label="数量" rules={[formRules.required()]}>
    <InputNumber {...inputNumberForm.bind("qty")} min={0} max={100} step={1} />
  </FormItem>
  <Button type="submit" variant="primary">校验</Button>
</Form>`}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
        </section>

        <Form layout="vertical" class="w-full space-y-6">
          <section class="space-y-4">
            <Title level={3}>步进按钮 + min/max/step</Title>
            <FormItem label="0–100，步进 5">
              <InputNumber
                value={qtyStep5}
                min={0}
                max={100}
                step={5}
              />
            </FormItem>
            <CodeBlock
              title="代码示例"
              code={`<InputNumber
  value={qtyStep5}
  min={0}
  max={100}
  step={5}
/>`}
              language="tsx"
              showLineNumbers
              copyable
              wrapLongLines
              maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
            />
          </section>

          <section class="space-y-4">
            <Title level={3}>减号在左，加号在右</Title>
            <Paragraph>
              不传 controls 时，减号和加号都在输入框右侧。controls="split"
              把减号放到左边、加号放到右边，按钮仍用默认灰色。align="center"
              让数字居中，也可以设成 left 或 right。
            </Paragraph>
            <FormItem label="默认：两侧按钮都在右">
              <InputNumber
                value={qtyRight}
                min={0}
                max={99}
                step={1}
                align="center"
                class="w-40"
              />
            </FormItem>
            <FormItem label="split：减号在左，加号在右">
              <InputNumber
                value={qtySplit}
                min={0}
                max={99}
                step={1}
                controls="split"
                align="center"
                class="w-40"
              />
            </FormItem>
            <CodeBlock
              title="代码示例"
              code={`<InputNumber
  value={qtyRight}
  min={0}
  max={99}
  step={1}
  align="center"
  class="w-40"
/>

<InputNumber
  value={qtySplit}
  min={0}
  max={99}
  step={1}
  controls="split"
  align="center"
  class="w-40"
/>`}
              language="tsx"
              showLineNumbers
              copyable
              wrapLongLines
              maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
            />
          </section>

          <section class="space-y-4">
            <Title level={3}>小数步进（step=0.1）</Title>
            <FormItem label="0–10，步进 0.1">
              <InputNumber
                value={qtyDecimal}
                min={0}
                max={10}
                step={0.1}
              />
            </FormItem>
            <CodeBlock
              title="代码示例"
              code={`<InputNumber
  value={qtyDecimal}
  min={0}
  max={10}
  step={0.1}
/>`}
              language="tsx"
              showLineNumbers
              copyable
              wrapLongLines
              maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
            />
          </section>

          <section class="space-y-4">
            <Title level={3}>placeholder</Title>
            <FormItem label="占位">
              <InputNumber
                placeholder="请输入数量"
                value={qtyPlaceholder}
                min={0}
                max={999}
              />
            </FormItem>
            <CodeBlock
              title="代码示例"
              code={`<InputNumber
  placeholder="请输入数量"
  value={qtyPlaceholder}
  min={0}
  max={999}
/>`}
              language="tsx"
              showLineNumbers
              copyable
              wrapLongLines
              maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
            />
          </section>

          <section class="space-y-4">
            <Title level={3}>disabled</Title>
            <FormItem label="禁用">
              <InputNumber value="99" min={0} max={100} disabled />
            </FormItem>
            <CodeBlock
              title="代码示例"
              code={`<InputNumber
  value="99"
  min={0}
  max={100}
  disabled
/>`}
              language="tsx"
              showLineNumbers
              copyable
              wrapLongLines
              maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
            />
          </section>

          <section class="space-y-4">
            <Title level={3}>size（xs / sm / md / lg）</Title>
            <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
              与 <code class="text-xs">Input</code>{" "}
              相同四种字号与内边距；外框圆角与{" "}
              <code class="text-xs">Input</code> 一致由尺寸映射。
            </Paragraph>
            <FormItem label="xs">
              <InputNumber
                size="xs"
                value={qtySizeXs}
                min={0}
                max={10}
              />
            </FormItem>
            <FormItem label="sm">
              <InputNumber
                size="sm"
                value={qtySizeSm}
                min={0}
                max={10}
              />
            </FormItem>
            <FormItem label="md（默认）">
              <InputNumber
                size="md"
                value={qtySizeMd}
                min={0}
                max={100}
              />
            </FormItem>
            <FormItem label="lg">
              <InputNumber
                size="lg"
                value={qtySizeLg}
                min={0}
                max={10}
              />
            </FormItem>
            <CodeBlock
              title="代码示例"
              code={`<InputNumber size="xs" value={qtySizeXs} min={0} max={10} />
<InputNumber size="sm" value={qtySizeSm} min={0} max={10} />
<InputNumber size="md" value={qtySizeMd} min={0} max={100} />
<InputNumber size="lg" value={qtySizeLg} min={0} max={10} />`}
              language="tsx"
              showLineNumbers
              copyable
              wrapLongLines
              maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
            />
          </section>
        </Form>
      </section>

      <section class="space-y-4">
        <Title level={3}>自动聚焦</Title>
        <InputNumber
          id="docs-autofocus-input-number"
          placeholder="挂载后自动聚焦"
          autoFocus
        />
        <CodeBlock
          title="代码示例"
          code={`<InputNumber
  id="docs-autofocus-input-number"
  placeholder="挂载后自动聚焦"
  autoFocus
/>`}
          language="tsx"
          showLineNumbers
          copyable
          wrapLongLines
          maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
        />
      </section>

      <section class="space-y-4">
        <Title level={3}>前缀、精度与格式化</Title>
        <div class="max-w-sm">
          <InputNumber
            value={qtyPrefixFmt}
            prefix="¥"
            suffix="元"
            precision={2}
            formatter={(n) => n.toLocaleString("zh-CN")}
            allowClear
          />
        </div>
        <CodeBlock
          title="代码示例"
          code={examplePrefixFmt}
          language="tsx"
          showLineNumbers
          copyable
          wrapLongLines
          maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
        />
      </section>

      <DocsMessagesSection
        interfaceName="InputNumberMessages"
        defaultExportName="defaultInputNumberMessages"
        rows={MESSAGES_INPUT_NUMBER}
      />

      <section class="space-y-3">
        <Title level={2}>API</Title>
        <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
          组件接收以下属性（均为可选）。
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
              {INPUT_NUMBER_API.map((row) => (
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
