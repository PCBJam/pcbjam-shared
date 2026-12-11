---
title: API and permissions
description: "Every host method a plugin can call, the permission each needs, and the limits."
created: 2026-09-16
updated: 2026-11-24
---

This is the reference for plugin authors: every call your plugin's logic can
make (Plugin SDK v1), the permission each one needs, and the limits. If you
haven't built a plugin yet, start with [Build a plugin](build-a-plugin.md).

Call `pcbjam` from plugin logic. All host methods return promises; failures
reject them. Use `(await pcbjam.context.get()).methods` to check which
operations the current editor, account and permissions allow.

Download [sdk.d.ts](download/sdk.d.ts) for full argument and response types.
Below, `ref` means `{document, revision}` from `documents.getCurrent()`;
`page` means optional `{cursor, limit}` (defaults: 0 and 50).
The `types` filter in `items.list()` is also optional.

## Host methods

Add the listed permission to your manifest, alongside the two required UI
permissions. `context.get()` needs no additional permission.

<!-- BEGIN GENERATED HOST API -->
| Call (`await pcbjam.…`) | Permission | Result |
|---|---|---|
| `http.request(endpointId, {method, path, json?})` | `network:<id>`; plus `backend:identity:<id>` for identity | Send bounded JSON to an operator-approved endpoint; optionally carries a signed user identity. |
| `http.upload(endpointId, {path, bundleId, fields?, query?})` | `network:<id>` (endpoint with `upload`) | POST a bundle (`exports.bundle`) as multipart/form-data to an approved endpoint path that declares `upload`; `query` carries the query parameters that path declares; the answer must be JSON. |
| `net.fetch(url, {method?, headers?, body?})` | `direct:<hostname>` per declared site | An HTTPS request straight from the plugin to a site declared in `network`: no cookies, referrer, cache or redirects; GET/POST, up to 1 MiB back. The site must answer CORS. |
| `ui.openExternal(url)` | `ui:open-external` | Open an https page of one of the plugin’s approved endpoint sites in a new tab after the user confirms; opened or cancelled. |
| `context.get()` | None extra | Editor name, read-only state, supported host methods and limits. |
| `project.getInfo()` | `project:read-info` | Current project ID, scope, name and editor read-only state; `copy` ({id, label}) when the tab shows a working copy other than the project's default. In a library opened in its own symbol or footprint editor there is no project: `library` ({id}) is set and `id` is the library's. |
| `documents.list({cursor?, limit?})` | `project:read-info` | Paged project design-file names; defaults cursor 0, limit 50. |
| `documents.getCurrent()` | `documents:read` | Current document handle, name, revision and read-only state. |
| `documents.snapshot(ref)` | `documents:read` | Bounded canonical content at an exact document revision. |
| `documents.poll({document, since})` | `documents:read` | Whether content changed since a revision; no event subscription. |
| `documents.exportStart({...ref, types, omit, layout, libSymbols})` | `documents:read` | Used by `documents.export()`: begins a whole-document read pinned to this revision. One per running plugin. |
| `documents.exportRead({export})` | `documents:read` | Used by `documents.export()` and `board.geometry()`: the next slice of newline-delimited JSON records and whether it was the last. |
| `board.geometryStart({...ref, include})` | `documents:read` | Used by `board.geometry()` (PCB editor): begins a read of the board as engine-computed shapes, pinned to this revision. |
| `items.list({...ref, ...page, types})` | `documents:read` | Paged item IDs, types and parents at an exact revision; optional type filter. |
| `items.get({...ref, ids, partial?})` | `documents:read` | Canonical bodies for up to 100 unique item IDs in the current document. With `partial: true`, oversized items return `{id, error}` instead of failing the call. |
| `selection.get()` | `editor:read-selection` | Current item IDs, document revision and separate selection revision. |
| `editor.select({document, ids})` | `editor:select` | Replace the editor selection; items a collaborator holds are reported as `held` and left alone. |
| `storage.get(key)` | `storage:local` | Value, found flag and namespace revision for a key. |
| `storage.set({key, value, expectedRevision})` | `storage:local` | Write JSON with expectedRevision; return the new namespace revision. |
| `storage.delete({key, expectedRevision})` | `storage:local` | Delete a key with expectedRevision; return the new namespace revision. |
| `storage.list()` | `storage:local` | Sorted keys and namespace revision; never another plugin’s namespace. |
| `files.choose({extensions})` | `files:choose` | Trusted file picker; returns a temporary handle or null on cancellation. |
| `files.readText(handle)` | `files:choose` | Read a chosen file through its instance-bound handle. |
| `files.close(handle)` | `files:choose` | Release a file handle; resolves to null. |
| `files.save({name, text})` | `files:save` | Trusted text download confirmation; download-requested or cancelled. |
| `files.saveHtml({name, html})` | `files:save-html` | Trusted download confirmation for a standalone web page; PCBJam prepends a policy that blocks all network access from the saved file. |
| `files.saveImage({name, base64})` | `files:save` | Trusted download confirmation for a PNG; bytes that are not a PNG are refused. |
| `exports.run(kind, options?)` | `project:export` | Run a KiCad export (`gerbers`, `drill`, `ipc356`, `fab-components`) of the open document on PCBJam’s servers; returns an export id and its file names and sizes. The bytes stay on the server. `options` (for `gerbers` and `drill`) choose the layers, file names and drill file layout. |
| `exports.runMany(kinds, options?)` | `project:export` | Run several of those exports in one KiCad run (the board loads once), all or nothing; returns them in the order asked, each like `exports.run`. `options` holds the options of each kind (`{gerbers?, drill?}`). |
| `exports.readJson(exportId, name)` | `project:export` | Read a JSON output of an export (at most 1 MiB), e.g. the `fab-components` component list. |
| `exports.bundle({parts, extraFiles?, zipName})` | `project:export` | Zip exports (optionally renaming files) with text files the plugin made; returns a bundle id, name, size and file list. |
| `files.saveBundle({bundleId})` | `files:save` | Trusted download confirmation for a bundle ZIP; download-requested or cancelled. |
| `editor.requestPlacement({label, sexpr})` | `editor:place-items` | Confirmed symbol placement: placed or cancelled. |
| `board.edit({label, upsert?, remove?})` | `board:write` | PCB editor: create, change and delete board items (KiCad item text) as one native commit, one undo step, sent to collaborators like any edit. All or nothing; more than 50 items ask the user first. |
| `schematic.edit({label, upsert?, remove?, libSymbols?, ask?})` | `schematic:write` | Schematic editor, shown sheet: like `board.edit` for symbols, wires, labels, text and shapes; `libSymbols` carries definitions the sheet lacks. With `ask` (a sentence saying why) the user confirms the edit first, whatever its size; a declined edit answers `{status: "cancelled"}`. |
| `tour.start(tour, {resume?})` | `editor:overlay` | Run a declarative guided tour over the editor, drawn by PCBJam with the plugin’s name; it keeps running between commands. started, not-active (resume with no active tour) or busy. |
| `tour.stop()` | `editor:overlay` | Stop the plugin’s tour; its status is kept. |
| `tour.status()` | `editor:overlay` | The plugin’s tour: id, shown step, length and state (active, done, dismissed or none). |
| `ui.overlay.show({target, text, title?, lostText?, placement?, spotlight?, pulse?})` | `editor:overlay` | Show one pointer card at a target until cleared or the plugin stops; shown or not-found (the target is not on screen now). Refused while a tour runs. |
| `ui.overlay.clear()` | `editor:overlay` | Remove the plugin’s pointer; resolves to null. |
| `parts.save({displayName, symbol?, footprint?, place})` | `library:write-parts` | Save a symbol and/or footprint the plugin ships into its own team library after the user confirms; optionally place the symbol. saved (library, lib ids) or cancelled. |
| `library.current(kind)` | `library:read` | The symbol or footprint open in its editor (`kind`: `'symbol'` or `'footprint'`), as text, unsaved changes included: `{open, lib, name, body, rev, modified, readOnly, …}`; `{open: false}` when none is open. A derived symbol comes flattened, with `extends` naming its parent. |
| `library.check(kind)` | `library:read` | KiCad's own check of that part (Check Symbol, Footprint Checker) without its dialog: `{open, lib, name, rev, messages}`. A symbol's messages are text; a footprint's are `{error, detail?, pads?}`. |
| `library.show({kind, pins?, pads?, uuids?, property?, rulers?, clear?})` | `library:read` | Selects pins (a symbol, brought into view at the current zoom) or pads and items by uuid (a footprint, zoomed to). For a footprint also: `property` selects that row of the properties panel ("Size X"), `rulers` draws measuring rulers (each `[x0, y0, x1, y1]` in mm from the footprint's origin) until the next call, and `clear: true` alone removes them. Changes nothing of the part. |
| `library.apply({kind, label, body, rev})` | `library:write` | Replaces the open part with `body` as one undo step named `label`, when the editor still shows what `rev` was read from. Nothing is saved. A derived symbol takes only its fields. |
| `library.save(kind)` | `library:write` | The editor's own Save on the open part, as File > Save does. For a Save button the person presses, or Cmd/Ctrl+S pressed in the plugin's page. Answers `{status: 'saved', modified}`. |
| `schematic.symbols()` | `documents:read` | Schematic editor: placed symbols on the shown sheet with uuid, libId, ref, value, footprint, angle, mirror and position (x, y). |
| `schematic.connectivity()` | `documents:read` | Schematic editor: nets with a pin on the shown sheet, each pin with uuid, ref, libId, pin, name and noConnect. |
| `schematic.references()` | `documents:read` | Schematic editor: every reference of the hierarchy (power symbols left out), each with its uuid, sheet instance and project file; editor.frame({refs}) takes the person to one. |
| `board.updateFromSchematic({dryRun, deleteUnused?, relinkByReference?})` | `board:write` | KiCad’s Update PCB from Schematic on the open board. A dry run lists the report and the changes the user must approve; a real run is one undo step, and anything that removes or rewires waits for the user’s approval in the editor’s own dialog: previewed, applied or declined. `relinkByReference` matches footprints to symbols by reference instead of by symbol id, for symbols that moved to another sheet: each footprint stays where it is placed. |
| `editor.pickPoint({prompt})` | `editor:interact` | The user clicks a point on the canvas, after your prompt: `{x, y}` in mm on the document’s grid, or null when they press Esc. |
| `editor.openFile({path})` | `project:navigate` | Open another file of this project in the editor after the user confirms: opened or cancelled. |
| `identity.token({audience?})` | None extra | A signed token for this plugin's own site (hosted UI only), valid 5 minutes; each claim needs its identity:* permission. |
| `editor.highlight({ids?, nets?, durationMs?})` | `editor:overlay` | KiCad's own highlight of items and nets for a while, replacing the previous one; empty clears it. Changes nothing. |
| `simulation.status()` | `simulation:read` | Schematic editor: whether the live simulation runs, and what became of the run tried last: the symbols it left out and why, the supply wires powered by their names, and the problem that stopped it. |
| `simulation.controls()` | `simulation:read` | Schematic editor: what a person can change while the live simulation runs (a switch, a button, a potentiometer), each with its symbol, kind and value now. |
| `simulation.read({refs?, settleMs?})` | `simulation:read` | Schematic editor: the values the sheet shows now, per symbol, after waiting `settleMs` (at most 2000), and the tail of each chip’s serial console. |
| `simulation.start()` | `simulation:control` | Schematic editor: Play, as the toolbar button. Resolves when the simulation runs, or with why it did not start. The document is not changed. |
| `simulation.stop()` | `simulation:control` | Schematic editor: stop the live simulation; the status after it. |
| `simulation.setControl({ref, control?, value?, pressMs?})` | `simulation:control` | Schematic editor: set one control of the running simulation: a toggle on or off, a range to a number, or a momentary held for `pressMs` and released. The document is not changed. |
| `editor.frame({x, y, halfW, halfH} or {refs}, file?)` | `editor:overlay` | Move the person's view: to an area (centre and half-extents in mm), or around parts by reference (a pin's `C1.1` frames its part). On a sheet it is the sheet on screen; `file` (a sheet's project path) goes to that sheet of the hierarchy first. Returns the area shown and the parts found. Changes nothing. |
<!-- END GENERATED HOST API -->

## Permissions

What the user is shown, and approves, when installing. Request only what your
feature uses: every extra line is a reason to decline.

<!-- BEGIN GENERATED PERMISSIONS -->
| Permission | Shown to the user as | Calls it unlocks |
|---|---|---|
| `ui:custom` | Show its own panel in the editor | — |
| `ui:project-data` | Show its results in that panel | — |
| `files:choose` | Read local files you explicitly choose for this plugin | `files.choose`, `files.readText`, `files.close` |
| `files:save` | Request a text, image or ZIP file download, confirmed by you | `files.save`, `files.saveImage`, `files.saveBundle` |
| `files:save-html` | Request a web page download, confirmed by you; the page contains this plugin's code, which runs when you open the file | `files.saveHtml` |
| `editor:place-items` | Request item placement, confirmed by you in the editor | `editor.requestPlacement` |
| `project:read-info` | Read metadata and file names in the current project | `project.getInfo`, `documents.list` |
| `documents:read` | Read the current editor document, including all its items and embedded symbols | `documents.getCurrent`, `documents.snapshot`, `documents.poll`, `documents.exportStart`, `documents.exportRead`, `board.geometryStart`, `items.list`, `items.get`, `schematic.symbols`, `schematic.connectivity`, `schematic.references` |
| `editor:read-selection` | Read selected item IDs in the current editor | `selection.get` |
| `editor:select` | Change which items are selected in the current editor | `editor.select` |
| `storage:local` | Store local data for this plugin, account and project | `storage.get`, `storage.set`, `storage.delete`, `storage.list` |
| `project:export` | Generate export files such as Gerbers, drill files and netlists from the current document on PCBJam's servers | `exports.run`, `exports.runMany`, `exports.readJson`, `exports.bundle` |
| `ui:open-external` | Open pages of this plugin's approved sites in a new browser tab, after you confirm | `ui.openExternal` |
| `editor:overlay` | Show guided tours and pointers over the editor, labelled with this plugin's name | `tour.start`, `tour.stop`, `tour.status`, `ui.overlay.show`, `ui.overlay.clear`, `editor.highlight`, `editor.frame` |
| `library:write-parts` | Save parts this plugin ships into its own team library and place them, confirmed by you | `parts.save` |
| `library:read` | Read the symbol or footprint open in its editor, including changes you have not saved | `library.current`, `library.check`, `library.show` |
| `library:write` | Change the symbol or footprint open in its editor; each change is one undo step, and saving stays yours | `library.apply`, `library.save` |
| `board:write` | Change and delete items on your boards; each change is one undo step | `board.edit`, `board.updateFromSchematic` |
| `schematic:write` | Change and delete items on your schematics; each change is one undo step | `schematic.edit` |
| `editor:interact` | Ask you to click a point on the canvas | `editor.pickPoint` |
| `simulation:read` | Read the live simulation of the open schematic: whether it runs, its controls and the values it shows | `simulation.status`, `simulation.controls`, `simulation.read` |
| `simulation:control` | Start and stop the live simulation of the open schematic and set its switches, buttons and sliders; the document is not changed | `simulation.start`, `simulation.stop`, `simulation.setControl` |
| `project:navigate` | Open another file of this project in the editor, after you confirm | `editor.openFile` |
| `identity:subject` | Give this plugin's own site a stable ID for you that only this plugin knows | — |
| `identity:account` | Give this plugin's own site your PCBJam account ID | — |
| `identity:role` | Tell this plugin's own site whether you are a PCBJam administrator | — |
| `identity:entitlements` | Tell this plugin's own site your PCBJam plan and its limits | — |
| `api:project` | Let this plugin's own server use PCBJam as you, on the project it is opened in, as its manifest declares | — |
<!-- END GENERATED PERMISSIONS -->

`network:<name>` and `backend:identity:<name>` are declared per backend; see
[Backend requests](#backend-requests).

## SDK helpers

These execute inside QuickJS; they do not grant additional access.

| Helper | Purpose |
|---|---|
| `pcbjam.handle(name, handler)` | Register a UI-callable command; up to 32. |
| `pcbjam.randomUUID()` | Generate a UUID for proposed items. |
| `pcbjam.sexpr.parse(text)` | Parse s-expressions into nested arrays; atoms retain their spelling and quotes. |
| `pcbjam.sexpr.print(forms)` | Serialize those arrays; original whitespace is not preserved. |
| `pcbjam.sexpr.diff(before, after)` | Return added/updated/removed UUIDs and `layoutChanged`; compares structure, not electrical correctness. |
| `await pcbjam.documents.getSexpr(ref)` | Read a snapshot, serialize it in QuickJS, return `{revision, text}`. Requires `documents:read`. |

In the UI, `await pcbjamUI.call(command, params)` invokes a registered handler
and returns its JSON result. It waits for connection automatically;
`pcbjamUI.ready` is also available. One UI command may be outstanding at a time.

## Read the current document

Requires `documents:read`:

```js
pcbjam.handle('inspect', async () => {
  const { document, revision } = await pcbjam.documents.getCurrent();
  return pcbjam.items.list({ document, revision, limit: 50 });
});
```

The result contains `{revision, items, nextCursor}`. Each item summary has
`{id, type, parent}`. Pass `nextCursor` as `cursor` with the **same revision**
to continue; `null` means finished. If the document changes, reread its revision
and restart paging.

### Item bodies

`items.get()` and `documents.export()` return items as
`{id, type, parent, body}`. They are the KiCad file, split at every form that
has its own `uuid`:

- `type` is the form's keyword: `symbol`, `wire`, `label`, `footprint`, `pad`,
  `property`, … `parent` is the enclosing item's id, or `null` at the top level.
- `body` is the form's content in file order, as slots:
  - `{atom}`: a bare value, **verbatim**: strings keep their quotes (`"\"R1\""`),
    numbers stay text (`"1.27"`).
  - `{k, v}`: a child form `(k …)` without its own uuid, with `v` as slots again.
  - `{item}`: a child form that has its own uuid, returned as a separate item
    with this id.

A placed schematic symbol keeps its properties inline:

```json
{"id": "a111…", "type": "symbol", "parent": null, "body": [
  {"k": "lib_id", "v": [{"atom": "\"Device:R\""}]},
  {"k": "at", "v": [{"atom": "100"}, {"atom": "50"}, {"atom": "0"}]},
  {"k": "uuid", "v": [{"atom": "\"a111…\""}]},
  {"k": "property", "v": [{"atom": "\"Reference\""}, {"atom": "\"R1\""}, {"k": "at", "v": […]}]},
  {"k": "property", "v": [{"atom": "\"Value\""}, {"atom": "\"10k\""}, {"k": "at", "v": […]}]},
  {"item": "b222…"}
]}
```

`{"item": "b222…"}` is the symbol's `pin`, a separate item with
`parent: "a111…"`. In a board saved by KiCad 8 or later, a footprint's
properties have their own uuid, so they are separate items of type `property`
whose `parent` is the footprint:

```json
{"id": "c333…", "type": "footprint", "parent": null, "body": [
  {"atom": "\"Resistor_SMD:R_0603_1608Metric\""},
  {"k": "layer", "v": [{"atom": "\"F.Cu\""}]},
  {"k": "uuid", "v": [{"atom": "\"c333…\""}]},
  {"item": "e444…"}, {"item": "f555…"}
]}
{"id": "e444…", "type": "property", "parent": "c333…", "body": [
  {"atom": "\"Reference\""}, {"atom": "\"R1\""}, {"k": "layer", "v": [{"atom": "\"F.SilkS\""}]}, …
]}
```

Reading Reference, Value and Footprint of every schematic symbol, handling both
shapes:

```js
const unquote = atom => atom.startsWith('"') ? JSON.parse(atom) : atom;
const ref = await pcbjam.documents.getCurrent();
const { items } = await pcbjam.documents.export(
  { document: ref.document, revision: ref.revision, types: ['symbol', 'property'] });
const fields = new Map(); // item id → {Reference, Value, Footprint, …}
const take = (owner, slots) => {
  const [name, value] = slots.filter(slot => 'atom' in slot).map(slot => unquote(slot.atom));
  if (!fields.has(owner)) fields.set(owner, {});
  fields.get(owner)[name] = value;
};
for (const item of items) {
  if (item.type === 'property' && item.parent) take(item.parent, item.body);        // child item (board)
  for (const slot of item.body) if (slot.k === 'property') take(item.id, slot.v);   // inline (schematic)
}
const parts = items.filter(item => item.type === 'symbol').map(item => ({ id: item.id, ...fields.get(item.id) }));
```

Power symbols have references starting with `#` (`#PWR01`); skip them for a
parts list. A multi-unit part appears once per placed unit with the same
Reference. On a board, `board.geometry()` already gives you `ref`, `value` and
`footprint` per footprint.

A large filled zone can exceed the response limit by itself. By default that
fails the whole `items.get()` call. Pass `partial: true` and such an entry comes
back as `{id, error}` while the other items are returned normally:
`TOO_LARGE` means the item cannot be read through this call at all;
`DEFERRED` means it did not fit in what was left of this response, so request
it again, alone or in a smaller batch. An unknown ID still fails the call.

### Read a whole board

`documents.snapshot()` is limited to 1 MiB, which a real PCB rarely fits. Use
`documents.export()` for the whole document:

```js
const ref = await pcbjam.documents.getCurrent();
const byType = {};
const result = await pcbjam.documents.export(
  { document: ref.document, revision: ref.revision, types: ['footprint', 'pad'], omit: ['filled_polygon'] },
  items => { for (const item of items) byType[item.type] = (byType[item.type] ?? 0) + 1; },
);
```

The editor copies the document a few milliseconds at a time and rests in
between, so the user's editor stays responsive however large the board is; one
huge zone is spread over several slices. Consequences for your code:

- Pass `onItems` for big boards. Each batch is delivered once and not kept, so
  convert it to your own compact form and let it go. Without `onItems`, all
  items are collected into `result.items`, which must fit the 64 MiB heap.
- `types` keeps only those item types. `omit` drops child forms by name at any
  depth. Zone fills (`filled_polygon`) are most of a large board's bytes: omit
  them unless you draw them.
- The export is pinned to `revision`. If the document changes, it rejects with
  `Document changed…`; read the new revision and start again.
- One export runs at a time per plugin; starting another abandons the first.
  The total is capped at 32 MiB of JSON text.
- `layout: true` and `libSymbols: true` add the top-level order and embedded
  library symbols, as in a snapshot.

### Draw the board

In the PCB editor, `board.geometry()` gives you the board as shapes the editor
already computed. You fill polygons; you do not reconstruct rounded or rotated
pads, arcs, or text (text in an outline font cannot be reconstructed from file
data at all).

```js
const ref = await pcbjam.documents.getCurrent();
const { board, footprints, drawings } = await pcbjam.board.geometry(
  { document: ref.document, revision: ref.revision },  // include: ['tracks', 'zones'] to add copper
);
for (const fp of footprints)
  for (const pad of fp.pads)
    for (const polygon of pad.polygons[fp.side] ?? []) fill(polygon.outline, polygon.holes);
```

| Record | Contents |
|---|---|
| `board` | `bbox` `[x1,y1,x2,y2]`, `outline` polygons (empty if the edge cuts do not close), `footprints` count, `nets` `{code: name}` when tracks or zones are included. |
| footprint | `id`, `ref`, `value`, `footprint` (library id), `side` `'F'`/`'B'`, `pos`, `angle`, `bbox`, `attrs` `{smd, tht, dnp, excludeFromBom, excludeFromPos, boardOnly}`, `fields` (all, including hidden ones), `pads`, `drawings`. |
| pad | `id`, `number`, `net` (name), optional `pinFunction`, `type` `'smd'`/`'tht'`/`'npth'`/`'connector'`, `pos`, `polygons` `{F: [...], B: [...]}` for the copper sides it is on, optional `hole` polygons. |
| drawing | `layer` (`F.SilkS`, `B.SilkS`, `F.Fab`, `B.Fab`, `F.CrtYd`, `B.CrtYd`, `Edge.Cuts`), `polygons`, and for text `text`: `'reference'`, `'value'`, `'field'` or `'text'`. Line width is already part of the polygon. Hidden text is left out. |
| track item | `{layer, width, start, end, net}`; an arc has `polygons` instead of `start`/`end`; a via is `{via, diameter, drill, net}`. `net` is a code into `board.nets`. |
| zone | `id`, `layer`, `net`, `polygon`: one record per filled outline. |

A polygon is `{outline: [[x, y], …], holes?: [[[x, y], …], …]}`. Lengths are
millimetres, axes are KiCad's (Y grows downwards), angles are degrees. A ring
such as an unfilled circle may arrive as one outline with a slit instead of an
outline plus a hole; fill it the same way.

It is delivered in short slices like `documents.export()`, with the same rules:
pinned to `revision` (a changed board rejects with `Document changed…`, start
again), one whole-document read at a time per plugin, 32 MiB in total, and an
`onRecords` callback if you would rather not keep everything.

`onRecords(records)` receives the records as they arrive, each tagged with `$`:
`{$: 'board', …}`, `{$: 'footprint', …}` and `{$: 'zone', …}` carry the fields
above directly, but drawings and tracks come wrapped: `{$: 'drawing', item}`
holds one drawing in `item`, and `{$: 'tracks', items}` holds a batch of track
items. Without `onRecords` these are unwrapped for you into `result.drawings`
and `result.tracks`.

```js
await pcbjam.board.geometry({ ...ref, include: ['tracks'] }, records => {
  for (const record of records) {
    if (record.$ === 'drawing') draw(record.item.layer, record.item.polygons);
    else if (record.$ === 'tracks') for (const track of record.items) drawTrack(track);
  }
});
```

It needs only `documents:read`: it is the same board, in a different form. It is absent from
`context.get().methods` in the schematic editor and on editor builds that
predate it.

Handles and revisions belong to this running instance. Only the active document
is readable; `documents.list()` lists project file names without opening them.
Responses are copies of design content, excluding comments, presence and
credentials. Editing a returned object does not edit the project.

## Store a setting

Requires `storage:local`:

```js
pcbjam.handle('saveSettings', async () => {
  const previous = await pcbjam.storage.get('settings');
  return pcbjam.storage.set({
    key: 'settings',
    value: { unit: 'mm' },
    expectedRevision: previous.revision
  });
});
```

The host selects the account/project/plugin namespace. A missing key returns
`{found: false, value: null, revision}`. Revisions cover the whole namespace:
on a competing write, read again before retrying. Keys use 1–64 letters, digits,
dots, underscores or hyphens and start with a letter/digit. Values must be JSON.
Storage is browser-local, can be evicted, and is not a secret store.

## Files and placement

File selection, downloads and placement approval use **PCBJam-owned controls**.

- `files.choose()` accepts `.kicad_sym`, `.kicad_mod`, `.txt` and `.json`.
  Cancellation returns `null`. Read the returned handle with `readText()`;
  release it with `close()`. Handles expire when the instance stops.
- `files.save()` accepts a basename ending in `.txt`, `.json`, `.csv`,
  `.kicad_sym`, `.kicad_mod`, `.kicad_sch` or `.kicad_pcb`.
  It returns `{status: 'download-requested'}` or `{status: 'cancelled'}`;
  download handoff is not proof of a saved file.
- `files.saveHtml({name, html})` saves a standalone `.html` page, up to 8 MiB,
  and needs the separate `files:save-html` permission because the page contains
  your code. PCBJam writes a policy line before your first byte that blocks all
  network access from the saved file: inline scripts, inline styles and `data:`
  or `blob:` images, fonts and media work; CDN scripts, web fonts, remote
  images, `fetch` and form posts do not. Inline everything. Build the page in
  logic (`main.js`): a message from `ui.html` to logic is limited to 64,000
  characters of JSON, including the command name.
- `files.saveImage({name, base64})` saves a `.png` of up to 4 MiB under
  `files:save`. Pass plain base64 without a `data:` prefix; bytes that are not
  a PNG are refused.
- A plugin UI cannot start a download by itself; every file goes through the
  user's confirmation above.
- `editor.select({document, ids})` replaces the user's selection with up to 500
  items of the current document; an empty list clears it. It returns
  `{selected, held, missing}`. In a shared session a selection also claims the
  item, so anything a collaborator has selected right now is left alone and
  listed in `held`. Show that to the user rather than treating it as an
  error. `missing` ids are not in the document. The call rejects while the
  user has an editor tool running (a move, a route), and the selection changes
  just after the call returns: read it back with `selection.get()` if you need
  to confirm. Selecting is available in read-only sessions too.
- `editor.requestPlacement()` accepts a bounded, self-contained schematic symbol
  with an embedded definition. It requires a writable schematic and enabled
  placement capability. It resolves to `{status: 'placed'}` after the user's
  canvas click and native commit, or `{status: 'cancelled'}`; errors reject.
  Local development editors that run plugins without the PCBJam server resolve
  `{status: 'queued'}` as soon as the symbol is handed to the placement tool,
  before the click: treat it like `placed` and do not wait for a second result.
  Show instructions while waiting: approve, then click the canvas or press Esc.
  Normal Undo and collaboration apply. Use the downloadable starter for the
  clipboard format. Fields that can name a file are removed before placing: a
  SPICE model library (`Sim.Library` with its `Sim.Name`, `Spice_Lib_File`), unknown
  `Sim.*` fields, and fields called model, include, path or file; a `Footprint` that
  is a path is blanked. KiCad's inert simulation fields (`Sim.Device`, `Sim.Type`,
  `Sim.Pins`, `Sim.Params`) stay. Embedded files and unresolved inheritance are
  rejected.

## Limits

| Resource | Current limit |
|---|---|
| Snapshot or item response | 1 MiB serialized JSON; use small item batches for large designs. |
| Item page / explicit item batch | 100 items; documents over 50,000 items are refused. |
| File catalog / selection | 5,000 catalog entries; 1,000 selected IDs. |
| Plugin-made selection | 500 items per call. |
| Chosen file / text download | 4 MiB / 512 KiB. |
| Web page / image download | 8 MiB of HTML including PCBJam's policy line / 4 MiB PNG. |
| Storage | 64 keys, 16 KiB per value, 256 KiB per namespace. |
| Parse, print and diff | 524,288 input/output characters as applicable, 48 nesting levels, 12,000 forms. |
| Document serialization | 1,048,576 output characters; CPU budget still applies. |
| Private uploads | 32 retained releases, 64 MiB per account. |
| Response structure | 100,000 JSON nodes, 48 nesting levels. |
| Host calls | 40 per 10 seconds per running plugin (a plugin may ask for more, see [Higher limits](#higher-limits)). Calls over that are **delayed, not rejected**, so a sequential read loop simply slows down. At most 4 calls may be in flight: `await` each one. A fifth is rejected with `Too many pending API calls`. |
| UI commands | 20 per 10 seconds (more by request, see [Higher limits](#higher-limits)), 4,259,840 characters of JSON each (the whole message, command name included: room for one edit at its largest, 4 MiB, and 64 KiB more), one at a time; exceeding this stops the plugin. Pace them with timers in `ui.html`. |
| Whole-document export | 32 MiB of JSON text; slices of at most 256 KiB after at most 8 ms of copying, each followed by an equal rest. Not counted in the host-call window. |
| Command duration | 120 seconds from UI command to result, including delayed host calls. The time the person takes to answer (a file picker, a click to place, a card that confirms an edit, Update PCB, opening a file, saving a part) does not count: the 120 seconds start again once they have answered. |
| Account request budget | Shared by all your running plugins and tabs. When exhausted, host calls wait for the next minute once, then fail with `error.code === 'RATE_LIMITED'`; the plugin keeps running. |

The same numbers are in `(await pcbjam.context.get()).limits`:

| Field | Meaning |
|---|---|
| `snapshotBytes`, `responseBytes`, `responseNodes` | One response: 1 MiB of JSON, 100,000 nodes. |
| `pageItems` | Items per `items.list()` page or `items.get()` batch (100). |
| `fileBytes` | A file read with `files.readText()` (4 MiB). |
| `exportBytes` | A **text download** through `files.save()` (512 KiB). Not the document export. |
| `exportSliceMs`, `exportSliceChars`, `exportTotalChars` | Whole-document reads (`documents.export()`, `board.geometry()`): 8 ms and 256 KiB per slice, 32 MiB in total. |
| `htmlBytes`, `imageBytes` | `files.saveHtml()` page (8 MiB) and `files.saveImage()` PNG (4 MiB). |
| `storageBytes`, `storageValueBytes`, `storageKeys` | Storage namespace (256 KiB), one value (16 KiB), keys (64). |
| `selectItems` | Items per `editor.select()` call (500). |
| `hostCallsPerWindow`, `hostCallWindowMs`, `pendingHostCalls` | 40 host calls per 10 s (then delayed), at most 4 in flight. |
| `readLeaseMs` | How long an access check is reused for plain reads (2 s). |
| `uiCommandsPerWindow`, `uiCommandWindowMs`, `uiCommandBytes` | 20 UI commands per 10 s, 4,259,840 characters each. |
| `commandTimeoutMs` | 120 s from UI command to result. |

Plugin logic has `setTimeout` and `clearTimeout` (no `setInterval`), for pausing
between steps: `await new Promise(done => setTimeout(done, 200))`. They work only
while a command is being handled; up to 32 may be pending, each at most 60
seconds, and all are cancelled when the command settles, so logic never runs in
the background. An exception thrown from a timer callback stops the plugin.
You do not need timers to stay under the host-call rate: the host delays for you.

### Argument rules

Arguments are checked before a call reaches the editor; a call that breaks one
rejects with `Invalid API arguments` and does nothing.

| Where | Rule |
|---|---|
| `pcbjam.handle(name, …)` | `name` matches `^[a-z][a-zA-Z0-9.:-]{0,63}$`; at most 32 commands; each name once. |
| `files.save`, `files.saveHtml`, `files.saveImage` `name` | `^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,90}\.<ext>$`: starts with a letter or digit, no slashes, the method's own extensions only. |
| `files.save` `text` | 512 KiB. |
| `files.choose` `extensions` | 1–4 of `.kicad_sym`, `.kicad_mod`, `.txt`, `.json`. |
| `editor.select` `ids` | Up to 500 distinct ids, each at most 64 characters. |
| `items.get` `ids` | 1–100 distinct ids, each at most 128 characters. |
| `items.list` / `documents.export` `types`, `omit` | At most 8 each, each `^[a-zA-Z0-9_-]{1,64}$`. |
| `storage` keys | `^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$`. |
| `editor.requestPlacement` | `label` 1–100 characters, `sexpr` up to 512 KiB. |
| Any call | Only the listed keys: an unknown key is refused. |

## Debugging and errors

- **No `console` in logic.** Plugin logic runs in QuickJS with only the
  `pcbjam` API, JSON, `setTimeout`/`clearTimeout` and the standard JavaScript
  built-ins (ES2023); there is no `console`, `Intl`, DOM, `fetch` or Node.js
  API, and calling `console.log` throws. `localeCompare` ignores locale
  options, so sort natural numbers (`R2` before `R10`) yourself. Return diagnostic data from a command and show it in
  your UI, where the browser's developer tools work as usual.
- **Errors reach the UI as text.** A handler that throws rejects the UI's
  `pcbjamUI.call()` with the message, cut to 400 characters. Host call failures
  carry `error.message` and, for policy failures, `error.code`.
- **Argument errors are short on purpose.** A malformed call rejects with
  `Invalid API arguments` without naming the field; compare it with the table
  above and `sdk.d.ts`.
- **What stops the plugin** (the panel shows "Plugin stopped" and you restart
  it from **Plugins**):
  - a command handler returns while one of its host calls is still in flight
    (always `await` host calls);
  - a fifth host call in flight;
  - more than 20 UI commands in 10 s, or a UI message over 64,000 characters;
  - the UI iframe navigating or reloading itself;
  - the UI not connecting within 10 seconds of opening;
  - a turn of logic running longer than 1 second of CPU, or logic using more
    than 64 MiB of memory;
  - an exception thrown from a timer callback;
  - the user's access to the plugin, project or document ending.

| Message or `code` | Meaning | What to do |
|---|---|---|
| `Permission denied: <permission>` | The manifest does not request it. | Add the permission and publish a new version. |
| `API unavailable in this context` | Not in `context.get().methods` here (editor, build, read-only). | Feature-detect before offering it. |
| `Invalid API arguments` | An argument breaks a rule above. | Fix the call. |
| `Document changed: …` | The document moved on during a pinned read. | Read `documents.getCurrent()` again and restart. |
| `Too many pending API calls` | More than 4 host calls in flight. | `await` each call. |
| `RATE_LIMITED` | Account request budget exhausted after one wait. | Back off; the plugin keeps running. |
| `Export exceeds size limit` | A read or download is over its limit. | Narrow with `types`/`omit`, or save less. |
| `Plugin CPU budget exceeded` | One turn of logic ran over 1 s. | Split work across `await`s or timers. |
| Backend codes (`BACKEND_NOT_APPROVED`, …) | See [Backend requests](#backend-requests). | |

## Exports (Gerbers, drill files, netlists)

With `project:export`, a plugin in the PCB editor can have PCBJam run KiCad's
own exporters on the project's current state, including live collaborative
edits, on PCBJam's servers. The files stay on the server: you get ids, names and sizes,
and the user downloads a ZIP after confirming.

```ts
const gerbers = await pcbjam.exports.run('gerbers');        // {exportId, kind, files: [{name, size}]}
const drill = await pcbjam.exports.run('drill');
const fab = await pcbjam.exports.run('fab-components');
const parts = await pcbjam.exports.readJson(fab.exportId, 'fab-components.json');
const bundle = await pcbjam.exports.bundle({
  parts: [{ exportId: gerbers.exportId }, { exportId: drill.exportId }],
  extraFiles: [{ name: 'bom.csv', text: makeBom(parts) }],
  zipName: 'board.zip',
});                                                           // {bundleId, name, size, files}
await pcbjam.files.saveBundle({ bundleId: bundle.bundleId }); // needs files:save
```

- Kinds: `gerbers` (one file per enabled layer plus a `.gbrjob`, KiCad's
  defaults), `drill` (Excellon, inches, one file), `ipc356` (`netlist.ipc`) and
  `fab-components` (board size, origins, copper layers and every footprint with
  position, rotation, side, attributes and fields, as `fab-components.json`).
- `readJson` reads JSON outputs up to 1 MiB. `bundle` takes up to 8 exports,
  can rename their files (`rename: {'netlist.ipc': 'my.ipc'}`), and adds up to
  16 text files of up to 2 MiB in total; the ZIP is at most 32 MiB. File names
  in one ZIP must be unique.
- Exports and bundles belong to the running plugin instance and expire after an
  hour. Each export runs KiCad on the server: at most 12 per minute per plugin
  and 24 per account. Errors: `EXPORT_FAILED` (KiCad could not export the
  board, with its reason) and `EXPORT_UNAVAILABLE` (the export service is busy;
  retry shortly).
- Available only on hosted PCBJam with a saved project, in the PCB editor.
  `context.get().methods` lists `exports.run` when it is available.

### Export options

Some manufacturers read only the files their own KiCad plugin writes. The
`gerbers` and `drill` exports take options for that; without them the files
are as described above.

```ts
const gerbers = await pcbjam.exports.run('gerbers', {
  layers: ['F.Cu', 'B.Cu', 'F.SilkS', 'F.Mask', 'Edge.Cuts'],
  canonicalNames: true,       // board-F_SilkS.gbr
  protelExtensions: false,    // every file .gbr
  jobFile: false,
  precision: 6,
});
const [g, d] = await pcbjam.exports.runMany(['gerbers', 'drill'], {
  gerbers: { jobFile: false },
  drill: { separatePlated: true, minimalHeader: true },
});
```

| Kind | Option | What it does |
|---|---|---|
| `gerbers` | `layers` | KiCad's layer names (`F.Cu`, `In1.Cu`, `F.SilkS`, `Edge.Cuts`), 1 to 64, in plot order. A layer the board has not enabled is left out. Default: every enabled layer. |
| `gerbers` | `canonicalNames: true` | Files are named by KiCad's layer name (`board-F_SilkS.gbr`), not by the name the board gives that layer. |
| `gerbers` | `protelExtensions: false` | Every file ends in `.gbr`. Default: Protel extensions (`.gtl`, `.gbl`, ...). |
| `gerbers` | `jobFile: false` | No `.gbrjob` file. |
| `gerbers` | `zeroMaskExpansion: true` | The board's solder mask expansion counts as 0: mask openings at pad size. |
| `gerbers` | `zeroMaskMinWidth: true` | The board's solder mask minimum width counts as 0: no merged mask webs. |
| `gerbers` | `precision` | Decimal places of the coordinates, `5` (default) or `6`. |
| `drill` | `separatePlated: true` | Plated and non-plated holes in two files (`board-PTH.drl`, `board-NPTH.drl`). |
| `drill` | `minimalHeader: true` | KiCad's minimal Excellon header. |
| `drill` | `routeOvalHoles: true` | Oval holes as routed slots, not the canned `G85` slot. |

- Options change the exported files only, never the saved board.
- An export with options runs with exactly those options or fails
  (`EXPORT_UNAVAILABLE` while PCBJam's export service cannot apply them yet);
  you never get the default files instead.
- An editor older than the options ignores them. If the files must have a
  certain shape, check the names that come back before you send them anywhere.

## Upload a bundle and open a page

A plugin with an approved [backend](#backend-requests) can send a bundle it
made with `exports.bundle` to that backend, and offer the user a page there.

```jsonc
// manifest.json
"permissions": ["project:export", "files:save", "network:fab", "ui:open-external", ...],
"endpoints": {
  "fab": {
    "origin": "https://fab.example.com",
    "paths": ["/upload"],
    "methods": ["POST"],
    "auth": "none",
    "upload": { "paths": ["/upload"], "field": "file", "maxBytes": 16777216 }
  }
}
```

```ts
const answer = await pcbjam.http.upload('fab', { path: '/upload', bundleId, fields: { layers: '2' } });
// answer.body is the endpoint's JSON, e.g. {redirect: 'https://fab.example.com/quote/42'}
await pcbjam.ui.openExternal(answer.body.redirect);   // user confirms, new tab
```

- `upload` lists the paths that take a file, the multipart field name, and the
  largest file (at most 16 MiB). It is part of what PCBJam approves; the
  consent screen reads "Send data and upload files to …".
- An upload path can take query parameters, for a service that issues a signed
  upload address per upload. Declare their names in `upload.query` (up to 8,
  e.g. `"query": ["p", "s"]`) and pass the values with the call:
  `pcbjam.http.upload('fab', { path: '/upload', query: { p, s }, bundleId })`.
  Each value is 1 to 512 characters of `A-Z a-z 0-9 _ -`, and may end in one
  or two `=` (the padding of a base64 token; pass it as `=`, not as `%3D`).
  PCBJam builds the query string itself, in name order; a parameter the
  endpoint does not declare is refused. Take the values out of the address
  the service gave you, and check its origin and path first.
- `http.upload` sends the stored bundle as `multipart/form-data`: your `fields`
  (up to 16, 1,024 characters each, no line breaks) and the ZIP under the
  declared field name, with the bundle's file name. The bytes go from PCBJam's
  servers to the endpoint; they never pass through the plugin. The answer must
  be JSON; `text/plain` or `text/html` is accepted only if the body parses as
  JSON. Same budgets and approval rules as `http.request`.
- `ui.openExternal(url)` (permission `ui:open-external`) opens an https page
  in a **new tab** after the user confirms, never inside PCBJam. The page must
  be on one of your approved endpoint sites: its host or a subdomain of its
  site (`www.example.com` allows `example.com` and `*.example.com`); no
  credentials or ports. Returns `opened` or `cancelled`.

## Guided tours and pointers

Needs `editor:overlay`. PCBJam draws everything (the card, the highlight and a
"from *your plugin's name*" label); you supply plain text and targets. Your
plugin's code does not run between commands, so a tour is **data** that
PCBJam runs for you: it watches the editor, moves to the right step, survives
a reload, the page switch between editors and a closed tab (with `resume`),
and stops when your plugin stops.

```js
pcbjam.handle('start-tour', () => pcbjam.tour.start({
  id: 'first-resistor',
  editor: 'eeschema',
  steps: [
    { id: 'tool', target: 'tool:eeschema.InteractiveDrawing.placeSymbol', spotlight: true,
      text: 'Click Place Symbols, then click on the sheet.',
      until: { any: [{ dialogOpened: 'DIALOG_SYMBOL_CHOOSER' }, { symbols: { libId: 'Device:R', min: 1, new: true } }] } },
    { id: 'search', when: { dialogOpen: 'DIALOG_SYMBOL_CHOOSER' },
      target: 'dialog:DIALOG_SYMBOL_CHOOSER/control:searchctrl', placement: 'right',
      text: 'Type R and pick R from the Device library.',
      until: { symbols: { libId: 'Device:R', min: 1, new: true } } },
    { id: 'place', text: 'Click on the sheet to place it.',
      until: { symbols: { libId: 'Device:R', min: 1, new: true } } },
    { id: 'done', target: 'new:Device:R', text: 'Your first resistor!', until: { next: true } },
  ],
}));
```

The shown step is the first whose `when` holds (default: always) and whose
`until` is not met. Combine conditions with `all`, `any` and `not`. The last
step must end on `{ next: true }`; its Next finishes the tour.

**State conditions** are re-checked live, so undoing the work brings its step
back.

In the schematic editor:
- `dialogOpen`
- `symbols`: `new: true` counts only symbols placed since the tour started.
- `footprint`: every placed symbol of a `libId`, or one `ref`, has a
  footprint, or exactly the given one.
- `value`: every placed symbol of a `libId`, or one `ref`, has that value.
  Values compare as component values: `39`, `39R`, `39Ω` and `0.039k` are
  equal, as are `4k7` and `4.7k`; `m` is milli, `M` mega; a farad unit is
  dropped, so `10u`, `10uF` and `10µF` are equal; other text compares
  case-insensitively.
- `orientation`: every placed symbol of a `libId`, or one `ref`, is turned to
  one of the `angle`s and/or mirrored: `mirror: 'y'` is KiCad's Mirror
  Horizontally (the X key), `'x'` Mirror Vertically (the Y key), `'none'`
  unmirrored.
- `net`: one net contains a pin matching every selector (below).
- `noConnect`

In the PCB editor:
- `boardFootprints`: `{ref}`, `{fpid}` or all footprints, with a `min` count;
  `side: 'back'` keeps only those on the bottom; `inside: true` means every
  pad lies inside the closed board outline.
- `boardOutline: {closed: true}`: Edge.Cuts forms a closed outline.
- `unrouted: {max}`: connections still missing.
- `tracks: {min}`
- `vias: {min}`
- `zones`: copper zones of a `net`, on a `layer`, `filled` or not;
  `{net: 'GND', layer: 'B.Cu', filled: true}` is a filled ground fill on the
  bottom.
- `activeLayer`, e.g. `"Edge.Cuts"`.

**Event conditions** fire once: `next` (the card's Next button), `action` (an
editor action ran, e.g. `eeschema.InteractiveDrawing.placeSymbol`),
`dialogOpened`, `dialogClosed`, `checkFinished`, `simFinished` (KiCad's
simulator finished a run with data: `kind: 'tran'`, `minPoints`) and
`simTraces` (its plot shows all of `has`, e.g. `['I(D1)', 'I(D2)']`, after a
run or a probe click). A step whose `until` uses one stays done once it is met
while that step is on screen. The simulator and the footprint-assignment tool
count as open dialogs (`dialogOpen: 'SIMULATOR_FRAME'`, `'CVPCB_MAINFRAME'`).

Pin selectors: `{ libId, pin }` or `{ ref, pin }` (add `all: true` to require
**every** placed symbol of that `libId`, e.g. three LEDs in parallel), and
`{ power: '+5V' }` for the net a power symbol names:

```js
until: { all: [
  { net: [{ power: '+5V' }, { ref: 'J1', pin: '1' }, { libId: 'Device:R', pin: '1' }] },
  { net: [{ libId: 'Device:R', pin: '2' }, { libId: 'Device:LED', pin: '2', all: true }] },
  { noConnect: { ref: 'J1', pin: '2' } },
] }
```

Targets: `tool:<action name>`, `menu:<Title>` / `menu:<Title>/<Item>`,
`dialog:<CLASS>` and `dialog:<CLASS>/control:<type>[:<label>]` (type: the wx
class without `wx`, such as `button`, `textctrl` or `searchctrl`, or an
owner-drawn item such as `dataviewitem`), `item:<uuid>`, `footprint:<REF>` (a footprint on
the board, PCB editor), `symbol:<REF>` (a symbol on the shown sheet, schematic
editor), `area:x,y,w,h` and `point:x,y` in
internal units, and in tours `new:<libId>` (the newest symbol of that library
placed during the tour). A target that is not on screen shows the step's
`lostText`.

`tour.start(tour, {resume: true})` continues a tour of that `id` that is still
active in this project and answers `not-active` otherwise. Call it when your
panel opens. Progress is kept per project in the user's browser, so a reload,
an editor switch or the next visit continues on the same step (PCBJam also
reopens the panel that was left open in the project). `busy` means another
guide is on screen. `tour.status()` reports
the shown step. A one-off pointer without a tour:
`pcbjam.ui.overlay.show({target, text})` → `shown` or `not-found`;
`pcbjam.ui.overlay.clear()` removes it. Limits: 60 steps, 64 KiB per tour,
title 80 and text 600 characters; one tour or pointer per plugin.

Steps that latched on an event stay done the same way (a fresh `tour.start`
without `resume` forgets them). From the second step on, PCBJam adds a Back button: it shows the step
before again AND puts the document back the way it was when that step first
showed — a step that only shows inside a dialog is skipped, since going back
cannot reopen the dialog. `checkFinished: { kind: 'erc', maxErrors: 0 }`
holds when the user runs ERC (or `'drc'`) in its dialog and it reports no
errors — an event, so the step latches; `orientation: { ref: 'R1', angle:
[90, 270] }` checks how a symbol is turned, and `boardFootprints` takes an
`angle` list too. `celebrate: 'rainbow'` on a step throws a short
celebration at the mouse when the step shows (a chip only, for users who
prefer reduced motion) — for the moment a check comes back clean.

A tutorial the user should not lose half-way can set `closable: false` on the
tour: its cards have no × and Escape leaves them to the editor (cards often
say "press Esc"). The way out is your panel: closing it stops the tour without
ending it, and `tour.start(tour, {resume: true})` from the reopened panel
continues on the same step.

## Ship a part

Needs `library:write-parts`. A part your plugin brings (a KiCad symbol and/or
footprint as text) is saved into your plugin's own team library
(`plugin_<your id>`; you cannot choose another) after the user confirms, with
the same validation remote providers get. The symbol's Footprint field is set
to the saved footprint. With `place: true` (schematic editor) the symbol then
follows the cursor; the call resolves once the part is stored, not when it is
placed. A tour can wait for it with `{ symbols: { libId, min: 1 } }`.

```js
pcbjam.handle('add-connector', () => pcbjam.parts.save({
  displayName: 'USB-A PCB edge plug',
  symbol: { name: 'USB_A_PCB_Edge', text: SYMBOL_LIB_TEXT },      // a (kicad_symbol_lib …) with that symbol
  footprint: { name: 'USB_A_PCB_Edge', text: FOOTPRINT_TEXT },  // a (footprint …)
  place: true,
}));
// → { status: 'saved', library: 'plugin_usb_tutorial', symbolLibId: 'plugin_usb_tutorial:USB_A_PCB_Edge', … }
//   or { status: 'cancelled' }
```

Names: letters, digits, space, `_ . + -`, at most 64 characters. Symbol text
up to 512 KiB, footprint up to 2 MiB. Errors carry a code: `NOT_SIGNED_IN`,
`NO_TEAM_WRITE`, `INVALID_SYMBOL`, `INVALID_FOOTPRINT`, `TOO_LARGE`,
`LIB_WRITE_FAILED`.

## Read the schematic sheet

Needs `documents:read`, schematic editor only, while no dialog is open:

```js
const symbols = await pcbjam.schematic.symbols();
// [{uuid, libId: 'Device:R', ref: 'R1', value: '10k', footprint: 'Resistor_SMD:R_0603_1608Metric'}, …]
const nets = await pcbjam.schematic.connectivity();
// [{net: '+5V', pins: [{uuid, ref: 'R1', libId: 'Device:R', pin: '1', name: '', noConnect: false}]}, …]
```

Both describe the shown sheet as the engine sees it. Power symbols name their
net but their own `#PWR` pins are not listed; an unconnected pin sits alone in
a net named like `unconnected-(R2-Pad2)`; `noConnect` means an X marks it.

## Backend requests

Declare the exact destination in `manifest.json` and include both grants in
`permissions` for identity-bearing requests:

```json
{
  "endpoints": {
    "backend": {
      "origin": "https://api.your-domain.example",
      "paths": ["/v1/preferences"],
      "methods": ["GET", "POST"],
      "auth": "pcbjam-user"
    }
  },
  "permissions": ["ui:custom", "ui:project-data", "network:backend", "backend:identity:backend"]
}
```

```ts
const response = await pcbjam.http.request('backend', {
  method: 'POST', path: '/v1/preferences', json: { library: 'My library' }
});
// { status, headers: { 'content-type': 'application/json' }, body }
```

One endpoint, up to 16 exact paths; HTTPS port 443 only. A path may end in one
placeholder segment, `"/v1/jobs/{job}"`, for an id the backend issued: it
stands for 1 to 64 characters of `A-Z a-z 0-9 _ -` in that last segment (upload
paths stay exact). No query strings (apart from the declared parameters of an
[upload](#upload-a-bundle-and-open-a-page)),
redirects, percent-encoded paths, custom headers or arbitrary URLs. `GET` has no
`json`; `POST` requires it. `auth: "none"` only needs the network grant and sends
no identity. Network permission allows sending data the plugin can read.

The full request is limited to 128 KiB and the uncompressed JSON response to
256 KiB; deadline 30 seconds. Limits: two concurrent calls per activation, four
per account, 20/minute per account/plugin and 60/minute per account. A returned
HTTP error status is still a response; transport/policy failures reject with an
`Error`, optionally carrying `code` (for example `BACKEND_NOT_APPROVED`,
`DOMAIN_NOT_VERIFIED`, `RATE_LIMITED`, `DESTINATION_DENIED`, `UPSTREAM_TIMEOUT`,
`REDIRECT_DENIED`, `RESPONSE_TOO_LARGE`, `INVALID_RESPONSE`). Do not blindly retry
writes: a timeout can follow a successful backend write.

With `pcbjam-user`, PCBJam attaches a 60-second ES256 assertion on the server.
Your backend uses the starter verifier with fixed issuer, audience and plugin UUID.
It checks the exact method, URL and raw body, then atomically rejects reused
request IDs in shared durable storage. Key data by verified `(issuer, subject)`;
the subject is stable for this user/plugin, without exposing their email or
PCBJam account ID. Keep the raw request bytes until verification. JWT decoding
alone is not verification. Never accept a fallback user ID from plugin input.

[Download backend source and verifier](download/backend-preferences-source.zip).

## Direct requests

*Preview: available once PCBJam turns direct requests on for your account.*

If your API answers CORS and needs no PCBJam identity, your logic can call it
straight from the browser, without PCBJam's server in between. Declare each
site in `network` and request its `direct:<hostname>` permission:

```json
{
  "network": ["https://api.your-domain.example"],
  "permissions": ["ui:custom", "ui:project-data", "direct:api.your-domain.example"]
}
```

```ts
const response = await pcbjam.net.fetch('https://api.your-domain.example/v1/parts?q=R1', {
  headers: { accept: 'application/json' },
});
// { status, ok, contentType, text }
const parts = JSON.parse(response.text);
```

- **Sites:** 1-8 exact `https://` origins with a public hostname: no port,
  path, IP address or local name, and no PCBJam or Cloudflare (`workers.dev`,
  `pages.dev`) host. The user sees each site at install, as "Send data from
  your browser to api.your-domain.example", and an update that adds a site
  asks again.
- **CORS:** your API must allow the editor's origin (the request's `Origin`
  header) with `Access-Control-Allow-Origin`, and the `authorization` and
  `content-type` headers if you send them.
- **Fixed by PCBJam:** no cookies, no referrer, no cache and no redirects (a
  redirect fails the request). The browser itself refuses any site you didn't
  declare.
- **Limits:** `GET` or `POST`; headers `accept`, `content-type` and
  `authorization`; a string body up to 128 KiB; a response up to 1 MiB; 30
  seconds; 4 at once and 30 a minute. Requests run only while a command is
  handled, and the command must await them before it returns.
- **Errors** reject with an `Error` carrying `code`: `ORIGIN_NOT_DECLARED`,
  `INVALID_REQUEST`, `NETWORK_ERROR` (network, CORS or a redirect), `TIMEOUT`,
  `RESPONSE_TOO_LARGE` or `RATE_LIMITED`. An HTTP error status is a normal
  response with `ok: false`.

Use [backend requests](#backend-requests) instead when your server sends no
CORS headers, needs to know who the user is, or holds a secret.

## A UI on your own site

*Preview: available once PCBJam turns hosted UIs on for your account.*

Instead of a packaged `ui.html`, your plugin's interface can be a page on your own
site. The editor frames it, and the page runs whatever it needs: a full React bundle,
its own connections to your backend (a WebSocket included), its own storage. Your
logic (`main.js`) still runs in PCBJam's sandbox and is the only thing that calls the
editor.

```json
{
  "main": "main.js",
  "ui": { "kind": "hosted", "origin": "https://plugin.your-domain.example", "path": "/panel" },
  "permissions": ["ui:custom", "ui:project-data", "hosted:plugin.your-domain.example"]
}
```

```ts
import { connectPcbjamUI } from '@pcbjam/plugin-platform/src/hosted-ui-sdk.ts';
// The editors your page trusts; it refuses to connect to anything else.
const pcbjamUI = connectPcbjamUI({ editors: ['https://editor.pcbjam.com'] });
await pcbjamUI.ready;
const result = await pcbjamUI.call('my-command', { x: 1 });
```

- **The package** holds `manifest.json` and `main.js`, and no `ui.html`.
- **The site:** an `https://` origin with a public hostname, no port and no path; a
  Cloudflare `workers.dev` host is fine, a PCBJam host is not. `path` is the page the
  editor frames (default `/`). The user sees the site at install, as "Show a page from
  https://plugin.your-domain.example inside the editor", and moving the page to another
  origin or path needs a new release, a new review and fresh consent.
- **Review:** PCBJam approves the page before anyone can run it. You prove you control
  the site with the DNS TXT record the review gives you, or, where you can't add DNS
  records (`workers.dev`), by serving `{"pcbjam-plugin": ["<challenge>"]}` at
  `/.well-known/pcbjam-plugin.json`.
- **Headers your page must send** (the review reads them from your page and refuses it,
  naming the header, when one is missing):
  - `Cross-Origin-Embedder-Policy: require-corp` and
    `Cross-Origin-Resource-Policy: cross-origin`, or the editor (cross-origin isolated)
    can't show it;
  - `Content-Security-Policy: frame-ancestors <the editors>`, so no other site can frame
    it.
- **The connection:** the editor opens your page with `#<nonce>&parent=<editor origin>`.
  `connectPcbjamUI` answers only an editor in your list, and the calls work as the
  packaged UI's `pcbjamUI.call`, with the same limits.
- **Links to PCBJam:** a relative link stays on your site. `pcbjamUI.editorOrigin` is the
  editor that framed the page; build links to PCBJam pages on it, and open the project's
  files in the editor with `editor.openFile` from your logic instead.
- **Local development:** where the editor runs on `http://localhost`, a hosted page on
  `http://localhost:<port>` is accepted, and its review needs no proof.

### Follow the editor's theme

The person can run PCBJam in a light or a dark theme, and switch while your panel is open.
A page that ignores it stays light in a dark editor.

- `pcbjam.context.get()` has `theme`: `"light"` or `"dark"`.
- A hosted page also gets it in its address, next to the nonce (`#<nonce>&parent=…&theme=dark`),
  so it can paint in the right theme from its first frame. `connectPcbjamUI(...).theme()`
  reads it for you.
- When the person switches, the page gets a `theme.changed` event with `{ theme }`.

```js
const ui = connectPcbjamUI({ editors });
const apply = () => document.documentElement.classList.toggle('dark', ui.theme() === 'dark');
apply();
ui.on('theme.changed', apply);
```

A packaged page (no hosted origin) has no address field: ask your logic for
`context.get()` once, then listen for `theme.changed` (`pcbjamUI.on('theme.changed', …)`).
The web app's plugin pages (admin, settings) get `&theme=` the same way and are reloaded on
a switch. On an older editor `theme` is absent: fall back to light or to the system setting.

### Keep the panel open across files

With `"persistent": true` in `ui`, the panel stays open when the person opens another file,
switches between the schematic and the board, or the document turns read only. The page is
not reloaded and keeps its connection and its state; your logic gets a handle to the new
document, and the page gets a `context.changed` event (`pcbjamUI.on('context.changed', …)`)
with the file name, tool and read-only state. A handle kept from the previous document fails,
so read `documents.getCurrent()` again after a switch. Without it, the panel restarts with
each document as before.

```json
"ui": { "kind": "hosted", "origin": "https://plugin.your-domain.example", "path": "/", "persistent": true }
```

### Know who the person is

`identity.token()` gives your site a signed token about the person using the plugin, so your
backend can trust who is calling without its own sign-in. Your page asks your logic for it,
and sends it to your backend:

```js
// main.js
pcbjam.handle('identity', () => pcbjam.identity.token());
```

```ts
// your page
const { token } = await pcbjamUI.call('identity');
await fetch('/api/thing', { headers: { authorization: `Bearer ${token}` } });
```

- **The token:** an ES256 JWT with `typ: pcbjam-plugin-identity+jwt`, issued by PCBJam, with
  your page's origin as `aud` and your plugin's id; valid 5 minutes. Ask for a fresh one
  rather than storing it.
- **Verify it** with the public keys at `<issuer>/.well-known/pcbjam-plugin-jwks.json`, the
  issuer PCBJam gives you at review: check the signature, `iss`, `aud` (your origin) and
  `exp`.
- **The claims** are only the ones the person granted:

  | Permission | Claim |
  |---|---|
  | `identity:subject` | `sub`: a stable id for the person, different for every plugin |
  | `identity:account` | `uid`: their PCBJam account id |
  | `identity:role` | `role`: `admin` or `user` (needs an admin page in `contributes`) |
  | `identity:entitlements` | `pro` and `limits`: their plan and its limits |
  | `api:project` | `act`: the editor session, for a [project key](#use-pcbjam-from-your-server) |

- **Where:** the editor's panel, and your pages in the web app (below); a web page's token
  has no `act`. Tokens are rate limited per person.

### Pages in the web app

A hosted-UI plugin can also add pages to the PCBJam web app with `contributes`. Each entry is a
page of your site, framed like the panel, with a label and a path:

```json
"contributes": {
  "adminNav": [{ "label": "My plugin", "path": "/admin" }],
  "adminUser": [{ "label": "Usage", "path": "/admin/users/{userId}" }],
  "adminProject": [{ "label": "Activity", "path": "/admin/projects/{projectId}" }],
  "userSettings": [{ "label": "My plugin", "path": "/settings" }],
  "projectSettings": [{ "section": "git", "path": "/projects/{projectId}/git", "height": 200 }]
}
```

| Kind | Where it shows |
|---|---|
| `adminNav` | A page in the admin area's navigation (administrators only). |
| `adminUser` | A link on the admin page of a person, with `{userId}` filled in. |
| `adminProject` | A link on the admin page of a project, with `{projectId}` filled in. |
| `userSettings` | A page in the person's own settings. |
| `projectSettings` | A block in a project's settings section (`git`), `height` 40 to 2000 pixels; the page can `resize` itself. |

- Each kind holds 1 to 4 entries; a label is 1 to 40 characters; a path is absolute, with only
  the placeholders listed.
- These pages connect with `connectPcbjamUI` like the panel, but have no logic and no editor:
  `pcbjamUI.call` answers `context` (which page, and the ids), `identity` (a token, as above),
  `resize` (an embedded block) and `navigate` (another of your pages).
- An admin page sees that the person is an administrator only through the `role` claim. Check it
  on your server for every admin request; the web app hides the pages, but that is not
  access control.

### Higher limits

Any plugin, packaged or hosted, may ask for more than the default rates, up to PCBJam's
ceilings: a busy panel, say an assistant that edits in bursts. They are reviewed with your permissions.

```json
"limits": { "uiCommandsPer10s": 120, "hostCallsPer10s": 400 }
```

| Field | Default | Ceiling |
|---|---|---|
| `uiCommandsPer10s` | 20 | 120 |
| `hostCallsPer10s` | 40 | 400 |

`context.get().limits` reports the rates your plugin got.

### Use PCBJam from your server

With `api:project`, your server can call the PCBJam API as the person, on the project the
plugin is open in, with a short-lived project key. The manifest declares the most it may get:

```json
"api": {
  "access": "write",
  "paths": ["notes/"],
  "credentialKey": { "kty": "EC", "crv": "P-256", "x": "…", "y": "…" }
}
```

- **`access`:** `read`, or `write`. **`paths`** (optional, with `write`): 1 to 16
  project-relative files or folders (ending in `/`) that writes are limited to.
- **`credentialKey`:** the public half of your server's own ES256 key. The private half never
  leaves your server.
- **The exchange:** your page gets an identity token in the editor (it carries `act`) and
  sends it to your server. Your server signs a credential, an ES256 JWT with
  `typ: pcbjam-plugin-backend+jwt`, `iss` your plugin id, `aud`
  `<issuer>/api/plugin-platform/v1/api-keys`, `idt` the identity token's `jti`,
  valid at most 60 seconds, and posts both:

  ```http
  POST /api/plugin-platform/v1/api-keys
  {"identityToken": "…", "credential": "…", "access": "write", "paths": ["notes/"]}
  ```

  The answer is `{key, expiresAt, access, paths?, scope, project, projectId}`. The key works
  like a personal API key for that one project, for a day, and never for more than the person
  can do themselves. Ask for less than the manifest declares (`read`, or
  narrower `paths`) when a task needs less.
- **Limits:** 5 live keys per person, plugin and project; a sixth exchange revokes the oldest.
  Ask for a fresh key per session rather than keeping one. The person sees your plugin's keys
  among their API keys and can revoke them.
- **Writes with `paths`** go only through `PUT /…/files/<path>` inside those paths.

## Edit the design

*Preview: available once PCBJam turns plugin edits on for your account.*

With `board:write` (PCB editor) or `schematic:write` (schematic editor), your logic can create,
change and delete items. Each call is one native KiCad commit: one undo step for the user,
sent to collaborators like any edit. Items are KiCad item text, as `items.get` and
`documents.snapshot` return them: an existing uuid replaces that item, a new uuid adds one.

```ts
const result = await pcbjam.board.edit({
  label: 'Widen GND',
  upsert: [{ sexpr: '(segment (start 50.8 50.8) (end 101.6 50.8) (width 0.5) (layer "F.Cu") (net "GND") (uuid "…"))' }],
  remove: ['8f6c…'],
});
// { status: 'applied', added: [...], changed: [...], removed: [...] } or { status: 'cancelled' }
```

- **Board items:** `segment`, `arc`, `via`, `zone`, `footprint` (with its pads and fields),
  `gr_line`, `gr_arc`, `gr_circle`, `gr_rect`, `gr_poly`, `gr_text`, `gr_text_box`,
  `dimension`. Nets go by name (`(net "GND")`) and must exist on the board.
- **Schematic items** (the shown sheet): `symbol`, `wire`, `bus`, `bus_entry`, `junction`,
  `no_connect`, labels, `text`, `text_box` and shapes. `schematic.edit` also takes
  `libSymbols`: `(symbol "Lib:Name" …)` definitions for symbols the sheet doesn't have yet.
- **Not editable:** files, the project, board setup, layers, net classes, sheets, groups.
  `remove` takes top-level items; a pad or pin changes through its footprint or symbol.
- **All or nothing.** Errors reject with `code`: `HELD` (a collaborator is working on one of
  the items), `MISSING`, `INVALID`, `UNKNOWN_NET`, `BUSY` (a tool is running), `READ_ONLY`,
  `TOO_LARGE`.
- **Limits:** 2,000 items and 4 MiB per call, 512 KiB per item, 60 edits a minute per plugin.
  An edit that touches more than 50 items asks the user first and resolves `cancelled` if
  they decline.
- **Who sees what:** the undo menu names your plugin, collaborators see "via <plugin>" next to
  the person while it edits, and project history names it ("Alice (with Round Tracks) …").
  Viewers and commenters can't edit, with or without plugins.

## Not available

There is no raw WASM/pointer access, direct Yjs mutation, sibling-document loading,
change subscription, schematic geometry, user-profile API or OAuth delegation
signing. Design writes are confirmed symbol placement and, in preview, `board.edit` /
`schematic.edit`; `editor.select()` changes the selection, not the design.
The UI surfaces are a panel in the schematic or PCB editor, the guided tours and
pointers PCBJam draws for you, and, for a hosted UI, pages in the web app.

## Next

- [Build a plugin](build-a-plugin.md): your first plugin, step by step.
- [Plugin architecture](architecture.md): why the limits are what they are.
