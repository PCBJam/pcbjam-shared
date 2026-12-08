/**
 * KicadDoc ⇄ Y.Doc building blocks (ysync 0008) — a PURE LIBRARY over yjs.
 *
 * Deliberately NOT transport-aware: nothing here subscribes (`observeDeep`),
 * constructs providers, or owns lifecycle/origin policy. The runtime (the GPL
 * standalone's thin reconciler) does:
 *
 *   const items = kicadItemsMap(ydoc);
 *   items.observeDeep((events, txn) => {
 *     if (txn.origin === MY_ORIGIN) return;            // runtime's echo policy
 *     const delta = deltaFromYEvents(items, events);   // default onChange impl
 *     if (!isEmptyKicadDelta(delta)) applyToEditor(delta);
 *   });
 *
 * Y shape (namespaced `kdoc_*` so it can coexist with the legacy scalar "items"
 * map during migration):
 *
 *   kdoc_meta    Y.Map    { root: string, sexprVersion: number }  (form name + encoding)
 *   kdoc_items   Y.Map    uuid → Y.Map { type: string, parent: string|null, body }
 *   kdoc_layout  Y.Array  Slot[] (plain JSON entries, root form order)
 *
 * Body granularity is versioned (`kdoc_meta.sexprVersion`, ysync 0009):
 *   v1 (absent/1): `body` is ONE plain-JSON `Slot[]` → item-level merge; any
 *     edit rewrites the whole body (LWW drops concurrent same-item edits).
 *   v2: `body` is a keyed NODE MAP (see `kicad-y2.ts`) → field-level merge;
 *     concurrent edits of different slots of one item both survive, and gc-off
 *     retained growth per edit is ~the changed fields.
 * READERS support both (the body's type discriminates: plain array = v1, Y.Map
 * = v2). WRITERS never mix: every write path resolves the doc's version first
 * and writes only that shape; a fresh doc is stamped `SEXPR_VERSION_CURRENT`.
 * The flatten step (0007) additionally gives per-pad / per-field / per-pin
 * granularity because those ARE separate items.
 */

import * as Y from "yjs";
import {
  assertKicadDoc,
  duplicateLayoutIndices,
  missingRootInsertIndex,
  unreferencedRoots,
  kicadItemSchema,
  libSymbolsFromLayout,
  SCH_ROOT_CONTEXT_HEADS,
  SCH_ROOT_EMBEDDED_HEADS,
  slotFromSexpr,
  type KicadDoc,
  type KicadItem,
  type Slot,
} from "./kicad-doc.js";
import { emptyKicadDelta, type KicadDelta } from "./kicad-delta.js";
import { merge3Slots } from "./layout-merge.js";
import { Y_KDOC_COMMENTS } from "./comments-wire.js";
import {
  nodeFromSlots,
  SEXPR_VERSION_CURRENT,
  slotsFromNode,
  pruneItemRefFromNode,
  patchNodeFromSlots,
  updateNodeFromSlots,
  Y_KDOC_SEXPR_VERSION,
} from "./kicad-y2.js";

export const Y_KDOC_META = "kdoc_meta";
export const Y_KDOC_ITEMS = "kdoc_items";
export const Y_KDOC_LAYOUT = "kdoc_layout";
/**
 * Embedded library definitions (miss 08): lib id → `(symbol …)` definition
 * text. A dedicated Y.Map so concurrent placements of DIFFERENT symbols merge
 * per definition instead of LWW-clobbering one layout slot. The layout's
 * `lib_symbols` slot is kept EMPTY in the doc; `yToDoc` re-injects the map's
 * definitions (sorted by lib id — the same order KiCad's writer emits).
 */
export const Y_KDOC_LIBSYMBOLS = "kdoc_libsymbols";
/** kdoc_meta key holding the winning seeder's nonce (see `seedDocToY`). */
export const Y_KDOC_SEED_NONCE = "seedNonce";
/**
 * kdoc_meta key marking a doc that was INITIALIZED with document content
 * (ysync 0012 #5): stamped by every full seed (`docToY` — file seed, runner
 * at-rest seed, compaction's rebuild, validity revert) and by the editor-
 * snapshot seed. Durable, unlike `seedNonce` (race arbitration state that
 * compaction deliberately drops): it is what tells a legitimately EMPTIED doc
 * from a hollow one after any epoch change.
 */
export const Y_KDOC_INITIALIZED = "initialized";

export type KicadYItems = Y.Map<Y.Map<unknown>>;

/** The doc's flattened item map (uuid → item Y.Map). */
export function kicadItemsMap(ydoc: Y.Doc): KicadYItems {
  return ydoc.getMap<Y.Map<unknown>>(Y_KDOC_ITEMS);
}

/** The doc's embedded library definitions (lib id → definition text). */
export function kicadLibSymbolsMap(ydoc: Y.Doc): Y.Map<string> {
  return ydoc.getMap<string>(Y_KDOC_LIBSYMBOLS);
}

/**
 * The doc's s-expr encoding version (`kdoc_meta.sexprVersion`); absent = 1
 * (every doc predating ysync 0009 is v1). See `SEXPR_VERSION_SUPPORTED`.
 */
export function ydocSexprVersion(ydoc: Y.Doc): number {
  const v = ydoc.getMap(Y_KDOC_META).get(Y_KDOC_SEXPR_VERSION);
  return typeof v === "number" ? v : 1;
}

/**
 * The version WRITES must use, resolved (and for a fresh doc, stamped) inside
 * the calling transaction: an explicit `sexprVersion` wins; a doc with state
 * but no version predates versioning = v1; an empty doc starts at CURRENT.
 * Writers never mix — a doc is written in its own version only (§5).
 */
function resolveWriteVersion(ydoc: Y.Doc): number {
  const meta = ydoc.getMap(Y_KDOC_META);
  const v = meta.get(Y_KDOC_SEXPR_VERSION);
  if (typeof v === "number") return v;
  if (ydocHasState(ydoc)) return 1;
  meta.set(Y_KDOC_SEXPR_VERSION, SEXPR_VERSION_CURRENT);
  return SEXPR_VERSION_CURRENT;
}

