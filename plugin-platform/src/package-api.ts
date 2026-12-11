import {validateBackendRequest, validateUploadRequest} from '../backend-contract.mjs';
import { z } from 'zod';
const empty = z.object({}).strict();
const id = z.string().min(1).max(128);
const revision = z.number().int().positive().safe();
const document = z.string().uuid();
const page = { cursor: z.number().int().min(0).max(50000), limit: z.number().int().min(1).max(100) };
const key = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/);
const request = (permission: string | null, input: z.ZodTypeAny) => ({ permission, input });
/** Serialized size of a JSON value; Infinity when it cannot be serialized. */
const jsonSize = (value: unknown) => { try { return JSON.stringify(value ?? null).length; } catch { return Infinity; } };
/** Plugin edits (plugins 0023): what one edit may carry, and above how many items the user confirms it. */
export const EDIT_LIMITS = Object.freeze({ items: 2000, itemBytes: 512 * 1024, totalBytes: 4 * 1024 * 1024, libSymbols: 64, confirmAbove: 50 });
const itemText = z.string().min(1).max(EDIT_LIMITS.itemBytes);
const editInput = (libSymbols: boolean) => z.object({
    label: z.string().min(1).max(100),
    upsert: z.array(z.object({ sexpr: itemText }).strict()).max(EDIT_LIMITS.items),
    remove: z.array(z.string().uuid()).max(EDIT_LIMITS.items),
    ...(libSymbols ? { libSymbols: z.array(itemText).max(EDIT_LIMITS.libSymbols).optional() } : {}),
    // Why the user is asked first, whatever the edit's size: the editor shows it on its approval card.
    ask: z.string().min(1).max(300).optional(),
}).strict()
    .refine(v => v.upsert.length + v.remove.length >= 1 && v.upsert.length + v.remove.length <= EDIT_LIMITS.items, 'An edit changes 1 to 2000 items')
    .refine(v => jsonSize(v) <= EDIT_LIMITS.totalBytes + 64 * 1024, 'Edit exceeds 4 MiB');
/** A one-off overlay pointer (overlay-system 0003). Plain text only; the host draws it and names the plugin. */
const pointer = z.object({
    target: z.string().min(1).max(512),
    title: z.string().max(80).optional(),
    text: z.string().min(1).max(600),
    lostText: z.string().max(600).optional(),
    placement: z.enum(['auto', 'top', 'bottom', 'left', 'right']).optional(),
    spotlight: z.boolean().optional(),
    pulse: z.boolean().optional(),
}).strict();
export type PointerStep = z.infer<typeof pointer>;
/** A part a plugin ships (overlay-system 0003 phase 4): KiCad symbol and/or footprint text. */
const partName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 _.+-]{0,63}$/);
const partSave = z.object({
    displayName: z.string().min(1).max(100),
    symbol: z.object({ name: partName, text: z.string().min(1).max(512 * 1024) }).strict().optional(),
    footprint: z.object({ name: partName, text: z.string().min(1).max(2 * 1024 * 1024) }).strict().optional(),
    place: z.boolean(),
}).strict().refine(part => !!part.symbol || !!part.footprint, 'A part needs a symbol or a footprint');
export type PartSaveRequest = z.infer<typeof partSave>;
/**
 * Exports the server runs with KiCad's own exporters on the stored project, and the
 * editor surface each needs. Output bytes stay on the server; a plugin gets ids.
 */
export const EXPORT_KINDS = Object.freeze({
    gerbers: { tool: 'gerbers', surface: 'editor:pcbnew' },
    drill: { tool: 'drill', surface: 'editor:pcbnew' },
    ipc356: { tool: 'ipc356', surface: 'editor:pcbnew' },
    'fab-components': { tool: 'fab_components', surface: 'editor:pcbnew' },
} as const);
export type ExportKind = keyof typeof EXPORT_KINDS;
/**
 * Whether `url` may be opened for a plugin whose approved endpoints are `origins`: https, no
 * credentials, and the endpoint's host or a subdomain of its site (www.example.com allows
 * example.com and *.example.com).
 */
