/**
 * Markdown 预览的解析入口。单独成文件再由编辑器动态导入。
 *
 * 不要在编辑器里直接 `import("@dreamer/markdown")`。esbuild 会按这个说明符
 * 生成 `markdown@^1.1-*.js`。文档站只交付文件名由字母、数字、下划线和横线
 * 组成的客户端 chunk，这种名字不会被送出，预览会一直停在失败提示。
 */
export { parse } from "@dreamer/markdown";