/** An item's body as plain slots, whatever its stored shape (v1/v2). */
function bodySlots(ym: Y.Map<unknown>): Slot[] {
  const body = ym.get("body");
  if (body instanceof Y.Map) return slotsFromNode(body);
  return (body as Slot[]) ?? [];
}

/** Read one item Y.Map back into a validated `KicadItem`. */
export function yToItem(ym: Y.Map<unknown>): KicadItem {
  return kicadItemSchema.parse({
    type: ym.get("type"),
    parent: ym.get("parent") ?? null,
    body: bodySlots(ym),
  });
}

/**
 * `yToItem` without the zod parse — the observer HOT PATH (opt 12): the
 * schema walk of every body tree dominated remote-batch cost at scale. Y item
 * content is written exclusively by this module's writers from already-validated
 * sources (the wire parse zod-validates at the trust boundary; seed/materialize
 * paths keep the checked read).
 */
export function yToItemUnchecked(ym: Y.Map<unknown>): KicadItem {
  return {
    type: (ym.get("type") as string) ?? "",
    parent: (ym.get("parent") as string | null) ?? null,
    body: bodySlots(ym),
  };
}

/**
 * Merge library definitions into `kdoc_libsymbols` (additive, LWW per id).
 * Used by the runtime when a wire blob carries `(lib_symbols …)` context.
 */
export function upsertLibSymbolsToY(
  ydoc: Y.Doc,
  defs: Record<string, string>,
  origin?: unknown,
): void {
  if (Object.keys(defs).length === 0) return;
  ydoc.transact(() => {
    const libs = kicadLibSymbolsMap(ydoc);
    for (const [id, def] of Object.entries(defs)) {
      if (libs.get(id) !== def) libs.set(id, def);
    }
  }, origin);
}

/**
 * Upsert an item into the items map, writing only what changed, in the doc's
 * body encoding (`version`). A NEW item is populated before `items.set` so a
 * concurrent create of the same uuid LWWs wholesale (double-seed, §3.6). A
 * body of the WRONG shape for `version` (post-conversion straggler) is
 * replaced wholesale — writers never mix shapes within one doc.
 */
function upsertYItem(
  items: KicadYItems,
  uuid: string,
  item: KicadItem,
  version: number,
  base?: Slot[],
): void {
  const existing = items.get(uuid);
  if (!existing) {
    const ym = new Y.Map<unknown>();
    ym.set("type", item.type);
    ym.set("parent", item.parent);
    ym.set("body", version >= 2 ? nodeFromSlots(item.body) : item.body);
    items.set(uuid, ym);
    return;
  }
  const ym = existing;
  if (ym.get("type") !== item.type) ym.set("type", item.type);
  if ((ym.get("parent") ?? null) !== item.parent) ym.set("parent", item.parent);
  const body = ym.get("body");
  if (version >= 2) {
    if (body instanceof Y.Map) {
      // The v2 differ (kicad-y2.ts): baseline-relative when the writer says
      // what it diffed from (0012 #2), else the whole body against the doc.
      if (base) patchNodeFromSlots(body, base, item.body);
      else updateNodeFromSlots(body, item.body);
    } else {
      ym.set("body", nodeFromSlots(item.body));
    }
  } else if (body instanceof Y.Map) {
    ym.set("body", item.body);
  } else if (JSON.stringify(body) !== JSON.stringify(item.body)) {
    // v1: body is one plain-JSON value (item-level merge) — compare to skip no-ops.
    ym.set("body", item.body);
  }
}

/**
 * Seed (or re-seed) a Y.Doc from a `KicadDoc` in one transaction. Removes items
 * absent from `doc`, upserts the rest, replaces layout + meta. Tag `origin` so the
 * runtime's observers can recognize the write as their own.
 */
export function docToY(doc: KicadDoc, ydoc: Y.Doc, origin?: unknown): void {
  assertKicadDoc(doc);
  ydoc.transact(() => {
    const version = resolveWriteVersion(ydoc); // before the root write marks the doc non-empty
    const meta = ydoc.getMap(Y_KDOC_META);
    meta.set("root", doc.root);
    if (meta.get(Y_KDOC_INITIALIZED) !== true) meta.set(Y_KDOC_INITIALIZED, true);
    const items = kicadItemsMap(ydoc);
    for (const uuid of [...items.keys()]) {
      if (!(uuid in doc.items)) items.delete(uuid);
    }
    for (const [uuid, item] of Object.entries(doc.items)) {
      upsertYItem(items, uuid, item, version);
    }
    // Library definitions live in their own per-id map (see Y_KDOC_LIBSYMBOLS);
    // the layout keeps an EMPTY lib_symbols slot as the injection point.
    const defs = libSymbolsFromLayout(doc.layout, doc.items);
    const libs = kicadLibSymbolsMap(ydoc);
    for (const id of [...libs.keys()]) {
      if (!(id in defs)) libs.delete(id);
    }
    for (const [id, def] of Object.entries(defs)) {
      if (libs.get(id) !== def) libs.set(id, def);
    }
    const layoutOut = doc.layout.map(
      (s): Slot => ("k" in s && s.k === "lib_symbols" ? { k: s.k, v: [] } : s),
    );
    const layout = ydoc.getArray<Slot>(Y_KDOC_LAYOUT);
    layout.delete(0, layout.length);
    layout.insert(0, layoutOut);
  }, origin);
}

/**
 * Seed a Y.Doc from a `KicadDoc` with DOUBLE-SEED ARBITRATION (bug 06). The
 * seed-vs-adopt decision is a client-side check-then-act, so two clients opening
 * the same fresh room can both observe "empty" and both seed. `kdoc_meta` and
 * `kdoc_items` converge per key (Y.Map LWW), but `kdoc_layout` is a Y.Array:
 * both insert sequences survive the merge and every root renders twice, forever.
 *
 * This writes `nonce` into `kdoc_meta.seedNonce` in the same transaction as the
 * seed and returns a RETRACTOR that surgically deletes exactly the layout slots
 * this seed inserted (identified by insertion id — this client, this clock
 * window — so slots appended by later edits are untouched). The runtime watches
 * `seedNonce`: when the merged value is a FOREIGN nonce, this client's seed lost
 * the LWW race and it calls the retractor; the winner's sequence remains as the
 * single clean layout.
 */
