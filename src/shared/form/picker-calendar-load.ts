/**
 * 日期浮层里的月历。触发器先出来，点开浮层之前再加载。
 * 本文件只有 `import()`，静态图里没有月历。
 */

type PickerCalendarNavCmp =
  typeof import("./picker-calendar-nav.tsx").PickerCalendarNav;

export let pickerCalendarNav: PickerCalendarNavCmp | undefined;

let inflight: Promise<void> | undefined;

export function ensurePickerCalendarNav(): Promise<void> {
  if (pickerCalendarNav) return Promise.resolve();
  inflight ??= import("./picker-calendar-nav.tsx").then((m) => {
    pickerCalendarNav = m.PickerCalendarNav;
  });
  return inflight;
}