export function externalUrlAllowed(url: string, origins: string[]) {
    let parsed: URL;
    try { parsed = new URL(url); } catch { return false; }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return false;
    return origins.some(origin => {
        const host = new URL(origin).hostname, site = host.replace(/^www\./, '');
        return parsed.hostname === host || parsed.hostname === site || parsed.hostname.endsWith('.' + site);
    });
}
export const EXPORT_LIMITS = Object.freeze({ jsonBytes: 1024 * 1024, bundleBytes: 32 * 1024 * 1024, extraFiles: 16, extraBytes: 2 * 1024 * 1024, bundleParts: 8, ttlMs: 60 * 60 * 1000 });
const exportFile = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,120}$/);
const exportId = z.string().uuid();
const exportKind = z.enum(Object.keys(EXPORT_KINDS) as [ExportKind, ...ExportKind[]]);
/**
 * What a plugin may change about an export (plugins 0027), per kind; kinds that are not listed take
 * no options. Every option is a switch or a list of names from a fixed character set: they become
 * flags of KiCad's own exporter, never paths or free text. Left out = the export as it always was.
 */
const exportLayer = z.string().regex(/^[A-Za-z0-9]{1,16}(\.[A-Za-z0-9]{1,16})?$/);
export const EXPORT_OPTIONS = Object.freeze({
    gerbers: z.object({
        /** KiCad's layer names (`F.Cu`, `F.SilkS`, `Edge.Cuts`), in plot order; a layer the board has not enabled is left out. */
        layers: z.array(exportLayer).min(1).max(64).refine(v => new Set(v).size === v.length, 'Each layer at most once').optional(),
        /** Name each file by KiCad's layer name (`board-F_SilkS.gbr`), not by the board's own name for the layer. */
        canonicalNames: z.boolean().optional(),
        /** false: every file ends in `.gbr`. Default: Protel extensions (`.gtl`, `.gbl`, ...). */
        protelExtensions: z.boolean().optional(),
        /** false: no `.gbrjob` file. */
        jobFile: z.boolean().optional(),
        /** Plot with solder mask expansion and minimum web width 0 (the saved board is not changed). */
        zeroMaskExpansion: z.boolean().optional(),
        zeroMaskMinWidth: z.boolean().optional(),
        /** Decimal places of the coordinates. Default 5. */
        precision: z.union([z.literal(5), z.literal(6)]).optional(),
    }).strict(),
    drill: z.object({
        /** Plated and non-plated holes in two files (`board-PTH.drl`, `board-NPTH.drl`). Default: one file. */
        separatePlated: z.boolean().optional(),
        minimalHeader: z.boolean().optional(),
        /** Oval holes as routed slots (G00/G01), not the canned G85 slot. */
        routeOvalHoles: z.boolean().optional(),
    }).strict(),
} as const);
export type ExportOptions = { [K in keyof typeof EXPORT_OPTIONS]?: z.infer<(typeof EXPORT_OPTIONS)[K]> };
/** Options keyed by kind, as they travel: `{ gerbers: {...}, drill: {...} }`. */
const exportOptions = z.object({ gerbers: EXPORT_OPTIONS.gerbers.optional(), drill: EXPORT_OPTIONS.drill.optional() }).strict();
/** The complete host operation allowlist. Tests must cover every entry. */
export const METHODS = {
    // Dynamic endpoint grants are checked by both the host and server.
    'http.request': request(null, z.unknown().transform((value,ctx)=>{try{return validateBackendRequest(value);}catch{ctx.addIssue({code:z.ZodIssueCode.custom,message:'Invalid backend request'});return z.NEVER;}})),
    // Upload a bundle to an approved endpoint path that declares `upload`; same dynamic grants as http.request.
    'http.upload': request(null, z.unknown().transform((value,ctx)=>{try{return validateUploadRequest(value);}catch{ctx.addIssue({code:z.ZodIssueCode.custom,message:'Invalid upload request'});return z.NEVER;}})),
    // An HTTPS request from the plugin's Worker to a site its manifest declares and the user
    // granted (plugins 0022 M3). It runs in the Worker, under its CSP; the editor never receives it.
    'net.fetch': request(null, z.object({ url: z.string().max(2048), method: z.enum(['GET', 'POST']), headers: z.record(z.string()), body: z.string().nullable() }).strict()),
    // A new browser tab on one of the plugin's approved endpoint sites, after the user confirms.
    'ui.openExternal': request('ui:open-external', z.object({ url: z.string().url().max(2048) }).strict()),
    'context.get': request(null, empty),
    'project.getInfo': request('project:read-info', empty),
    'documents.list': request('project:read-info', z.object(page).strict()),
    'documents.getCurrent': request('documents:read', empty),
    'documents.snapshot': request('documents:read', z.object({ document, revision }).strict()),
    'documents.poll': request('documents:read', z.object({ document, since: revision }).strict()),
    'documents.exportStart': request('documents:read', z.object({ document, revision, types: z.array(z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)).max(8), omit: z.array(z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)).max(8), layout: z.boolean(), libSymbols: z.boolean() }).strict()),
    'documents.exportRead': request('documents:read', z.object({ export: z.string().uuid() }).strict()),
    // Same data as documents:read, as shapes the engine computed. The only inputs are two flags.
    'board.geometryStart': request('documents:read', z.object({ document, revision, include: z.array(z.enum(['tracks', 'zones'])).max(2).refine(v => new Set(v).size === v.length) }).strict()),
    'items.list': request('documents:read', z.object({ document, revision, ...page, types: z.array(z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)).max(8) }).strict()),
    'items.get': request('documents:read', z.object({ document, revision, ids: z.array(id).min(1).max(100).refine(v => new Set(v).size === v.length), partial: z.boolean().optional() }).strict()),
    'selection.get': request('editor:read-selection', empty),
    // Replaces the selection; items a collaborator holds are reported as held, never taken.
    'editor.select': request('editor:select', z.object({ document, ids: z.array(id.max(64)).max(500).refine(v => new Set(v).size === v.length) }).strict()),
    'storage.get': request('storage:local', z.object({ key }).strict()),
    'storage.set': request('storage:local', z.object({ key, value: z.unknown().refine(v => v !== undefined), expectedRevision: z.number().int().min(0).safe() }).strict()),
    'storage.delete': request('storage:local', z.object({ key, expectedRevision: z.number().int().min(0).safe() }).strict()),
    'storage.list': request('storage:local', empty),
    'files.choose': request('files:choose', z.object({ extensions: z.array(z.enum(['.kicad_sym', '.kicad_mod', '.txt', '.json'])).min(1).max(4) }).strict()),
    'files.readText': request('files:choose', z.object({ handle: id }).strict()),
    'files.close': request('files:choose', z.object({ handle: id }).strict()),
    'files.save': request('files:save', z.object({ name: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,90}\.(txt|json|csv|kicad_sym|kicad_mod|kicad_sch|kicad_pcb)$/), text: z.string().max(512 * 1024) }).strict()),
    // Active content gets its own grant. The host, not the plugin, writes the first bytes of the page.
    'files.saveHtml': request('files:save-html', z.object({ name: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,90}\.html$/), html: z.string().max(8 * 1024 * 1024) }).strict()),
    'files.saveImage': request('files:save', z.object({ name: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,90}\.png$/), base64: z.string().min(16).max(Math.ceil(4 * 1024 * 1024 / 3) * 4) }).strict()),
    // Server-side exports of the open document; bundles zip them for download.
    // `options`: keyed by the kind, only for the kind asked (plugins 0027).
    'exports.run': request('project:export', z.object({ kind: exportKind, options: exportOptions.optional() }).strict()
        .refine(v => Object.keys(v.options ?? {}).every(k => k === v.kind), 'Options are for the kind asked')),
    // Several exports of the open document in one KiCad run (one board load), in the order asked.
    'exports.runMany': request('project:export', z.object({ kinds: z.array(exportKind).min(1).max(Object.keys(EXPORT_KINDS).length).refine(v => new Set(v).size === v.length, 'Each export kind at most once'), options: exportOptions.optional() }).strict()
        .refine(v => Object.keys(v.options ?? {}).every(k => (v.kinds as string[]).includes(k)), 'Options are for the kinds asked')),
    'exports.readJson': request('project:export', z.object({ exportId, name: exportFile }).strict()),
    'exports.bundle': request('project:export', z.object({
        parts: z.array(z.object({ exportId, rename: z.record(exportFile, exportFile).optional() }).strict()).min(1).max(EXPORT_LIMITS.bundleParts),
        extraFiles: z.array(z.object({ name: exportFile, text: z.string().max(EXPORT_LIMITS.extraBytes) }).strict()).max(EXPORT_LIMITS.extraFiles).optional(),
        zipName: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9 _.-]{0,90}\.zip$/),
    }).strict()),
    'files.saveBundle': request('files:save', z.object({ bundleId: exportId }).strict()),
    'editor.requestPlacement': request('editor:place-items', z.object({ label: z.string().min(1).max(100), sexpr: z.string().max(512 * 1024) }).strict()),
    // Create, change and delete items of the open board or the shown sheet as one native commit:
    // one undo step, sent to collaborators like any edit (plugins 0023).
    'board.edit': request('board:write', editInput(false)),
    'schematic.edit': request('schematic:write', editInput(true)),
    // The part open in a library editor (the symbol or the footprint editor, also when it was
    // opened from the schematic or the board editor): read as it is on screen, unsaved changes included, and replaced by a
    // changed body as one undo step. Nothing is saved: Save stays the person's. `rev` is what
    // the read answered; an apply made from an older read is refused.
    'library.current': request('library:read', z.object({ kind: z.enum(['symbol', 'footprint']) }).strict()),
    // KiCad's own check of that part (the symbol editor's Check Symbol, the footprint editor's
    // Footprint Checker), as rows of text; and select-and-zoom to pins (a symbol) or pads and
    // items (a footprint), which changes nothing of the part.
    'library.check': request('library:read', z.object({ kind: z.enum(['symbol', 'footprint']) }).strict()),
    'library.show': request('library:read', z.object({
        kind: z.enum(['symbol', 'footprint']),
        pins: z.array(z.string().min(1).max(64)).max(400).optional(),
        pads: z.array(z.string().min(1).max(64)).max(400).optional(),
        uuids: z.array(z.string().regex(/^[0-9a-f-]{36}$/)).max(400).optional(),
        // A footprint: the row of the properties panel to select with the items ("Size X"); measuring rulers,
        // each [x0, y0, x1, y1] in mm from the footprint's origin; `clear` alone takes the last rulers away.
        property: z.string().min(1).max(60).optional(),
        rulers: z.array(z.tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()])).max(8).optional(),
        clear: z.boolean().optional(),
    }).strict()),
    // The editor's own Save on that part (what File > Save does there). The person asked for it: a Save
    // button beside an applied change, or Cmd/Ctrl+S pressed while the keyboard is in the plugin's page.
    'library.save': request('library:write', z.object({ kind: z.enum(['symbol', 'footprint']) }).strict()),
    'library.apply': request('library:write', z.object({
        kind: z.enum(['symbol', 'footprint']),
        label: z.string().min(1).max(100),
        body: z.string().min(1).max(4 * 1024 * 1024),
        rev: z.string().regex(/^[0-9a-f]{16}$/),
    }).strict()),
    // Guided tours over the editor (overlay-system 0003): a plugin hands the host a declarative
    // tour and the host runs it — plugin logic has no background life to watch the editor. The
    // editor adapter validates the definition itself; here only its size is bounded.
    'tour.start': request('editor:overlay', z.object({ tour: z.unknown().refine(value => jsonSize(value) <= 64 * 1024, 'Tour exceeds size limit'), resume: z.boolean().optional() }).strict()),
    'tour.stop': request('editor:overlay', empty),
    'tour.status': request('editor:overlay', empty),
    'ui.overlay.show': request('editor:overlay', pointer),
    'ui.overlay.clear': request('editor:overlay', empty),
    // A part the plugin ships, saved into the plugin's own team library after the user confirms;
    // with `place`, the symbol then follows the cursor in the schematic.
    'parts.save': request('library:write-parts', partSave),
    // The shown schematic sheet as the engine sees it: placed symbols, and nets with their pins.
    'schematic.symbols': request('documents:read', empty),
    'schematic.connectivity': request('documents:read', empty),
    // Every reference of the open schematic's hierarchy, with the sheet instance and file it is on.
    'schematic.references': request('documents:read', empty),
    // KiCad's Update PCB from Schematic on the open board (plugins 0025 §5.4): a dry run lists the
    // changes; a real run is one undo step, and anything that removes or rewires waits for the
    // user's approval in the editor's own dialog, never the plugin's.
    'board.updateFromSchematic': request('board:write', z.object({ dryRun: z.boolean(), deleteUnused: z.boolean().optional(), relinkByReference: z.boolean().optional() }).strict()),
    // The user clicks a point on the canvas (mm, on the document's grid); Esc cancels.
    'editor.pickPoint': request('editor:interact', z.object({ prompt: z.string().min(1).max(120) }).strict()),
    // Open another file of this project in the editor, after the user confirms.
    'editor.openFile': request('project:navigate', z.object({ path: z.string().min(1).max(500) }).strict()),
    // KiCad's own highlight: these items brightened and these nets highlighted, replacing what
    // the plugin highlighted before, for durationMs (default 5 s); both lists empty clears it.
    // A short-lived token for this plugin's own site, signed by PCBJam (plugins 0025 §5.5): its
    // audience is the hosted UI's origin, and each claim needs its identity:* permission.
    'identity.token': request(null, z.object({ audience: z.string().min(1).max(300).optional() }).strict()),
    'editor.highlight': request('editor:overlay', z.object({
        ids: z.array(id.max(64)).max(500).optional(),
        nets: z.array(z.string().min(1).max(256)).max(32).optional(),
        durationMs: z.number().int().min(500).max(60000).optional(),
    }).strict()),
    // The live simulation of the open schematic (ai-chat 0031): the run the person sees. Reading
    // it needs simulation:read; Play, Stop and setting a control (a switch, a button, a slider)
    // need simulation:control. None of them changes the document.
    'simulation.status': request('simulation:read', empty),
    'simulation.controls': request('simulation:read', empty),
    'simulation.read': request('simulation:read', z.object({
        refs: z.array(z.string().min(1).max(64)).max(200).optional(),
        settleMs: z.number().int().min(0).max(2000).optional(),
    }).strict()),
    'simulation.start': request('simulation:control', empty),
    'simulation.stop': request('simulation:control', empty),
    'simulation.setControl': request('simulation:control', z.object({
        ref: z.string().min(1).max(64),
        control: z.string().min(1).max(64).optional(),
        value: z.union([z.number().finite(), z.enum(['on', 'off'])]).optional(),
        pressMs: z.number().int().min(20).max(5000).optional(),
    }).strict().refine(v => (v.value === undefined) !== (v.pressMs === undefined), 'Give value or pressMs')),
    // Move the person's view (on a sheet, the sheet on screen, or the one `file` names): to an area
    // in mm, or around parts by reference (a pin's `C1.1` frames its part). Changes nothing in the
    // document.
    'editor.frame': request('editor:overlay', z.object({
        x: z.number().finite().min(-10000).max(10000).optional(),
        y: z.number().finite().min(-10000).max(10000).optional(),
        halfW: z.number().finite().positive().max(10000).optional(),
        halfH: z.number().finite().positive().max(10000).optional(),
        refs: z.array(z.string().min(1).max(64)).min(1).max(100).optional(),
        // A sheet's project path: the schematic editor goes to that sheet of the hierarchy first.
        file: z.string().min(1).max(500).optional(),
    }).strict().refine(v => v.refs
        ? [v.x, v.y, v.halfW, v.halfH].every(n => n === undefined)
        : [v.x, v.y, v.halfW, v.halfH].every(n => n !== undefined), 'Give either x, y, halfW and halfH, or refs')),
} as const;
export type Method = keyof typeof METHODS;
export const LIMITS = Object.freeze({ snapshotBytes: 1024 * 1024, pageItems: 100, fileBytes: 4 * 1024 * 1024, exportBytes: 512 * 1024, storageBytes: 256 * 1024, storageValueBytes: 16 * 1024, storageKeys: 64, htmlBytes: 8 * 1024 * 1024, imageBytes: 4 * 1024 * 1024, selectItems: 500,
    // Enforcement values, published through context.get() so plugins can plan reads.
    // Host calls over the window are delayed, not rejected. The runtime Worker refuses a
    // fifth call in flight; the host repeats that bound in case the Worker is bypassed.
    // Two hosted authorization checks per call must stay under the server's per-user budget.
    responseBytes: 1024 * 1024, responseNodes: 100000, hostCallsPerWindow: 40, hostCallWindowMs: 10000, pendingHostCalls: 4,
    // Whole-document export: copy for at most exportSliceMs on the UI thread, then yield.
    exportSliceMs: 8, exportSliceChars: 256 * 1024, exportTotalChars: 32 * 1024 * 1024,
    // A hosted authorization this recent is reused for LEASED_READS; the revocation poll runs at the same interval.
    readLeaseMs: 2000,
    // Edits (plugins 0025 §5.3, the P3i measurement): one server check vouches for the next
    // edits for this long; revoking a plugin reaches an edit in flight within it.
    editLeaseMs: 2000,
    // A UI command carries one edit to the logic at most (a hosted chat's tidy of a whole sheet was
    // 52 KB, and over 64 KB the host stopped the plugin), so it may be as big as an edit may.
    uiCommandsPerWindow: 20, uiCommandWindowMs: 10000, uiCommandBytes: EDIT_LIMITS.totalBytes + 64 * 1024, commandTimeoutMs: 120000 });