export function seedDocToY(
  doc: KicadDoc,
  ydoc: Y.Doc,
  origin: unknown,
  nonce: string,
): () => void {
  const clientId = ydoc.clientID;
  const before = Y.getState(ydoc.store, clientId);
  ydoc.transact(() => {
    docToY(doc, ydoc, origin);
    ydoc.getMap(Y_KDOC_META).set(Y_KDOC_SEED_NONCE, nonce);
  }, origin);
  const after = Y.getState(ydoc.store, clientId);

  return () => {
    const layout = ydoc.getArray<Slot>(Y_KDOC_LAYOUT);
    // Walk the Y.Array's item chain to find OUR seed's inserts by insertion id.
    // (Internal yjs structures — Item.id/.deleted/.countable — are stable across
    // the pinned yjs major and covered by the double-seed regression tests.)
    interface YItemNode {
      id: { client: number; clock: number };
      length: number;
      deleted: boolean;
      countable: boolean;
      right: YItemNode | null;
    }
    ydoc.transact(() => {
      const ranges: Array<[number, number]> = [];
      let idx = 0;
      let node = (layout as unknown as { _start: YItemNode | null })._start;
      for (; node; node = node.right) {
        if (node.deleted || !node.countable) continue;
        if (
          node.id.client === clientId &&
          node.id.clock >= before &&
          node.id.clock < after
        ) {
          ranges.push([idx, node.length]);
        }
        idx += node.length;
      }
      for (const [start, len] of ranges.reverse()) layout.delete(start, len);
    }, origin);
  };
}

/**
 * Build a standalone, at-rest ydoc from a `KicadDoc` (load-path-rework 0004
 * §2.4): the runner installs one for every resaved KiCad document so a file
 * nobody has opened yet still has a ydoc to y-sync from. Seeds exactly like a
 * client's file seed — meta + layout + items via `docToY`, `seedNonce`
 * stamped in the same transaction so the result is never `ydocIsHollow` —
 * and returns the encoded state (v1 update) ready for `.ydoc` storage.
 */
export function kicadDocToYdocUpdate(doc: KicadDoc, nonce: string): Uint8Array {
  const ydoc = new Y.Doc();
  try {
    seedDocToY(doc, ydoc, "seed", nonce);
    return Y.encodeStateAsUpdate(ydoc);
  } finally {
    ydoc.destroy();
  }
}

// --- validity revert (kicad-validity 0001 B2) --------------------------------
// `kdoc_meta` marker a backend writes alongside a validity revert, so clients
// can surface "this document was rolled back" (observed like seedNonce).
export const Y_KDOC_REVERT_NONCE = "revertNonce";
export const Y_KDOC_REVERT_REASON = "revertReason";
export const Y_KDOC_REVERT_AT = "revertedAt";

/**
 * Apply a `KicadDoc` snapshot over a Y.Doc as a FORWARD operation, touching
 * only what differs: items absent from `doc` are deleted, the rest go through
 * `upsertYItem`'s no-op skip (v2 slot differ), lib defs sync per id, and the
 * layout is replaced only when it differs at all (wholesale — layout is one
 * ordered sequence; per-group patching can't restore item order). Unchanged
 * state keeps its history/attribution untouched — the property a validity
 * revert needs (kicad-validity 0001 §4.4).
 */
export function upsertDocToY(doc: KicadDoc, ydoc: Y.Doc, origin?: unknown): void {
  assertKicadDoc(doc);
  ydoc.transact(() => {
    const version = resolveWriteVersion(ydoc);
    const meta = ydoc.getMap(Y_KDOC_META);
    if (meta.get("root") !== doc.root) meta.set("root", doc.root);
    if (meta.get(Y_KDOC_INITIALIZED) !== true) meta.set(Y_KDOC_INITIALIZED, true);

    const items = kicadItemsMap(ydoc);
    for (const uuid of [...items.keys()]) {
      if (!(uuid in doc.items)) items.delete(uuid);
    }
    for (const [uuid, item] of Object.entries(doc.items)) {
      upsertYItem(items, uuid, item, version);
    }

    const defs = libSymbolsFromLayout(doc.layout, doc.items);
    const libs = kicadLibSymbolsMap(ydoc);
    for (const id of [...libs.keys()]) {
      if (!(id in defs)) libs.delete(id);
    }
    for (const [id, def] of Object.entries(defs)) {
      if (libs.get(id) !== def) libs.set(id, def);
    }

    const target = doc.layout.map(
      (s): Slot => ("k" in s && s.k === "lib_symbols" ? { k: s.k, v: [] } : s),
    );
    const layout = ydoc.getArray<Slot>(Y_KDOC_LAYOUT);
    if (JSON.stringify(layout.toArray()) !== JSON.stringify(target)) {
      layout.delete(0, layout.length);
      layout.insert(0, target);
    }
  }, origin);
}

/** Transaction origin tag for validity-revert writes. */
export const KICAD_VALIDITY_REVERT_ORIGIN = "kicad-validity-revert";

/**
 * Merge encoded Yjs updates into one (Y.mergeUpdates verbatim — re-exported so
 * yjs-free backends can compose `checkpoint + buffered frames` for the
 * bisect-blame pass, kicad-validity 0001 §4.5). Updates are idempotent, so
 * frames already contained in the base merge as no-ops.
 */
export function mergeYUpdates(updates: Uint8Array[]): Uint8Array {
  return Y.mergeUpdates(updates);
}

/**
 * Compute the incremental Yjs update that reverts a doc's CONTENT to a
 * known-good checkpoint — CRDT merges are monotonic, so a rollback must be a
 * forward operation (kicad-validity 0001 §4.4). Both inputs are encoded state
 * updates (`.ydoc` blob / `/room/state` shape). Returns the update to apply to
 * the live room (it carries only the differing slots plus the revert marker in
 * `kdoc_meta`), or null when the content already equals the checkpoint.
 * Pure — the backend calls this without importing yjs itself.
 */
