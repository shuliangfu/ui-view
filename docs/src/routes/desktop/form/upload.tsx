/**
 * Upload 组件文档页
 * 路由: /desktop/form/upload
 */

import { Button, Link, Paragraph, Title } from "@dreamer/ui-view/basic";

import { DEFAULT_UPLOAD_CHUNK_SIZE } from "@dreamer/ui-view/form";
import { createForm } from "@dreamer/ui-view/form/create-form";
import { Form } from "@dreamer/ui-view/form/form";
import { FormItem } from "@dreamer/ui-view/form/form-item";
import { formRules } from "@dreamer/ui-view/form/form-rules";
import { Upload } from "@dreamer/ui-view/form/upload";

import { CodeBlock } from "@dreamer/ui-view/data-display";
import { message } from "@dreamer/ui-view/feedback";
import { createSignal } from "@dreamer/view";
import { DocsMessagesSection } from "../../../components/DocsMessagesSection.tsx";
import { MESSAGES_UPLOAD } from "../../../data/component-messages-rows.ts";
import { DOCS_DEMO_CODE_MAX_HEIGHT } from "../../../components/DocsDemo.tsx";

interface ApiRow {
  name: string;
  type: string;
  default: string;
  description: string;
}

const UPLOAD_API: ApiRow[] = [
  {
    name: "size",
    type: '"xs" | "sm" | "md" | "lg"',
    default: '"md"',
    description: "尺寸：xs、sm、md、lg；也可由外层 Form 的 size 注入",
  },

  {
    name: "action",
    type: "string",
    default: "-",
    description:
      "与 requestUpload 至少其一。整文件 multipart；大文件同 URL 使用 ?phase=init|chunk|complete",
  },
  {
    name: "requestUpload",
    type: "(file, signal) => Promise<string>",
    default: "-",
    description:
      "自定义上传，返回值写入隐藏域；若与 action 同时存在则优先用此函数",
  },
  {
    name: "method / headers / withCredentials",
    type: "…",
    default: "POST / - / false",
    description: "内置 fetch 时的请求选项",
  },
  {
    name: "fileFieldName",
    type: "string",
    default: "file",
    description: "非分片时 multipart 字段名",
  },
  {
    name: "maxFileSize / maxCount",
    type: "number",
    default: "-",
    description: "单文件最大字节；多选最大条数",
  },
  {
    name: "chunked",
    type: 'boolean | "auto"',
    default: "auto",
    description: "分片策略；auto 表示大于 chunkThreshold 走 phase 分片",
  },
  {
    name: "chunkThreshold / chunkSize",
    type: "number",
    default: "2MiB / 2MiB",
    description: "auto 阈值与单片大小",
  },
  {
    name: "getValueFromResponse",
    type: "(res) => Promise<string>",
    default: "内置",
    description: "从响应解析隐藏域字符串（仅 action 内置路径）",
  },
  {
    name: "multipleValueMode",
    type: '"json" | "comma"',
    default: "json",
    description: "多文件隐藏域格式",
  },
  {
    name: "value / defaultValue / onValueChange",
    type: "…",
    default: "-",
    description: "隐藏域受控与回调",
  },
  {
    name: "onUploadSuccess / onUploadError",
    type: "…",
    default: "-",
    description: "单文件成功或失败",
  },
  {
    name: "multiple",
    type: "boolean",
    default: "false",
    description: "是否多选",
  },
  {
    name: "accept",
    type: "string",
    default: "-",
    description: "类型限制（选择 + 拖拽均校验）",
  },
  {
    name: "drag",
    type: "boolean",
    default: "true",
    description: "是否显示拖拽区；false 时仅文件选择按钮",
  },
  {
    name: "dragPlaceholder",
    type: "string",
    default: "-",
    description: "拖拽模式占位文案（图标在上）",
  },
  {
    name: "showTriggerIcon",
    type: "boolean",
    default: "true",
    description: "是否显示 IconUpload（拖拽区 / 非拖拽触发条）",
  },
  {
    name: "triggerLabel",
    type: "string",
    default: "选择文件",
    description: "drag=false 时触发条文案，如「上传图片」",
  },
  {
    name: "hideFocusRing",
    type: "boolean",
    default: "false",
    description: "关闭 focus-within 蓝色 ring",
  },
  {
    name: "preview",
    type: "boolean",
    default: "false",
    description:
      "上传成功且 URL 可判为图片时展示缩略图；accept 含 image 时放宽判定",
  },
  {
    name: "disabled",
    type: "boolean",
    default: "false",
    description: "禁用",
  },
  {
    name: "name",
    type: "string",
    default: "-",
    description: "隐藏域 name（可见 file input 无 name）",
  },
  {
    name: "id",
    type: "string",
    default: "-",
    description: "可见 file input id；隐藏域为 `${id}-value`",
  },
  { name: "class", type: "string", default: "-", description: "容器 class" },
  {
    name: "error",
    type: "boolean",
    default: "false",
    description: "错误状态（红框）；可与 createForm 绑定联用",
  },
  {
    name: "messages",
    type: "Partial<UploadMessages>",
    default: "-",
    description: "本地化文案；字段见上文「文案（messages）」表，勿将键摊入本表",
  },
];

