/**
 * 按勾选范围下载地图。点按钮后在弹窗里用 Tree 勾选。
 * 世界和各国都能勾。国家和省只含这一级。
 * 中国的市会由接口附带该市已准备好的区县和乡镇界。
 */
import { createEffect, createSignal, getDocument } from "@dreamer/view";
import { Button, Paragraph } from "@dreamer/ui-view/basic";
import { Tree, type TreeNode } from "@dreamer/ui-view/data-display";
import { Modal } from "@dreamer/ui-view/feedback";
import {
  countryEntries,
  defaultLoadMap,
  loadMapFrom,
  type RegionEntry,
  subregionRows,
} from "@dreamer/ui-view/charts";

const localMap = loadMapFrom("/assets/geo");

function load(
  req: { level: "world" | "country" | "province"; regionId: string },
) {
  return localMap(req).catch(() => defaultLoadMap(req));
}

const pickerOpen = createSignal(false);
const nodes = createSignal<TreeNode[] | null>(null);
const loadError = createSignal("");
const expanded = createSignal<string[]>([]);
const checked = createSignal<string[]>([]);
const busy = createSignal(false);
const message = createSignal("");
const inflight = new Map<string, Promise<void>>();
let lastChecked = new Set<string>();

function pending(key: string): TreeNode {
  return {
    key: `${key}\0pending`,
    title: "正在加载…",
    isLeaf: true,
    checkable: false,
    selectable: false,
  };
}

function titled(row: RegionEntry): string {
  return `${row.name}  ${row.regionId}`;
}

function branch(row: RegionEntry): TreeNode {
  return {
    key: row.regionId,
    title: titled(row),
    isLeaf: false,
    children: [pending(row.regionId)],
  };
}

function leaf(row: RegionEntry): TreeNode {
  return { key: row.regionId, title: titled(row), isLeaf: true };
}

function findNode(list: TreeNode[], key: string): TreeNode | undefined {
  for (const node of list) {
    if (node.key === key) return node;
    const found = node.children ? findNode(node.children, key) : undefined;
    if (found) return found;
  }
  return undefined;
}

function updateNode(
  list: TreeNode[],
  key: string,
  next: TreeNode,
): TreeNode[] {
  return list.map((node) => {
    if (node.key === key) return next;
    if (!node.children) return node;
    return { ...node, children: updateNode(node.children, key, next) };
  });
}

/** 国家、省才有下级。市是叶子，区县由打包接口附带。 */
function childRequest(
  key: string,
): { level: "country" | "province"; regionId: string } | null {
  if (key === "100000" || /^[A-Z]{3}$/.test(key)) {
    return { level: "country", regionId: key };
  }
  if (/^\d{6}$/.test(key) && key.endsWith("0000")) {
    return { level: "province", regionId: key };
  }
  if (key.split(":").length === 2) return { level: "province", regionId: key };
  return null;
}

function hasRealChildren(node: TreeNode): boolean {
  return !!node.children?.some((child) => !child.key.includes("\0"));
}

function ensure(key: string): Promise<void> {
  const existing = inflight.get(key);
  if (existing) return existing;
  const job = loadChildren(key);
  inflight.set(key, job);
  void job.finally(() => {
    if (inflight.get(key) === job) inflight.delete(key);
  });
  return job;
}

async function loadChildren(key: string) {
  const req = childRequest(key);
  const current = findNode(nodes() ?? [], key);
  if (!req || !current || current.isLeaf || hasRealChildren(current)) return;
  try {
    const data = await load(req);
    const rows = subregionRows(req.regionId, data).filter((row) =>
      row.regionId !== key && row.regionId !== ""
    );
    const cities = req.level === "province";
    const children = rows.map((row) => cities ? leaf(row) : branch(row));
    const base = nodes() ?? [];
    const found = findNode(base, key) ?? current;
    nodes.value = children.length === 0
      ? updateNode(base, key, { ...found, isLeaf: true, children: undefined })
      : updateNode(base, key, { ...found, isLeaf: false, children });
  } catch (err) {
    const base = nodes() ?? [];
    const found = findNode(base, key);
    if (!found) return;
    nodes.value = updateNode(base, key, {
      ...found,
      children: [{
        key: `${key}\0err`,
        title: err instanceof Error ? err.message : "加载失败",
        isLeaf: true,
        checkable: false,
        selectable: false,
      }],
    });
  }
}

function onExpand(keys: string[]) {
  for (const key of keys) void ensure(key);
}

async function mapPool(
  items: string[],
  limit: number,
  run: (id: string) => Promise<void>,
) {
  let index = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (index < items.length) {
        const id = items[index];
        index += 1;
        await run(id);
      }
    },
  );
  await Promise.all(workers);
}