export function computeRevertUpdate(opts: {
  current: Uint8Array;
  good: Uint8Array;
  nonce: string;
  reason: string;
  /** ISO timestamp for the marker (caller-supplied to keep this pure). */
  at: string;
}): Uint8Array | null {
  const goodDoc = ydocUpdateToKicadDoc(opts.good);
  const ydoc = new Y.Doc();
  try {
    Y.applyUpdate(ydoc, opts.current);
    const sv = Y.encodeStateVector(ydoc);
    upsertDocToY(goodDoc, ydoc, KICAD_VALIDITY_REVERT_ORIGIN);
    // A no-op upsert encodes as the empty 2-byte diff — content already equals
    // the checkpoint; no revert, no marker.
    if (Y.encodeStateAsUpdate(ydoc, sv).length <= 2) return null;
    ydoc.transact(() => {
      const meta = ydoc.getMap(Y_KDOC_META);
      meta.set(Y_KDOC_REVERT_NONCE, opts.nonce);
      meta.set(Y_KDOC_REVERT_REASON, opts.reason);
      meta.set(Y_KDOC_REVERT_AT, opts.at);
    }, KICAD_VALIDITY_REVERT_ORIGIN);
    return Y.encodeStateAsUpdate(ydoc, sv);
  } finally {
    ydoc.destroy();
  }
}

/**
 * Whether a Y.Doc has been seeded with document state at all. `docToY` always
 * writes `kdoc_meta.root` and `kdoc_layout`, so a seeded doc is detectable even
 * when it has NO uuid items — which is the case for drawing sheets
 * (`.kicad_wks`, pl_editor) and any file whose elements carry no `(uuid …)`.
 * Callers must use THIS (not `kicadItemsMap(doc).size`) to tell an empty room
 * from a populated one, or such docs look empty and never get adopted.
 */
export function ydocHasState(ydoc: Y.Doc): boolean {
  return (
    kicadItemsMap(ydoc).size > 0 ||
    ydoc.getArray<Slot>(Y_KDOC_LAYOUT).length > 0 ||
    ydoc.getMap(Y_KDOC_META).get("root") !== undefined
  );
}

/**
 * A doc that carries layout/meta but ZERO items and was never initialized
 * (neither `initialized` nor a legacy `seedNonce`): the footprint left by a
 * layout-only write (`syncLayoutToY` from a save-all) into a room nobody had
 * entered yet. Such a doc must be treated as EMPTY by every "adopt the doc"
 * decision — adopting it would remove every item on the editor's screen — and
 * as "nothing to serve" by materialization, which would otherwise render a
 * title-block-only file.
 *
 * An INITIALIZED doc with zero items is NOT hollow: a sheet the user emptied,
 * or a drawing sheet (no uuid items at all). It stays authoritative — served,
 * adopted, never re-seeded from an older file (ysync 0012 #4/#5).
 */
export function ydocIsHollow(ydoc: Y.Doc): boolean {
  if (!ydocHasState(ydoc) || kicadItemsMap(ydoc).size > 0) return false;
  const meta = ydoc.getMap(Y_KDOC_META);
  return meta.get(Y_KDOC_INITIALIZED) !== true && meta.get(Y_KDOC_SEED_NONCE) === undefined;
}

/** Read the full `KicadDoc` back out of a Y.Doc (validated). */
export function yToDoc(ydoc: Y.Doc): KicadDoc {
  const root = ydoc.getMap(Y_KDOC_META).get("root") as string;
  const items: Record<string, KicadItem> = {};
  // Unchecked per-item read: the whole-doc structural check at the end walks
  // every item anyway — the per-item zod parse here was a redundant second
  // full-document walk (~800ms on a 3k-item board).
  kicadItemsMap(ydoc).forEach((ym, uuid) => {
    items[uuid] = yToItemUnchecked(ym);
  });
  const layout = ydoc.getArray<Slot>(Y_KDOC_LAYOUT).toArray();

  // Re-inject the library definitions into the layout's lib_symbols slot
  // (sorted by lib id — the order KiCad's own writer produces, since its lib
  // cache is a sorted map).
  const libs = kicadLibSymbolsMap(ydoc);
  if (libs.size > 0) {
    const defSlots = [...libs.keys()]
      .sort()
      .map((id) => slotFromSexpr(libs.get(id)!, items));
    const at = layout.findIndex((s) => "k" in s && s.k === "lib_symbols");
    const slot: Slot = { k: "lib_symbols", v: defSlots };
    if (at >= 0) {
      layout[at] = slot;
    } else {
      const firstItem = layout.findIndex((s) => "item" in s);
      layout.splice(firstItem < 0 ? layout.length : firstItem, 0, slot);
    }
  }

  return assertKicadDoc({ root, items, layout });
}

/**
 * Rebuild a `KicadDoc` directly from a persisted Yjs state update (the bytes
 * `Y.encodeStateAsUpdate` produces — what the sync server stores in the `.ydoc`
 * blob or returns for a live room). Lets a backend materialize a file from a
 * stored room without importing `yjs` itself (the Y.Doc is constructed and
 * discarded here). Pair with `docToFile` to get the KiCad s-expr.
 */
export function ydocUpdateToKicadDoc(update: Uint8Array): KicadDoc {
  return ydocUpdateToKicadDocInfo(update).doc;
}

/**
 * `ydocUpdateToKicadDoc` plus the doc's hollow status (`ydocIsHollow`), read
 * from the same one-shot Y.Doc so a backend can decide "serve this" vs "fall
 * back to the raw file" without a second decode (ysync 0012 #4).
 */
export function ydocUpdateToKicadDocInfo(update: Uint8Array): { doc: KicadDoc; hollow: boolean } {
  const ydoc = new Y.Doc();
  try {
    Y.applyUpdate(ydoc, update);
    return { doc: yToDoc(ydoc), hollow: ydocIsHollow(ydoc) };
  } finally {
    ydoc.destroy();
  }
}

