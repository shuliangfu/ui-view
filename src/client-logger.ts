/**
 * 组件运行时警告用的 `@dreamer/logger` 实例（client 入口，浏览器与 SSR 均可用）。
 * 组件原先直接调用 `console.warn`，统一改为经 logger 输出。
 */
import { createLogger } from "@dreamer/logger/client";

export const uiViewClientLogger = createLogger();
