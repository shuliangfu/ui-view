/**
 * Alert / NoticeBar 的关闭确认。没有 `closeConfirm` 的提示条不加载气泡。
 * 关闭按钮先留在原处；点击后再加载，加载完成前不把确认层挂上。
 */
import { createSignal } from "@dreamer/view";

type PopconfirmCmp =
  typeof import("../../desktop/feedback/Popconfirm.tsx").Popconfirm;

let cached: PopconfirmCmp | null = null;
let inflight: Promise<PopconfirmCmp> | null = null;
const revision = createSignal(0);

/** 读一次版本，加载完成后让当前提示条的渲染 getter 再跑。 */
export function loadedPopconfirm(): PopconfirmCmp | null {
  revision.value;
  return cached;
}

export function ensurePopconfirm(): Promise<PopconfirmCmp> {
  if (cached) return Promise.resolve(cached);
  if (inflight) return inflight;
  inflight = import("../../desktop/feedback/Popconfirm.tsx").then((mod) => {
    cached = mod.Popconfirm;
    revision.value++;
    return mod.Popconfirm;
  }).finally(() => {
    inflight = null;
  });
  return inflight;
}