/** Deep-clone a Y value tree (Y.Map / Y.Array / plain JSON leaves). */
function cloneYValue(v: unknown): unknown {
  if (v instanceof Y.Map) {
    const m = new Y.Map<unknown>();
    v.forEach((val, k) => m.set(k, cloneYValue(val)));
    return m;
  }
  if (v instanceof Y.Array) {
    const a = new Y.Array<unknown>();
    a.insert(0, v.toArray().map(cloneYValue));
    return a;
  }
  return v;
}

/**
 * Root types a kdoc room can hold BESIDES the kdoc itself. A version
 * conversion / compaction rebuilds the doc from materialized state, so
 * anything not listed here would be silently DROPPED — every new root type
 * added to room docs must be registered here.
 */
const KDOC_EXTRA_ROOT_MAPS = [Y_KDOC_COMMENTS];

/**
 * Whether a transaction touched the kdoc CONTENT — anything the file render
 * (`docToFile`) reads — as opposed to only the extra root maps
 * (`KDOC_EXTRA_ROOT_MAPS`: comments) that ride the same doc but never reach
 * the `.kicad_*` text. The sync server's save path uses this to decide
 * whether a persisted state needs a validity check (kicad-validity 0002): a
 * comment op is a doc update and therefore a save, but it cannot change the
 * lint verdict. Unknown roots count as content — an unregistered root is
 * linted rather than silently skipped.
 */
export function transactionTouchesKdocContent(tr: Y.Transaction): boolean {
  const extras = new Set<unknown>();
  for (const name of KDOC_EXTRA_ROOT_MAPS) {
    const root = tr.doc.share.get(name);
    if (root) extras.add(root);
  }
  for (const changed of tr.changed.keys()) {
    let type: Y.AbstractType<Y.YEvent<Y.AbstractType<unknown>>> = changed;
    // Walk to the root type: only integrated items have a parent type.
    while (type._item !== null) {
      const parent = type._item.parent;
      if (!(parent instanceof Y.AbstractType)) break;
      type = parent;
    }
    if (!extras.has(type)) return true;
  }
  return false;
}

export interface YdocCompaction {
  /** The replacement state update (a fresh doc — new epoch, new clientIDs). */
  update: Uint8Array;
  fromVersion: number;
  reason: "version-upgrade" | "compaction";
}

/**
 * The ysync 0009 §5 conversion point, for the sync server's read-file hook
 * (`BoardRoom.onLoad` — the provably safe epoch boundary: clients never
 * persist ydocs locally and onLoad runs before any client syncs). Given a
 * persisted state update:
 *
 *  - a doc written in an OLDER s-expr version is re-seeded as a fresh
 *    `SEXPR_VERSION_CURRENT` doc (`reason: "version-upgrade"`);
 *  - a current-version doc whose blob has bloated past `ratio ×` its compacted
 *    size is re-seeded the same way (`reason: "compaction"` — this is also the
 *    recurring gc-off compaction event, §6);
 *  - anything else returns null: hydrate the blob as-is. That covers docs
 *    NEWER than this build (never downgrade), presence/empty docs, and
 *    editor-snapshot-seeded docs with no `kdoc_meta.root` (not materializable
 *    — they stay on their version, which is consistent for every client).
 *
 * Comment threads (and any `KDOC_EXTRA_ROOT_MAPS` entry) are deep-cloned into
 * the fresh doc; layout arbitration state (`seedNonce`) is deliberately not —
 * it only matters within one concurrent-seed race window. The durable
 * `initialized` marker is re-stamped by `docToY`, so an emptied doc never
 * turns hollow across the epoch boundary (ysync 0012 #5).
 */
export function compactYdocUpdate(
  update: Uint8Array,
  opts: { ratio?: number } = {},
): YdocCompaction | null {
  const ratio = opts.ratio ?? 3;
  const old = readForCompaction(update);
  if (!old) return null;
  const { version } = old;
  const out = new Y.Doc();
  try {
    docToY(old.kdoc, out); // fresh doc → stamped SEXPR_VERSION_CURRENT
    for (const [key, entries] of old.extras) {
      const to = out.getMap<unknown>(key);
      for (const [k, val] of entries) to.set(k, val);
    }
    const compacted = Y.encodeStateAsUpdate(out);
    if (version < SEXPR_VERSION_CURRENT) return { update: compacted, fromVersion: version, reason: "version-upgrade" };
    if (update.length > ratio * compacted.length) return { update: compacted, fromVersion: version, reason: "compaction" };
    return null;
  } finally {
    out.destroy();
  }
}

/**
 * The content of a stored state, without its Y.Doc: a function of its own, so that the old document is garbage by
 * the time the new one is built. Both at once is what a big board's rebuild ran out of memory on (ysync 0015).
 */
function readForCompaction(
  update: Uint8Array,
): { version: number; kdoc: KicadDoc; extras: Array<[string, Array<[string, unknown]>]> } | null {
  const src = new Y.Doc();
  try {
    Y.applyUpdate(src, update);
    const version = ydocSexprVersion(src);
    if (version > SEXPR_VERSION_CURRENT) return null;
    if (src.getMap(Y_KDOC_META).get("root") === undefined) return null;
    const extras = KDOC_EXTRA_ROOT_MAPS.map((key): [string, Array<[string, unknown]>] => [
      key,
      [...src.getMap<unknown>(key)].map(([k, val]): [string, unknown] => [k, cloneYValue(val)]),
    ]).filter(([, entries]) => entries.length > 0);
    return { version, kdoc: yToDoc(src), extras };
  } finally {
    src.destroy();
  }
}

/**
 * Deep-remove every `{item: uuid}` slot from a body (slots recurse through
 * `(k …)` children). Returns the pruned copy, or null when nothing referenced
 * the uuid (so callers can skip a no-op Y write).
 */