const importCode = `import { Form } from "@dreamer/ui-view/form/form";
import { FormItem } from "@dreamer/ui-view/form/form-item";
import { Upload } from "@dreamer/ui-view/form/upload";

<FormItem label="头像">
  <Upload name="avatarUrl" action="/api/upload" maxFileSize={5 * 1024 * 1024} />
</FormItem>`;

const exampleActionDemo = `<Upload action="/api/upload" />`;

const exampleMultiNoDrag = `<Upload
  multiple
  showDragArea={false}
  accept="image/*"
>
  <Button><IconUpload /> 上传图片</Button>
</Upload>`;

/** 生产挂载：与 upload.ts @example／matrix 对齐（本页演示仍用 /api/upload） */
const exampleServerPluginMount =
  `import { App, type AppConfig } from "@dreamer/dweb";
import {
  uiViewUploadPlugin,
  DEFAULT_UI_VIEW_UPLOAD_BASE_PATH,
} from "@dreamer/ui-view/plugin/upload";
// 也可：import { uiViewUploadPlugin } from "@dreamer/ui-view/plugin";

const upload = uiViewUploadPlugin({
  localDir: "./runtime/uploads", // 必填；缺则挂载失败
  basePath: "/ui-view-upload",   // 默认；勿写死 /upload
  virusScan: { enable: true },   // 可选；透传 Handler
  image: {
    compression: [
      { format: "avif", quality: 80 },
      { format: "webp", quality: 75 },
    ],
    crops: [
      { width: 100, height: 100, fit: "cover" },
      { width: 500, height: 500, fit: "cover" },
    ],
  },
  // 没配 compression 时仍可：image: { dual: true },
  // authenticate: async (req) => { … },
});

const config: AppConfig = {
  // …
  upload: upload.uploadConfig,
};

const app = new App(config);
app.registerPlugin(upload);
app.start();

// 前端对齐同一 basePath（DEFAULT_UI_VIEW_UPLOAD_BASE_PATH === "/ui-view-upload"）
// <Upload action={DEFAULT_UI_VIEW_UPLOAD_BASE_PATH} />
// <RichTextEditor uploadAction={DEFAULT_UI_VIEW_UPLOAD_BASE_PATH} />
// <MarkdownEditor uploadAction={DEFAULT_UI_VIEW_UPLOAD_BASE_PATH} />
// SignaturePad：本地 toDataURL 后业务再走 Upload／同 basePath 分片协议
`;

/** createForm 演示字段（模块级） */
type UploadDemoValues = { fileUrl: string };

/** Upload + bindValue 联用演示 store */
const uploadDemoForm = createForm<UploadDemoValues>({
  initialValues: { fileUrl: "" },
  fields: { fileUrl: { rules: [formRules.required("请上传文件")] } },
});

/** 与 createForm 示例的 CodeBlock 源码 */
const exampleCreateForm =
  `import { createForm, formRules } from "@dreamer/ui-view/form";
import { Form } from "@dreamer/ui-view/form/form";
import { FormItem } from "@dreamer/ui-view/form/form-item";
import { Upload } from "@dreamer/ui-view/form/upload";
import { Button } from "@dreamer/ui-view/basic";
import { message } from "@dreamer/ui-view/feedback";

const form = createForm({
  initialValues: { fileUrl: "" },
  fields: { fileUrl: { rules: [formRules.required("请上传文件")] } },
});

<Form form={form} onFinish={() => { message.success("已提交"); }}>
  <FormItem name="fileUrl" label="附件">
    <Upload
      {...form.bindValue("fileUrl")}
      action="/api/upload"
      maxFileSize={5 * 1024 * 1024}
    />
  </FormItem>
  <Button type="submit" variant="primary">提交</Button>
</Form>`;

/** 路由元数据：浏览器 <title> / SEO（dweb resolveMetadata） */
export const metadata = {
  title: "Upload 文件上传 · ui-view",
};