/** 勾选父级后把还没加载的下级补进勾选。已在树上的子级由 Tree 自己级联。 */
async function cascadeCheck(key: string) {
  await ensure(key);
  const node = findNode(nodes() ?? [], key);
  const childKeys = (node?.children ?? [])
    .map((child) => child.key)
    .filter((id) => !id.includes("\0"));
  if (!checked().includes(key)) return;
  if (childKeys.length > 0) {
    const merged = new Set(checked());
    if (!merged.has(key)) return;
    for (const id of childKeys) merged.add(id);
    lastChecked = merged;
    checked.value = [...merged];
  }
  const branches = childKeys.filter((id) => childRequest(id) != null);
  await mapPool(branches, 4, (id) => cascadeCheck(id));
}

function onCheck(keys: string[]) {
  const next = keys.filter((id) => !id.includes("\0"));
  const added = next.filter((id) => !lastChecked.has(id));
  lastChecked = new Set(next);
  checked.value = next;
  for (const key of added) {
    if (childRequest(key) == null) continue;
    void cascadeCheck(key);
  }
}

function selectedIds(): string[] {
  return checked().filter((id) => !id.includes("\0"));
}

async function download() {
  const ids = selectedIds();
  if (ids.length === 0 || busy()) return;
  busy.value = true;
  message.value = "";
  try {
    const res = await fetch("/api/geo-data", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    if (!res.ok) {
      message.value = await res.text();
      return;
    }
    const blob = await res.blob();
    const doc = getDocument();
    if (!doc) return;
    const url = URL.createObjectURL(blob);
    const link = doc.createElement("a");
    link.href = url;
    link.download = "ui-view-geo.zip";
    link.click();
    URL.revokeObjectURL(url);
    const packed = res.headers.get("X-Geo-Files") ?? "";
    const absent = res.headers.get("X-Geo-Missing") ?? "0";
    message.value = absent === "0"
      ? `已打包 ${packed} 个文件`
      : `已打包 ${packed} 个文件，${absent} 个还没准备好，清单在压缩包里`;
  } catch (err) {
    message.value = err instanceof Error ? err.message : "下载失败";
  } finally {
    busy.value = false;
  }
}

export function GeoDataPicker() {
  createEffect(() => {
    const shown = pickerOpen();
    if (!shown || getDocument() == null || nodes() != null) return;
    void load({ level: "world", regionId: "" }).then(
      (data) => {
        const rows = countryEntries(data);
        const china = rows.find((row) => row.regionId === "100000");
        const rest = rows.filter((row) => row.regionId !== "100000");
        nodes.value = [
          { key: "world", title: "世界", isLeaf: true },
          ...(china ? [branch(china)] : []),
          ...rest.map(branch),
        ];
      },
      (err: unknown) => {
        loadError.value = err instanceof Error ? err.message : "国家加载失败";
        nodes.value = [{ key: "world", title: "世界", isLeaf: true }];
      },
    );
  });

  return (
    <div>
      <Button
        type="button"
        variant="primary"
        onClick={() => {
          pickerOpen.value = true;
        }}
      >
        下载地图数据
      </Button>
      <Modal
        open={pickerOpen}
        onClose={() => {
          pickerOpen.value = false;
        }}
        title="选择地图数据"
        width="lg"
        footer={() => {
          const count = selectedIds().length;
          const packing = busy();
          const note = message();
          return (
            <div class="flex w-full flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="primary"
                disabled={packing || count === 0}
                onClick={() => download()}
              >
                {packing ? "正在打包…" : `下载所选（${count}）`}
              </Button>
              <Button
                type="button"
                variant="default"
                onClick={() => {
                  pickerOpen.value = false;
                }}
              >
                取消
              </Button>
              {note
                ? (
                  <span class="text-sm text-slate-500 dark:text-slate-400">
                    {note}
                  </span>
                )
                : null}
            </div>
          );
        }}
      >
        {() => {
          const data = nodes();
          const err = loadError();
          return (
            <div class="space-y-3">
              <Paragraph>
                勾选父级会连同下面的省和市一起勾上。每一行撑满，方便点选。勾选中国的市，还会带上该市已经准备好的区县和乡镇界。解压到自己的网站后，用
                mapDataUrl 指向该目录。
              </Paragraph>
              {data == null
                ? <p class="text-sm text-slate-500">正在加载国家…</p>
                : (
                  <div class="max-h-[50vh] overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-600">
                    {err
                      ? <p class="px-2 py-1 text-sm text-rose-600">{err}</p>
                      : null}
                    <Tree
                      treeData={data}
                      checkable
                      blockNode
                      expandedKeys={expanded}
                      onExpand={onExpand}
                      checkedKeys={checked}
                      onCheck={onCheck}
                    />
                  </div>
                )}
            </div>
          );
        }}
      </Modal>
    </div>
  );
}