function pruneItemRefs(slots: Slot[], uuid: string): Slot[] | null {
  let changed = false;
  const walk = (list: Slot[]): Slot[] =>
    list
      .filter((s) => {
        const drop = typeof s === "object" && "item" in s && s.item === uuid;
        if (drop) changed = true;
        return !drop;
      })
      .map((s) => {
        if (typeof s === "object" && "k" in s) {
          const v = walk(s.v);
          return v === s.v ? s : { k: s.k, v };
        }
        return s;
      });
  const out = walk(slots);
  return changed ? out : null;
}

/**
 * Write a `KicadDelta` into the Y.Doc in one transaction (added/updated upsert,
 * removed delete), tagged with `origin` for the runtime's echo suppression.
 *
 * `kdoc_layout` is the document root's "body" and is kept in step here for ROOT
 * items (children are covered by their parent's body re-emit): new parent-null
 * items get an `{ item: uuid }` slot appended (file position is lost — appended
 * at the end — which is structurally equivalent), and removed uuids have their
 * slots dropped (a stale reference makes `docToFile` throw). Without this,
 * live-edited docs stop being materializable — the "file recoverable from the
 * Y.Doc alone" invariant (ysync 0005) would only hold for the seeded state.
 */
export function applyDeltaToY(ydoc: Y.Doc, delta: KicadDelta, origin?: unknown): void {
  ydoc.transact(() => {
    const version = resolveWriteVersion(ydoc);
    const items = kicadItemsMap(ydoc);
    for (const it of delta.added) upsertYItem(items, it.uuid, it, version);
    for (const it of delta.updated) upsertYItem(items, it.uuid, it, version, it.base);
    for (const uuid of delta.removed) {
      // Before deleting a CHILD item, prune its `{item: uuid}` slot from the
      // surviving parent's body — a dangling reference makes renderItem/docToFile
      // throw, poisoning the room's materialization until the parent is next
      // re-emitted wholesale. Keeps "file recoverable from the Y.Doc alone"
      // unconditionally true, whatever the emitter sent.
      const ym = items.get(uuid);
      const parentUuid = (ym?.get("parent") ?? null) as string | null;
      if (parentUuid !== null) {
        const parentYm = items.get(parentUuid);
        if (parentYm) {
          const body = parentYm.get("body");
          if (body instanceof Y.Map) {
            pruneItemRefFromNode(body, uuid, pruneItemRefs);
          } else {
            const pruned = pruneItemRefs((body ?? []) as Slot[], uuid);
            if (pruned) parentYm.set("body", pruned);
          }
        }
      }
      items.delete(uuid);
    }

    const layout = ydoc.getArray<Slot>(Y_KDOC_LAYOUT);
    // Slots to drop: removed uuids, plus upserts that now have a parent (a kept
    // slot would render the item twice — once at root, once inside the parent).
    const gone = new Set(delta.removed);
    for (const it of [...delta.added, ...delta.updated]) {
      if (it.parent !== null) gone.add(it.uuid);
    }
    if (gone.size) {
      for (let i = layout.length - 1; i >= 0; i--) {
        const slot = layout.get(i);
        if ("item" in slot && gone.has(slot.item)) layout.delete(i, 1);
      }
    }
    const present = new Set<string>();
    for (const slot of layout.toArray()) {
      if ("item" in slot) present.add(slot.item);
    }
    const newRoots = [...delta.added, ...delta.updated]
      .filter((it) => it.parent === null && !present.has(it.uuid))
      .map((it): Slot => ({ item: it.uuid }));
    if (newRoots.length) layout.push(newRoots);
  }, origin);
}

export interface SyncLayoutOptions {
  /**
   * Reconcile only these heads (proposal 21 WP4: a live header emit carries the
   * board header alone — every head it lacks must be left untouched, not read
   * as deleted). `lib_symbols` is skipped too unless listed.
   */
  heads?: ReadonlySet<string>;
  /**
   * The most the merged `embedded_files` group may weigh, serialized (see
   * EMBEDDED_FILES_ROOM_BUDGET). A merge past it is not written, unless it shrinks the
   * group: the doc keeps its files and `onEmbeddedOverBudget` gets the size the group
   * would have had.
   */
  embeddedFilesBudget?: number;
  onEmbeddedOverBudget?: (size: number) => void;
}

/**
 * Coarse non-item layout sync from a freshly SAVED file (miss 08). Item slots
 * belong to the item sync and are never touched; everything else — title block,
 * paper, setup, settings… — reconciles per HEAD KEYWORD: when a head's slot
 * group in the saved file differs from the doc's, the doc's group is replaced
 * wholesale (LWW at head granularity; concurrent edits to DIFFERENT heads
 * merge, same-head edits last-write-win). Coarse but converging — without it a
 * settings edit diverges silently forever, and in ydoc mode the author's own
 * edit is lost on the next open.
 *
 * Deliberate freezes:
 * - `net` (pcbnew's root net table): net-creating edits aren't possible in the
 *   standalone; reconciling a repeated positional head would be guesswork.
 * - `lib_symbols`: routed to the kdoc_libsymbols map instead (ADDITIVE only —
 *   the saved file can't know about a peer's not-yet-applied placement, so
 *   absent defs are kept, never deleted).
 *
 * `baseline` (2026-09-21 audit): the layout this editor last AGREED on — the
 * file it opened, then each file it saved. Remote layout changes never reach
 * the native model, so the saved file still carries this client's load-time
 * settings; comparing it to the doc alone would write those stale values back
 * over a peer's change the user never touched. With a baseline only the heads
 * (and definitions) the file changed RELATIVE TO IT are reconciled — the
 * user's actual edits; everything else in the doc is left to its last writer.
 * Without one the whole file is authoritative (the pre-audit behaviour).
 *
 * Returns true when anything changed.
 */