/**
 * First bytes of every page saved through files.saveHtml. A saved page runs the plugin's code
 * outside PCBJam, with the user's design inside it; this keeps it from loading or sending anything.
 * A meta policy only governs what follows it, so it must come before any plugin byte. It cannot
 * stop the page navigating itself elsewhere: the consent text says the file contains code.
 */
export const SAVED_HTML_PREFIX = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri \'none\'; form-action \'none\'">\n';
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Decode and prove it is a PNG: the name says image, so the bytes must not be a page or a program. */
export function pngBytes(base64: string): Uint8Array {
    let binary: string;
    try { binary = atob(base64); }
    catch { throw new Error('Image is not valid base64'); }
    if (binary.length > LIMITS.imageBytes)
        throw new Error('Export exceeds size limit');
    if (binary.length < 16 || PNG_MAGIC.some((byte, index) => binary.charCodeAt(index) !== byte))
        throw new Error('Image is not a PNG');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++)
        bytes[i] = binary.charCodeAt(i);
    return bytes;
}
/**
 * Reads of the already-open document whose effect ends inside this tab. They may reuse a
 * hosted authorization up to LIMITS.readLeaseMs old. Everything with an effect outside the
 * plugin (files, placement, backends, storage writes) is authorized per call.
 */
/** Edits a recent server check vouches for (LIMITS.editLeaseMs); the server counts each edit when it lands. */
export const LEASED_EDITS: ReadonlySet<string> = new Set(['board.edit', 'schematic.edit']);
export const LEASED_READS: ReadonlySet<string> = new Set(['context.get', 'project.getInfo', 'documents.list', 'documents.getCurrent', 'documents.snapshot', 'documents.poll', 'schematic.symbols', 'schematic.connectivity', 'schematic.references', 'library.current', 'tour.status',
    'documents.exportStart', 'documents.exportRead', 'board.geometryStart', 'items.list', 'items.get', 'selection.get']);