export default function FormUpload() {
  const hiddenPreview = createSignal("");

  return (
    <div class="space-y-10">
      <section>
        <Title level={1}>Upload 文件上传</Title>
        <Paragraph class="mt-2">
          未挂上传插件时须提供 <code class="text-xs">action</code> 或{" "}
          <code class="text-xs">requestUpload</code>
          ；在 <code class="text-xs">backend/main.ts</code> 挂上{" "}
          <code class="text-xs">uiViewUploadPlugin</code>{" "}
          后可省略，组件会自动走插件路径协议。触发区使用内置{" "}
          <code class="text-xs">IconUpload</code>
          （可用 <code class="text-xs">{"showTriggerIcon={false}"}</code>{" "}
          关闭），结果写入{" "}
          <code class="text-xs">type="hidden"</code>。本文档示例默认{" "}
          <code class="text-xs">action="/api/upload"</code>{" "}
          对接本站 docs 后台演示接口。大文件可走同 URL 的{" "}
          <code class="text-xs">phase</code>{" "}
          分片协议（与 @dreamer/upload/server
          一致）。需要完全自定义协议时可使用包内{" "}
          <code class="text-xs">runChunkedUpload</code> 自行接{" "}
          <code class="text-xs">fetch</code>（不必经过本组件）。与{" "}
          <Link
            href="/desktop/form/form-containers"
            className="text-teal-600 hover:underline dark:text-teal-400"
          >
            Form / createForm
          </Link>{" "}
          联用时展开{" "}
          <code class="rounded bg-slate-100 px-1 dark:bg-slate-800">
            {"{...form.bindValue(name)}"}
          </code>
          （映射 onValueChange；值为 string）。
        </Paragraph>

        <Paragraph class="mt-2 text-sm text-slate-600 dark:text-slate-300">
          生产挂载请用 <code class="text-xs">uiViewUploadPlugin</code>（必填
          {" "}
          <code class="text-xs">localDir</code>，应用根目录常用{" "}
          <code class="text-xs">./uploads</code>
          ，再按业务分子目录；默认前缀{" "}
          <code class="text-xs">/ui-view-upload</code>，勿写死{" "}
          <code class="text-xs">/upload</code>）。本页 docs 示例{" "}
          <code class="text-xs">action="/api/upload"</code>{" "}
          仅为文档站本地适配路由。
        </Paragraph>
      </section>

      <section class="space-y-3">
        <Title level={2}>服务端挂载（uiViewUploadPlugin）</Title>
        <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
          从 <code class="text-xs">@dreamer/ui-view/plugin/upload</code>{" "}
          导入（亦可从 <code class="text-xs">@dreamer/ui-view/plugin</code>{" "}
          re-export）。须把 <code class="text-xs">upload.uploadConfig</code>
          {" "}
          赋给 <code class="text-xs">AppConfig.upload</code>，再{" "}
          <code class="text-xs">registerPlugin(upload)</code>。插件提供{" "}
          <code class="text-xs">GET ${"{"}basePath{"}"}/file?key=</code>{" "}
          下载（可用 <code class="text-xs">serveFiles:false</code> 关闭）。
        </Paragraph>
        <CodeBlock
          title="生产挂载示例"
          code={exampleServerPluginMount}
          language="tsx"
          showLineNumbers
          copyable
          wrapLongLines
          maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
        />
        <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
          对象键的主名是上传时的 hash 文件名，不含扩展名，目录保留。
          <code class="text-xs">compression</code> 每种格式写成{" "}
          <code class="text-xs">{"{目录}{主名}.{扩展名}"}</code>
          ，<code class="text-xs">jpeg</code> 的扩展名是{" "}
          <code class="text-xs">.jpg</code>。<code class="text-xs">crops</code>
          {" "}
          把宽高接在主名后面：
          <code class="text-xs">{"{目录}{主名}_{宽}_{高}.{扩展名}"}</code>
          。<code class="text-xs">fit</code>{" "}
          不进文件名，相同宽高只留第一项。返回的{" "}
          <code class="text-xs">url</code>{" "}
          仍是一个字符串，指向第一种格式的整图；最小尺寸图在{" "}
          <code class="text-xs">thumbUrl</code>；全部地址在{" "}
          <code class="text-xs">data.images</code>。列表打开{" "}
          <code class="text-xs">preview</code>{" "}
          后用 Image 显示这张最小图，主格式打不开再试下一种格式。没配{" "}
          <code class="text-xs">compression</code> 时，
          <code class="text-xs">image.dual</code> 仍是{" "}
          <code class="text-xs">{"{主名}.avif"}</code> 和{" "}
          <code class="text-xs">{"{主名}.thumb.avif"}</code>。
        </Paragraph>
        <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
          <strong>走上传的组件</strong>（路由须对齐插件{" "}
          <code class="text-xs">basePath</code>，默认{" "}
          <code class="text-xs">/ui-view-upload</code>）：
        </Paragraph>
        <ul class="list-disc pl-5 text-sm text-slate-600 dark:text-slate-400 space-y-1">
          <li>
            <strong>Upload</strong>（主）：
            <code class="text-xs">action="/ui-view-upload"</code> 或{" "}
            <code class="text-xs">DEFAULT_UI_VIEW_UPLOAD_BASE_PATH</code>
          </li>
          <li>
            <strong>RichTextEditor／MarkdownEditor</strong>（可选）：
            <code class="text-xs">uploadAction</code>{" "}
            对齐同一前缀；皆无则 dataURL／自定义回调
          </li>
          <li>
            <strong>SignaturePad</strong>（可选）：本地画布导出{" "}
            <code class="text-xs">toDataURL</code>／
            <code class="text-xs">onChange</code>
            ，业务再经 Upload 或同 <code class="text-xs">basePath</code>{" "}
            分片协议上传
          </li>
        </ul>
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
            form={uploadDemoForm}
            layout="vertical"
            class="w-full max-w-md border border-dashed border-slate-200 dark:border-slate-600 rounded-lg p-4"
            onFinish={() => {
              message.success("已提交");
            }}
          >
            <FormItem name="fileUrl" label="附件">
              <Upload
                {...uploadDemoForm.bindValue("fileUrl")}
                action="/api/upload"
                maxFileSize={5 * 1024 * 1024}
              />
            </FormItem>
            <Button type="submit" variant="primary">
              提交
            </Button>
          </Form>
          <CodeBlock
            title="代码示例"
            code={exampleCreateForm}
            language="tsx"
            showLineNumbers
            copyable
            wrapLongLines
            maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
          />
        </section>

        <Form layout="vertical" class="w-full space-y-6">
          <section class="space-y-4">
            <Title level={3}>action：后台演示 API</Title>
            <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
              使用同源 <code class="text-xs">POST /api/upload</code>
              （docs 在 <code class="text-xs">src/routes/api/upload</code>{" "}
              提供，基于 @dreamer/upload）。需先在本目录{" "}
              <code class="text-xs">deno task dev</code>{" "}
              启动站点后上传才可成功。隐藏域{" "}
              <code class="text-xs">name="fileUrl"</code>
              ，当前值：
              <code class="ml-1 text-xs">
                {() => hiddenPreview.value || "（空）"}
              </code>
            </Paragraph>
            <FormItem label="图片 ≤5MB（整文件 multipart + preview）">
              <Upload
                name="fileUrl"
                id="doc-upload"
                action="/api/upload"
                maxFileSize={5 * 1024 * 1024}
                accept="image/*"
                chunked={false}
                preview
                multiple
                onValueChange={(v) => hiddenPreview.value = v}
              />
            </FormItem>
            <CodeBlock
              title="代码示例"
              code={exampleActionDemo}
              language="tsx"
              showLineNumbers
              copyable
              wrapLongLines
              maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
            />
          </section>

          <section class="space-y-4">
            <Title level={3}>
              action + 分片（与 @dreamer/upload/server 一致）
            </Title>
            <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
              同一 <code class="text-xs">action</code>：{" "}
              <code class="text-xs">POST ?phase=init</code>，JSON{" "}
              <code class="text-xs">
                filename, fileSize, mimeType, chunks
              </code>{" "}
              → <code class="text-xs">uploadId, key</code>；{" "}
              <code class="text-xs">POST ?phase=chunk</code>，FormData{" "}
              <code class="text-xs">uploadId, key, index, file</code>；{" "}
              <code class="text-xs">POST ?phase=complete</code>，JSON{" "}
              <code class="text-xs">
                {"uploadId, key, chunks: [{ index, etag }], filename"}
              </code>{" "}
              → 响应含 <code class="text-xs">url</code> 或{" "}
              <code class="text-xs">data.url</code>。大文件示例见下方{" "}
              <code class="text-xs">chunked="auto"</code>。
            </Paragraph>
            <FormItem
              label={`大文件分片（auto，阈值 ${DEFAULT_UPLOAD_CHUNK_SIZE} 字节）`}
            >
              <Upload
                name="largeFileUrl"
                action="/api/upload"
                multiple
                chunked="auto"
                chunkThreshold={DEFAULT_UPLOAD_CHUNK_SIZE}
                chunkSize={DEFAULT_UPLOAD_CHUNK_SIZE}
                maxFileSize={50 * 1024 * 1024}
              />
            </FormItem>
            <CodeBlock
              title="典型用法"
              code={`<Upload
  name="fileUrl"
  action="/api/upload"
  chunked="auto"
  chunkThreshold={${DEFAULT_UPLOAD_CHUNK_SIZE}}
  headers={{ Authorization: "Bearer ..." }}
/>`}
              language="tsx"
              showLineNumbers
              copyable
              wrapLongLines
              maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
            />
          </section>

          <section class="space-y-4">
            <Title level={3}>多选 + 关闭拖拽区（IconUpload + 上传图片）</Title>
            <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
              <code class="text-xs">{"drag={false}"}</code> 时为图标 +{" "}
              <code class="text-xs">triggerLabel</code>{" "}
              触发条，不再使用浏览器原生「选择文件」按钮样式。
            </Paragraph>
            <FormItem label="multiple、drag=false、accept=image/*">
              <Upload
                name="files"
                action="/api/upload"
                multiple
                maxCount={3}
                drag={false}
                accept="image/*"
                triggerLabel="上传图片"
              />
            </FormItem>
            <CodeBlock
              title="代码示例"
              code={exampleMultiNoDrag}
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
              <Upload
                disabled
                action="/api/upload"
                name="disabledDemo"
              />
            </FormItem>
          </section>
          <section class="space-y-4">
            <Title level={3}>size（xs / sm / md / lg）</Title>
            <FormItem label="xs">
              <Upload
                size="xs"
                action="/api/upload"
                name="size-xs"
                drag={false}
                triggerLabel="xs"
              />
            </FormItem>
            <FormItem label="sm">
              <Upload
                size="sm"
                action="/api/upload"
                name="size-sm"
                drag={false}
                triggerLabel="sm"
              />
            </FormItem>
            <FormItem label="md（默认）">
              <Upload
                size="md"
                action="/api/upload"
                name="size-md"
                drag={false}
                triggerLabel="md"
              />
            </FormItem>
            <FormItem label="lg">
              <Upload
                size="lg"
                action="/api/upload"
                name="size-lg"
                drag={false}
                triggerLabel="lg"
              />
            </FormItem>
            <CodeBlock
              title="代码示例"
              code={`<Upload size="xs" action="/api/upload" drag={false} triggerLabel="xs" />
<Upload size="sm" action="/api/upload" drag={false} triggerLabel="sm" />
<Upload size="md" action="/api/upload" drag={false} triggerLabel="md" />
<Upload size="lg" action="/api/upload" drag={false} triggerLabel="lg" />`}
              language="tsx"
              showLineNumbers
              copyable
              wrapLongLines
              maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
            />
          </section>
        </Form>
      </section>

      <section class="space-y-3">
        <Title level={2}>进阶</Title>
        <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
          若后端不是上述 phase 协议，可实现{" "}
          <code class="text-xs">requestUpload</code>，或在包外使用{" "}
          <code class="text-xs">runChunkedUpload</code> 自行更新 UI 状态。
        </Paragraph>
        <CodeBlock
          title="runChunkedUpload（自建请求）"
          code={`import { runChunkedUpload, DEFAULT_UPLOAD_CHUNK_SIZE } from "@dreamer/ui-view/form";

await runChunkedUpload({
  file,
  chunkSize: DEFAULT_UPLOAD_CHUNK_SIZE,
  signal,
  onProgress: (loaded, total) => { /* 更新进度 */ },
  uploadChunk: async ({ chunk, chunkIndex }) => {
    // await fetch(...);
  },
  complete: async () => { /* await fetch 合并 */ },
});`}
          language="tsx"
          showLineNumbers
          copyable
          wrapLongLines
          maxHeight={DOCS_DEMO_CODE_MAX_HEIGHT}
        />
      </section>

      <DocsMessagesSection
        interfaceName="UploadMessages"
        defaultExportName="defaultUploadMessages"
        rows={MESSAGES_UPLOAD}
      />

      <section class="space-y-3">
        <Title level={2}>API</Title>
        <Paragraph class="text-sm text-slate-600 dark:text-slate-400">
          类型 <code class="text-xs">UploadProps</code> 要求{" "}
          <code class="text-xs">action</code> 与{" "}
          <code class="text-xs">requestUpload</code> 至少其一。另导出{" "}
          <code class="text-xs">UploadFile</code>、
          <code class="text-xs">UploadCoreProps</code>、
          <code class="text-xs">formatUploadFileSize</code> 等。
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
              {UPLOAD_API.map((row) => (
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