export function syncLayoutToY(
  fileDoc: KicadDoc,
  ydoc: Y.Doc,
  origin?: unknown,
  baseline?: KicadDoc,
  opts?: SyncLayoutOptions,
): boolean {
  assertKicadDoc(fileDoc);
  const FROZEN = new Set(["net", "lib_symbols"]);
  let changed = false;

  ydoc.transact(() => {
    // lib_symbols → the defs map, additive.
    const defs = opts?.heads && !opts.heads.has("lib_symbols")
      ? {}
      : libSymbolsFromLayout(fileDoc.layout, fileDoc.items);
    const baseDefs = baseline ? libSymbolsFromLayout(baseline.layout, baseline.items) : undefined;
    const libs = kicadLibSymbolsMap(ydoc);
    for (const [id, def] of Object.entries(defs)) {
      if (baseDefs && baseDefs[id] === def) continue; // untouched locally
      if (libs.get(id) !== def) {
        libs.set(id, def);
        changed = true;
      }
    }

    const layout = ydoc.getArray<Slot>(Y_KDOC_LAYOUT);

    const groupsOf = (slots: Slot[]): Map<string, Slot[]> => {
      const m = new Map<string, Slot[]>();
      for (const s of slots) {
        if (!("k" in s) || FROZEN.has(s.k)) continue;
        const list = m.get(s.k) ?? [];
        list.push(s);
        m.set(s.k, list);
      }
      return m;
    };

    const fileGroups = groupsOf(fileDoc.layout);
    const baseGroups = baseline ? groupsOf(baseline.layout) : undefined;
    const roomGroups = groupsOf(layout.toArray());
    const heads = new Set([...fileGroups.keys(), ...roomGroups.keys()]);
    // The save and the room are both the sheet as a hierarchy root: its embedded files
    // are content there (SCH_ROOT_EMBEDDED_HEADS).
    const rootViews =
      fileDoc.root === "kicad_sch" && fileGroups.has("sheet_instances") && roomGroups.has("sheet_instances");

    for (const head of heads) {
      if (opts?.heads && !opts.heads.has(head)) continue;
      const cur = layout.toArray(); // refresh after prior group mutations
      const curGroup = cur.filter((s) => "k" in s && s.k === head);
      const fileGroup = fileGroups.get(head) ?? [];
      if (JSON.stringify(curGroup) === JSON.stringify(fileGroup)) continue;
      // A root-context schematic section (SCH_ROOT_CONTEXT_HEADS) is never added
      // to or removed from a sheet by a save — its presence says how the editor
      // opened the sheet, not what the user changed. Except a root sheet's own
      // embedded files, between two root views.
      if (
        fileDoc.root === "kicad_sch" &&
        SCH_ROOT_CONTEXT_HEADS.has(head) &&
        (curGroup.length === 0) !== (fileGroup.length === 0) &&
        !(rootViews && SCH_ROOT_EMBEDDED_HEADS.has(head))
      ) {
        continue;
      }
      // Untouched locally since the baseline: the doc's version is a peer's.
      if (
        baseGroups &&
        JSON.stringify(baseGroups.get(head) ?? []) === JSON.stringify(fileGroup)
      ) {
        continue;
      }

      // With a baseline, write a three-way merge instead of the file's group
      // (proposal 21 WP1, sync audit SYNC-06b): only the fields the writer
      // changed relative to its baseline — a peer's newer title, stackup or
      // layer name in the same head survives a stale writer's other edit.
      // Embedded files merge per file: when the writer's baseline had none but
      // both sides have some now, both added files, and each keeps its own.
      const baseGroup =
        baseGroups?.get(head) ??
        (head === "embedded_files" && fileGroup.length && curGroup.length ? [{ k: head, v: [] }] : []);
      const next = baseGroups ? merge3Slots(baseGroup, fileGroup, curGroup) : fileGroup;
      const nextText = JSON.stringify(next);
      const curText = JSON.stringify(curGroup);
      if (nextText === curText) continue;
      if (
        head === "embedded_files" &&
        opts?.embeddedFilesBudget !== undefined &&
        nextText.length > opts.embeddedFilesBudget &&
        nextText.length > curText.length
      ) {
        opts.onEmbeddedOverBudget?.(nextText.length);
        continue;
      }

      // Replace the whole group: delete existing occurrences (reverse keeps
      // indices valid), then insert the merged group at the first old position
      // (or before the first {item} slot for a brand-new head).
      let insertAt = cur.findIndex((s) => "k" in s && s.k === head);
      if (insertAt < 0) {
        const firstItem = cur.findIndex((s) => "item" in s);
        insertAt = firstItem < 0 ? cur.length : firstItem;
      }
      for (let i = cur.length - 1; i >= 0; i--) {
        const s = cur[i]!;
        if ("k" in s && s.k === head) layout.delete(i, 1);
      }
      if (next.length) layout.insert(Math.min(insertAt, layout.length), next);
      changed = true;
    }
  }, origin);

  return changed;
}

/** The file format version a layout declares: its `(version N)` head. */
export function layoutFormatVersion(layout: readonly Slot[]): number | undefined {
  for (const s of layout) {
    if (!("k" in s) || s.k !== "version") continue;
    const first = s.v[0];
    const n = first && "atom" in first ? Number(first.atom) : NaN;
    return Number.isInteger(n) ? n : undefined;
  }
  return undefined;
}

/** Board items still pointing at a net by its number (the pre-KiCad-10 form). */
function hasNumericNetRef(ydoc: Y.Doc): boolean {
  for (const item of Object.values(yToDoc(ydoc).items)) {
    for (const s of item.body) {
      if (!("k" in s) || s.k !== "net") continue;
      const first = s.v[0];
      if (first && "atom" in first && /^\d+$/.test(first.atom)) return true;
    }
  }
  return false;
}

/**
 * Bring a doc's LAYOUT up to the file format the editor writes.
 *
 * An editor opening a document stored in an older KiCad format rewrites every
 * item in its own form (the seed's normalization), but the layout stays as the
 * file had it: the old `(version …)`, the old shape of `(setup …)`, and on
 * boards the pre-10 net table. The doc is then a mix: an old header over new
 * items. A file rebuilt from it is read by KiCad under the OLD version's
 * rules, and a few of those re-interpret new-format content (via protection
 * flags, pad-to-die delays, a schematic variant's in-BOM flag). It also
 * differs from every editor save, so the drift check reported it on each
 * session.
 *
 * `fileDoc` is what the editor would save right now. When its format version
 * is NEWER than the doc's, its layout becomes the doc's (every non-item head,
 * like a save with no baseline: the editor loaded this very doc, so the
 * content is the same and only the form differs). A board's net table is
 * dropped when the editor writes none and no item refers to a net by number
 * any more; `syncLayoutToY` itself never touches it.
 *
 * Never downgrades: a doc at the editor's version or newer is left alone.
 * Returns true when the layout was upgraded.
 */
