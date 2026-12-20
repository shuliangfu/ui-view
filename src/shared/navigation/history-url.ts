/**
 * Query-only URL write.
 *
 * dweb wraps the `history.replaceState` instance method and holds the
 * `html` / `body` class until the next route render. A search-only update
 * never renders a route, so the hold stays and a later theme class change
 * is reverted. The wrapper is on the instance. `History.prototype.replaceState`
 * stays the native method, so calling it updates the URL without starting
 * that hold. Applications do not register anything for this.
 */
type ReplaceState = (data: unknown, unused: string, url?: string) => void;

type HistoryHost = {
  history?: { state?: unknown; replaceState: ReplaceState };
  History?: { prototype: { replaceState?: ReplaceState } };
};

/** Write `url` with the native `history.replaceState`. */
export function replaceHistoryUrl(url: string, state?: unknown): void {
  const g = globalThis as HistoryHost;
  const hist = g.history;
  if (!hist || typeof hist.replaceState !== "function") return;
  const data = state === undefined ? (hist.state ?? null) : state;
  const proto = g.History?.prototype?.replaceState;
  const fn = typeof proto === "function" ? proto : hist.replaceState;
  fn.call(hist, data, "", url);
}