/** Bound before stringify/recursive schema work. Return a detached JSON value. */
export function boundedJSON(value: unknown, maxBytes: number): any {
    let nodes = 0, units = 0;
    const seen = new Set<object>();
    function visit(v: any, depth: number): any {
        if (++nodes > 100000 || depth > 48)
            throw new Error('Data exceeds structure limits');
        if (typeof v === 'string') {
            units += v.length;
            if (units > maxBytes)
                throw new Error('Data exceeds size limit');
            return v;
        }
        if (v === null || typeof v === 'boolean')
            return v;
        if (typeof v === 'number' && Number.isFinite(v))
            return v;
        if (!v || typeof v !== 'object' || seen.has(v))
            throw new Error('Expected JSON data');
        seen.add(v);
        let result: any;
        if (Array.isArray(v))
            result = v.map(x => visit(x, depth + 1));
        else {
            if (Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null)
                throw new Error('Expected plain JSON object');
            result = Object.create(null);
            for (const [k, item] of Object.entries(v)) {
                units += k.length;
                if (units > maxBytes)
                    throw new Error('Data exceeds size limit');
                result[k] = visit(item, depth + 1);
            }
        }
        seen.delete(v);
        return result;
    }
    const copy = visit(value, 0), serialized = JSON.stringify(copy);
    if (new TextEncoder().encode(serialized).length > maxBytes)
        throw new Error('Data exceeds size limit');
    return copy;
}
export interface DocumentAdapter {
    projectInfo(): {
        id: string;
        scope: string;
        name: string;
        /** The tab's working copy, when it isn't the project's default. */
        copy?: { id: string; label: string };
        /** A library opened in its own editor: there is no project, and `id` is the library's. */
        library?: { id: string };
    };
    catalog(): Array<{
        name: string;
        kind: string;
        current: boolean;
    }>;
    revision(): number;
    items(cursor: number, limit: number, types: string[]): {
        items: Array<{
            id: string;
            type: string;
            parent: string | null;
        }>;
        nextCursor: number | null;
    };
    /** partial: items over the limits come back as {id, error} instead of failing the call. */
    getItems(ids: string[], partial?: boolean): unknown[];
    openExport(request: { types: string[]; omit: string[]; layout: boolean; libSymbols: boolean }): {
        /** Newline-delimited JSON text; throws once the document has changed. */
        read(budgetMs: number, maxChars: number): { text: string; done: boolean } | Promise<{ text: string; done: boolean }>;
    };
    openGeometry?(request: { tracks: boolean; zones: boolean }): {
        read(budgetMs: number, maxChars: number): Promise<{ text: string; done: boolean }>;
    };
    snapshot(): {
        root: string;
        items: unknown[];
        layout: unknown[];
        libSymbols: string[];
    };
    selection(): {
        revision: number;
        ids: string[];
    };
}