export function upgradeLayoutFormatToY(fileDoc: KicadDoc, ydoc: Y.Doc, origin: unknown): boolean {
  const layout = ydoc.getArray<Slot>(Y_KDOC_LAYOUT);
  const fileVersion = layoutFormatVersion(fileDoc.layout);
  const roomVersion = layoutFormatVersion(layout.toArray());
  if (fileVersion === undefined || roomVersion === undefined || roomVersion >= fileVersion) return false;
  const root = ydoc.getMap(Y_KDOC_META).get("root");
  if (root !== undefined && root !== fileDoc.root) return false;
  if (ydocIsHollow(ydoc)) return false;

  const isNet = (s: Slot): boolean => "k" in s && s.k === "net";
  ydoc.transact(() => {
    syncLayoutToY(fileDoc, ydoc, origin);
    if (fileDoc.root === "kicad_pcb" && !fileDoc.layout.some(isNet) && !hasNumericNetRef(ydoc)) {
      const cur = layout.toArray();
      for (let i = cur.length - 1; i >= 0; i--) if (isNet(cur[i]!)) layout.delete(i, 1);
    }
  }, origin);
  return true;
}

/**
 * Insertion client of every live slot in a Y.Array, by index (walks the item
 * chain like `seedDocToY`'s retractor — internal yjs structures stable across
 * the pinned major, covered by the layout-repair tests).
 */
function arraySlotClients<T>(arr: Y.Array<T>): number[] {
  interface YItemNode {
    id: { client: number; clock: number };
    length: number;
    deleted: boolean;
    countable: boolean;
    right: YItemNode | null;
  }
  const out: number[] = [];
  let node = (arr as unknown as { _start: YItemNode | null })._start;
  for (; node; node = node.right) {
    if (node.deleted || !node.countable) continue;
    for (let i = 0; i < node.length; i++) out.push(node.id.client);
  }
  return out;
}

/** The client whose seed won `seedNonce` arbitration (`${clientID}:…`), if any. */
function seedWinnerClient(ydoc: Y.Doc): number | undefined {
  const nonce = ydoc.getMap(Y_KDOC_META).get(Y_KDOC_SEED_NONCE);
  const m = typeof nonce === "string" ? /^(\d+):/.exec(nonce) : null;
  return m ? Number(m[1]) : undefined;
}

/**
 * Converge the shared layout to the renderer's normalized form (ysync 0011
 * follow-up + 0012 #3): delete repeated slots — singleton header groups after
 * two whole-layout writers merged, `{item}` refs two replicas inserted for the
 * same root, a double seed's second block — and append a ref for any root the
 * item map holds but the layout lost. Which duplicate survives follows
 * `duplicateLayoutIndices` with the seed winner's provenance, so peers (and the
 * losing seeder's own retractor) delete the same entries and the doc converges
 * even when the loser disconnected before retracting. Returns true if anything
 * changed.
 */
export function repairLayoutY(ydoc: Y.Doc, origin?: unknown): boolean {
  const layout = ydoc.getArray<Slot>(Y_KDOC_LAYOUT);
  const slots = layout.toArray();
  const dups = duplicateLayoutIndices(slots, {
    clients: arraySlotClients(layout),
    winner: seedWinnerClient(ydoc),
  });
  const items: Record<string, KicadItem> = {};
  kicadItemsMap(ydoc).forEach((ym, uuid) => {
    items[uuid] = { type: "", parent: (ym.get("parent") ?? null) as string | null, body: [] };
  });
  const dupSet = new Set(dups);
  const kept = dups.length ? slots.filter((_, i) => !dupSet.has(i)) : slots;
  const missing = unreferencedRoots({ items, layout: kept });
  if (!dups.length && !missing.length) return false;
  ydoc.transact(() => {
    for (let i = dups.length - 1; i >= 0; i--) layout.delete(dups[i]!, 1);
    if (missing.length) {
      layout.insert(
        missingRootInsertIndex(layout.toArray()),
        missing.map((uuid): Slot => ({ item: uuid })),
      );
    }
  }, origin);
  return true;
}

/**
 * The DEFAULT onChange implementation: turn the events a runtime's
 * `items.observeDeep` callback received into a `KicadDelta` of full items.
 * Pure — this module never subscribes; origin filtering is the caller's policy.
 */
export function deltaFromYEvents(
  items: KicadYItems,
  events: Array<Y.YEvent<Y.Map<unknown>>>,
): KicadDelta {
  const added = new Set<string>();
  const updated = new Set<string>();
  const removed = new Set<string>();

  for (const ev of events) {
    if (ev.target === items) {
      // Top-level: items added / removed / whole-entry replaced.
      (ev as Y.YMapEvent<Y.Map<unknown>>).changes.keys.forEach((change, uuid) => {
        if (change.action === "delete") {
          removed.add(uuid);
          added.delete(uuid);
          updated.delete(uuid);
        } else if (change.action === "add") {
          added.add(uuid);
        } else {
          updated.add(uuid);
        }
      });
    } else {
      // An event below the items map: on one item's Y.Map (path [uuid]) or, in
      // a v2 doc, deep inside a body node map (path [uuid, "body", …]). The
      // owning uuid is path[0] in both shapes.
      const uuid = ev.path[0];
      if (typeof uuid === "string" && !added.has(uuid)) updated.add(uuid);
    }
  }

  const delta = emptyKicadDelta();
  for (const uuid of added) {
    const ym = items.get(uuid);
    if (ym) delta.added.push({ uuid, ...yToItem(ym) });
  }
  for (const uuid of updated) {
    if (removed.has(uuid)) continue;
    const ym = items.get(uuid);
    if (ym) delta.updated.push({ uuid, ...yToItem(ym) });
  }
  delta.removed.push(...removed);
  return delta;
}
