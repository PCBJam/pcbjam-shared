/** PCBJam preview SDK v1. Browser/native objects are never passed to plugins. */
type PCBJamJSON = null | boolean | number | string | PCBJamJSON[] | {[key:string]:PCBJamJSON};
type PCBJamSNode = string | PCBJamSNode[];
type PCBJamSlot = {atom:string} | {k:string;v:PCBJamSlot[]} | {item:string};
type PCBJamDocumentRef = {document:string;revision:number};
type PCBJamItemSummary = {id:string;type:string;parent:string|null};
type PCBJamItem = PCBJamItemSummary & {body:PCBJamSlot[]};
/** TOO_LARGE: over the response limits on its own. DEFERRED: did not fit in this response; request it again. */
type PCBJamPolygon = {outline:[number,number][];holes?:[number,number][][]};
type PCBJamGeometryDrawing = {layer:string;text?:'reference'|'value'|'field'|'text';polygons:PCBJamPolygon[]};
/** `$` names the record: 'board' | 'footprint' | 'drawing' | 'tracks' | 'zone'. See the API guide for each shape. */
type PCBJamGeometryRecord = {$:string;[key:string]:any};
type PCBJamItemError = {id:string;error:'TOO_LARGE'|'DEFERRED'};
/** A placed symbol on the shown schematic sheet; `ref`, `value` and `footprint` as shown on this sheet;
 *  `angle` 0/90/180/270 and `mirror` ''/'x'/'y' its orientation; `x`/`y` its anchor in schematic units (10 000 per mm). */
type PCBJamSheetSymbol = {uuid:string;libId:string;ref:string;value:string;footprint:string;angle:0|90|180|270;mirror:''|'x'|'y';x:number;y:number};
/** A net with a pin on the shown sheet. Power symbols name their net (`+5V`) but their own `#PWR` pins are
 *  not listed; unconnected pins sit alone in `unconnected-(REF-PadN)`. `noConnect`: an X marks the pin. */
type PCBJamSheetNet = {net:string;pins:{uuid:string;ref:string;libId:string;pin:string;name:string;noConnect:boolean}[]};
/** A reference of the hierarchy: the symbol's uuid, the sheet instance's KIID path (a repeated sheet's copies have
 *  their own references) and that sheet's project file. */
type PCBJamSheetReference = {ref:string;uuid:string;sheet:string;file:string};
/** Where a pointer or tour step points: `tool:<action>`, `menu:<Title>[/<Item>]`, `dialog:<CLASS>[/control:<type>[:<label>]]`,
 *  `item:<uuid>`, `footprint:<REF>` (PCB editor), `symbol:<REF>` (schematic editor), `area:x,y,w,h` / `point:x,y` (world IU),
 *  `tooltip:<text>`; in tours also `new:<libId>`. */
type PCBJamTarget = string;
type PCBJamPointer = {target:PCBJamTarget;title?:string;text:string;lostText?:string;placement?:'auto'|'top'|'bottom'|'left'|'right';spotlight?:boolean;pulse?:boolean};
/** Selects pins: exactly one of libId/ref/power; `pin` for libId/ref; `all` = every placed matching symbol. */
type PCBJamPinSel = {libId:string;pin:string;all?:boolean} | {ref:string;pin:string;all?:boolean} | {power:string};
/** Tour conditions, evaluated by PCBJam. next/action/dialogOpened/dialogClosed/checkFinished/simFinished/simTraces are
 *  events (a step using one stays done once met while it is on screen); the rest are re-checked live. `checkFinished`:
 *  ERC or DRC ran in its dialog, optionally with at most `maxErrors` / `maxWarnings` (`{kind:'erc', maxErrors:0}` = a
 *  clean ERC). `simFinished`: KiCad's simulator finished a run with data (`kind`: 'tran', 'ac', 'op'…); `simTraces`:
 *  its plot shows all these traces ("I(D1)", "V(/OUT)"), after a run or a probe click. The simulator and the
 *  footprint-assignment tool count as open dialogs: `dialogOpen:'SIMULATOR_FRAME'` / `'CVPCB_MAINFRAME'`. */
type PCBJamTourCond =
  | {next:true} | {action:string} | {dialogOpened:string} | {dialogClosed:string} | {dialogOpen:string}
  | {checkFinished:{kind:'erc'|'drc';maxErrors?:number;maxWarnings?:number}}
  | {symbols:{libId:string;min:number;new?:boolean}}
  | {footprint:{libId:string;set:true|string} | {ref:string;set:true|string}}
  | {value:{libId:string;is:string} | {ref:string;is:string}}
  // Every placed matching symbol is turned to one of these angles and/or mirrored: 'y' is KiCad's Mirror
  // Horizontally (X key), 'x' Mirror Vertically (Y key), 'none' unmirrored. At least one of angle / mirror.
  | {orientation:({libId:string} | {ref:string}) & {angle?:(0|90|180|270)[];mirror?:'x'|'y'|'none'}}
  | {net:PCBJamPinSel[]} | {noConnect:PCBJamPinSel}
  // PCB editor: footprints on the board (by ref, fpid, or all; `inside` = every pad inside the closed outline),
  // a closed Edge.Cuts outline, connections still unrouted, track count, the active layer ("Edge.Cuts").
  // `angle`: every matching footprint is turned to one of these angles (degrees, ±0.5); `side` keeps only the
  // footprints on that side of the board. `vias`: at least this many; `zones`: copper zones of a net, on a layer,
  // filled or not (`{net:'GND', layer:'B.Cu', filled:true}` = a filled ground fill on the bottom).
  | {boardFootprints:{ref?:string;fpid?:string;side?:'front'|'back';min?:number;inside?:true;angle?:number[]}}
  | {boardOutline:{closed:true}} | {unrouted:{max:number}} | {tracks:{min:number}} | {activeLayer:string}
  | {vias:{min:number}} | {zones:{net?:string;layer?:string;filled?:boolean;min?:number}}
  | {simFinished:{kind?:string;minPoints?:number}} | {simTraces:{has:string[]}}
  | {all:PCBJamTourCond[]} | {any:PCBJamTourCond[]} | {not:PCBJamTourCond};
/** A declarative tour: the current step is the first whose `when` holds and whose `until` is not met.
 *  The last step must finish on `{next:true}`. At most 60 steps, 64 KiB. Event steps stay done across a
 *  reload, an editor switch and a closed tab (progress is kept per project, in this browser). Later steps get a Back button that also puts the document back the way it was when
 *  the earlier step first showed (steps that only show inside a dialog are skipped). `celebrate` throws a
 *  short host-drawn celebration when its step shows. `closable:false`: the cards have no × and Escape
 *  leaves them alone; closing your panel then pauses the tour (`resume` continues it). */
type PCBJamTour = {id:string;title?:string;editor:'eeschema'|'pcbnew';closable?:boolean;
  steps:(Omit<PCBJamPointer,'target'> & {id:string;target?:PCBJamTarget;celebrate?:'rainbow';when?:PCBJamTourCond;until:PCBJamTourCond})[]};
type PCBJamSimulationStatus = {
  state:"idle"|"starting"|"running"|"stopping";
  outcome?:"starting"|"running"|"stopped"|"not-started"|"ended";
  problem?:string;
  leftOut:{ref:string;why:string}[];
  power:{net:string;volts:number}[];
  notes:string[];
};
type PCBJamSimulationControl = {
  ref:string; control:string; part:string;
  kind:"momentary"|"toggle"|"range";
  /** Now: a toggle's "on"/"off", a range's number, a momentary's "released"/"held". */
  value:number|"on"|"off"|"released"|"held";
  min?:number; max?:number;
};
type PCBJamSimulationReading = {
  running:boolean;
  /** Simulated seconds since the run began. */
  time?:number;
  values:{ref:string;part:string;signal:string;value:number;average:number}[];
  consoles:{ref:string;tail:string;problems:number}[];
  problem?:string;
};
// BEGIN GENERATED HOST METHODS
type PCBJamHostMethod = "http.request" | "http.upload" | "net.fetch" | "ui.openExternal" | "context.get" | "project.getInfo" | "documents.list" | "documents.getCurrent" | "documents.snapshot" | "documents.poll" | "documents.exportStart" | "documents.exportRead" | "board.geometryStart" | "items.list" | "items.get" | "selection.get" | "editor.select" | "storage.get" | "storage.set" | "storage.delete" | "storage.list" | "files.choose" | "files.readText" | "files.close" | "files.save" | "files.saveHtml" | "files.saveImage" | "exports.run" | "exports.runMany" | "exports.readJson" | "exports.bundle" | "files.saveBundle" | "editor.requestPlacement" | "board.edit" | "schematic.edit" | "library.current" | "library.check" | "library.show" | "library.save" | "library.apply" | "tour.start" | "tour.stop" | "tour.status" | "ui.overlay.show" | "ui.overlay.clear" | "parts.save" | "schematic.symbols" | "schematic.connectivity" | "schematic.references" | "board.updateFromSchematic" | "editor.pickPoint" | "editor.openFile" | "identity.token" | "editor.highlight" | "simulation.status" | "simulation.controls" | "simulation.read" | "simulation.start" | "simulation.stop" | "simulation.setControl" | "editor.frame";
// END GENERATED HOST METHODS
/** How KiCad writes the Gerber files of `exports.run('gerbers', ...)`. Left out: as before. */
type PCBJamGerberOptions = {
  /** KiCad's layer names (`F.Cu`, `F.SilkS`, `Edge.Cuts`), in plot order. A layer the board has not enabled is left out. Default: every enabled layer. */
  layers?:string[];
  /** Name each file by KiCad's layer name (`board-F_SilkS.gbr`), not by the board's own name for that layer. */
  canonicalNames?:boolean;
  /** `false`: every file ends in `.gbr`. Default: Protel extensions (`.gtl`, `.gbl`, ...). */
  protelExtensions?:boolean;
  /** `false`: no `.gbrjob` file. */
  jobFile?:boolean;
  /** Plot the mask openings at pad size: the board's solder mask expansion counts as 0. The saved board is not changed. */
  zeroMaskExpansion?:boolean;
  /** Plot the mask without merged webs: the board's solder mask minimum width counts as 0. The saved board is not changed. */
  zeroMaskMinWidth?:boolean;
  /** Decimal places of the coordinates. Default 5. */
  precision?:5|6;
};
/** How KiCad writes the Excellon files of `exports.run('drill', ...)`. Left out: as before (one file, inches, full header). */
type PCBJamDrillOptions = {
  /** Plated and non-plated holes in two files (`board-PTH.drl`, `board-NPTH.drl`). */
  separatePlated?:boolean;
  minimalHeader?:boolean;
  /** Oval holes as routed slots (G00/G01), not the canned G85 slot. */
  routeOvalHoles?:boolean;
};
/** Plugin logic only, and only while a command is being handled: at most 32 pending, 60 s each,
 *  all cancelled when the command settles. An exception thrown from a callback stops the plugin. */
declare function setTimeout(callback:(...args:any[])=>unknown,ms?:number,...args:any[]):number;
declare function clearTimeout(id:number):void;
/** A plugin edit's outcome (plugins 0023): the item ids it added, changed and removed, or the user said no. */
type PCBJamPartKind='symbol'|'footprint';
type PCBJamEditResult={status:'applied';added:string[];changed:string[];removed:string[]}|{status:'cancelled'};
/** One line of KiCad's Update PCB report, as its dialog lists it. */
type PCBJamUpdateLine={severity:'error'|'warning'|'action'|'info';text:string};
declare const pcbjam: {
  /** An HTTPS request straight from your plugin to a site its manifest declares in `network` (with its
   *  `direct:<hostname>` permission, which the user accepts at install). The site must answer CORS for the
   *  editor's origin. PCBJam fixes the rest: no cookies, no referrer, no cache, no redirects. GET or POST;
   *  headers `accept`, `content-type`, `authorization`; a string body up to 128 KiB; at most 1 MiB back,
   *  30 s, 4 at once and 30 a minute; only while a command runs, and awaited before it returns.
   *  Errors carry `code`: ORIGIN_NOT_DECLARED, INVALID_REQUEST, NETWORK_ERROR, TIMEOUT,
   *  RESPONSE_TOO_LARGE or RATE_LIMITED. */
  net:{fetch(url:string,init?:{method?:'GET'|'POST';headers?:Record<string,string>;body?:string}):Promise<{status:number;ok:boolean;contentType:string|null;text:string}>};
  /** Approved HTTPS backend; no arbitrary URLs, headers or API keys. */
  http:{request(endpointId:string,request:{method:'GET';path:string}|{method:'POST';path:string;json:PCBJamJSON}):Promise<{status:number;headers:Record<string,string>;body:PCBJamJSON}>;
    /** POST a bundle (`exports.bundle`) as multipart/form-data to an endpoint path that declares `upload` in the
     *  manifest; `fields` become text form fields. The answer must be JSON. Same grants as `request`.
     *  `query`: for an endpoint that hands out a signed upload URL. Only the names the manifest lists in
     *  `upload.query`, values of 1 to 512 characters of `A-Z a-z 0-9 _ -`, then at most two `=` (base64 padding); PCBJam builds
     *  the query string. */
    upload(endpointId:string,request:{path:string;bundleId:string;fields?:Record<string,string>;query?:Record<string,string>}):Promise<{status:number;headers:Record<string,string>;body:PCBJamJSON}>};
  /** Open an https page of one of the plugin's approved endpoint sites in a new browser tab after the user confirms
   *  (needs `ui:open-external`). Never an iframe; the editor stays open. */
  ui:{openExternal(url:string):Promise<{status:'opened'|'cancelled'}>;
    /** One pointer over the editor (needs `editor:overlay`), drawn by PCBJam with your plugin's name. It stays
     *  until cleared or the plugin stops. `not-found`: the target is not on screen now (the card shows
     *  `lostText`). Refused while your tour runs. */
    overlay:{show(step:PCBJamPointer):Promise<{status:'shown'|'not-found'}>;clear():Promise<null>}};
  /** A guided tour PCBJam runs for you (needs `editor:overlay`): it keeps going between commands, follows the
   *  user's state, and stops when your plugin stops. `resume:true` continues a tour of that id still active in
   *  this project in this browser (after a reload, the page switch between editors, or the next visit) and
   *  answers `not-active` otherwise. `busy`: another tour is running. */
  tour:{start(tour:PCBJamTour,options?:{resume?:boolean}):Promise<{status:'started'|'not-active'|'busy'}>;
    stop():Promise<null>;
    status():Promise<{id:string|null;step:number;of:number;state:'active'|'done'|'dismissed'|'none'}>};
  /** Save a part you ship — KiCad symbol and/or footprint text — into your plugin's own team library
   *  (`plugin_<id>`), after the user confirms (needs `library:write-parts`). The symbol's Footprint field is set to
   *  the saved footprint. With `place: true` (schematic only) the symbol then follows the cursor; the call resolves
   *  once the part is stored, not when it is placed. `cancelled`: the user declined. */
  parts:{save(part:{displayName:string;symbol?:{name:string;text:string};footprint?:{name:string;text:string};place:boolean}):
    Promise<{status:'saved';library:string;symbolLibId?:string;footprintLibId?:string}|{status:'cancelled'}>};
  /** The symbol or footprint open in its editor, also when that editor was opened from the schematic or the board
   *  editor. Reading needs `library:read`, changing needs `library:write`. `kind` is `'symbol'` when left out. */
  library:{
    /** The open part as text, unsaved changes included; `{open:false}` when none is open. A derived symbol comes
     *  flattened, with `extends` naming its parent. Pass `rev` back to `apply`. */
    current(kind?:PCBJamPartKind):Promise<{open:false}|{open:true;lib:string;name:string;body:string;rev:string;modified:boolean;readOnly:boolean;extends?:string;[more:string]:unknown}>;
    /** KiCad's own check of the open part (Check Symbol, Footprint Checker) without its dialog. A symbol's
     *  messages are text; a footprint's are `{error, detail?, pads?}`. */
    check(kind?:PCBJamPartKind):Promise<{open:false;unsupported?:boolean}|{open:true;lib:string;name:string;rev:string;messages:(string|{error:string;detail?:string;pads?:string[]})[]}>;
    /** Select pins (a symbol) or pads and items by uuid (a footprint) and bring them into view. For a footprint
     *  also: `property` selects that row of the properties panel, `rulers` draws measuring rulers (each
     *  `[x0, y0, x1, y1]` in mm from the footprint's origin) until the next call, and `clear:true` alone removes
     *  them. The part is not changed. */
    show(what:{kind?:PCBJamPartKind;pins?:string[];pads?:string[];uuids?:string[];property?:string;rulers?:[number,number,number,number][];clear?:boolean}):Promise<{status:'shown';shown:number}>;
    /** Replace the open part with `body` as one undo step named `label`. Refused when the editor no longer shows
     *  what `rev` was read from. Nothing is saved. A derived symbol takes only its fields. */
    apply(change:{kind?:PCBJamPartKind;label:string;body:string;rev:string}):Promise<{status:'applied';rev:string}>;
    /** The editor's own Save on the open part, as File > Save does: for a Save button the person presses, or
     *  Cmd/Ctrl+S pressed in your page. */
    save(kind?:PCBJamPartKind):Promise<{status:'saved';modified:boolean}>};
  /** Schematic editor only (needs `documents:read`): the shown sheet as the engine sees it. */
  schematic:{symbols():Promise<PCBJamSheetSymbol[]>;connectivity():Promise<PCBJamSheetNet[]>;
    /** Schematic editor, needs `documents:read`: every reference of the open schematic's hierarchy, on every sheet,
     *  power symbols left out. Pass one to `editor.frame({refs})` to take the person to it. */
    references():Promise<PCBJamSheetReference[]>;
    /** Schematic editor, shown sheet, needs `schematic:write`. Like `board.edit` for `(symbol …)`, `(wire …)`,
     *  `(junction …)`, `(no_connect …)`, labels, `(text …)` and shapes; `libSymbols` carries `(symbol "Lib:Name" …)`
     *  definitions for symbols the sheet doesn't have yet. */
    edit(edit:{label:string;upsert?:{sexpr:string}[];remove?:string[];libSymbols?:string[];ask?:string}):Promise<PCBJamEditResult>};
  handle(command:string,handler:(params:any)=>unknown|Promise<unknown>):void;
  context:{get():Promise<{
    tool:string;fileName:string;readOnly:boolean;canPlaceItems:boolean;
    /** The editor's theme now. Absent on an editor that does not say. A switch reaches the page as the `theme.changed` event. */
    theme?:'light'|'dark';
    methods:PCBJamHostMethod[];
    /** Host calls over hostCallsPerWindow are delayed, never rejected. Keep at most pendingHostCalls
     *  in flight: await each call. UI commands over their window stop the plugin. */
    limits:{snapshotBytes:number;pageItems:number;fileBytes:number;exportBytes:number;storageBytes:number;storageValueBytes:number;storageKeys:number;htmlBytes:number;imageBytes:number;selectItems:number;
      responseBytes:number;responseNodes:number;hostCallsPerWindow:number;hostCallWindowMs:number;pendingHostCalls:number;
      exportSliceMs:number;exportSliceChars:number;exportTotalChars:number;readLeaseMs:number;
      uiCommandsPerWindow:number;uiCommandWindowMs:number;uiCommandBytes:number;commandTimeoutMs:number};
  }>};
  project:{getInfo():Promise<{id:string;scope:string;name:string;readOnly:boolean;copy?:{id:string;label:string};library?:{id:string}}>};
  documents:{
    /** File names from the editor's project catalog; no handles for closed docs. */
    list(options?:{cursor?:number;limit?:number}):Promise<{files:{name:string;kind:string;current:boolean}[];nextCursor:number|null}>;
    getCurrent():Promise<PCBJamDocumentRef & {name:string;readOnly:boolean}>;
    snapshot(ref:PCBJamDocumentRef):Promise<{revision:number;root:string;items:PCBJamItem[];layout:PCBJamSlot[];libSymbols:string[]}>;
    /** The whole document without the snapshot size limit. The editor copies it a few milliseconds at a
     *  time, so large boards do not stall the UI; a changed document rejects and you start again.
     *  `types` keeps only those item types; `omit` drops child forms by name at any depth, e.g.
     *  ['filled_polygon'] for zone fills. With `onItems`, batches are delivered as they arrive and not
     *  retained (`items` stays empty), which keeps memory low on big boards. */
    export(options:PCBJamDocumentRef & {types?:string[];omit?:string[];layout?:boolean;libSymbols?:boolean},onItems?:(items:PCBJamItem[])=>unknown|Promise<unknown>):Promise<{revision:number;root:string;items:PCBJamItem[];count:number;layout:PCBJamSlot[]|null;libSymbols:string[]}>;
    /** Pure serialization occurs in QuickJS after the bounded snapshot read. */
    getSexpr(ref:PCBJamDocumentRef):Promise<{revision:number;text:string}>;
    poll(options:{document:string;since:number}):Promise<{revision:number;changed:boolean}>;
  };
  items:{
    list(options:PCBJamDocumentRef & {cursor?:number;limit?:number;types?:string[]}):Promise<{revision:number;items:PCBJamItemSummary[];nextCursor:number|null}>;
    get(options:PCBJamDocumentRef & {ids:string[];partial?:false}):Promise<{revision:number;items:PCBJamItem[]}>;
    /** partial: one oversized item no longer fails the page; it comes back as {id, error}. */
    get(options:PCBJamDocumentRef & {ids:string[];partial:true}):Promise<{revision:number;items:(PCBJamItem|PCBJamItemError)[]}>;
  };
  selection:{get():Promise<PCBJamDocumentRef & {selectionRevision:number;ids:string[]}>};
  storage:{
    /** Revision belongs to the whole plugin/account/project namespace. */
    get(key:string):Promise<{revision:number;found:boolean;value:PCBJamJSON}>;
    set(options:{key:string;value:PCBJamJSON;expectedRevision:number}):Promise<{revision:number}>;
    delete(options:{key:string;expectedRevision:number}):Promise<{revision:number}>;
    list():Promise<{revision:number;keys:string[]}>;
  };
  sexpr:{
    parse(text:string):PCBJamSNode[];
    print(forms:PCBJamSNode[]):string;
    /** Structural item changes, not electrical/semantic validation. */
    diff(before:string,after:string):{added:string[];updated:string[];removed:string[];layoutChanged:boolean};
  };
  files:{
    choose(options:{extensions:('.kicad_sym'|'.kicad_mod'|'.txt'|'.json')[]}):Promise<{handle:string;name:string;size:number}|null>;
    readText(handle:string):Promise<string>;
    close(handle:string):Promise<null>;
    /** Confirms browser download handoff, not successful saving to disk. */
    save(proposal:{name:string;text:string}):Promise<{status:'download-requested'|'cancelled'}>;
    /** A standalone .html page (needs `files:save-html`), at most 8 MiB. PCBJam writes a network-blocking
     *  policy before your first byte: inline scripts, inline styles and data:/blob: images, fonts and media
     *  work; anything loaded from or sent to a server does not. Build the page in logic, not in ui.html. */
    saveHtml(proposal:{name:string;html:string}):Promise<{status:'download-requested'|'cancelled'}>;
    /** A .png from base64 (no data: prefix), at most 4 MiB decoded; anything that is not a PNG is refused. */
    saveImage(proposal:{name:string;base64:string}):Promise<{status:'download-requested'|'cancelled'}>;
    /** Download a ZIP made with `pcbjam.exports.bundle` (needs `files:save`), at most 32 MiB, after the user confirms. */
    saveBundle(proposal:{bundleId:string}):Promise<{status:'download-requested'|'cancelled'}>;
  };
  /** Server-side KiCad exports of the open document (needs `project:export`; hosted PCBJam, saved projects).
   *  `gerbers`, `drill`, `ipc356` and `fab-components` run in the PCB editor. Output bytes stay on the server:
   *  you get ids, file names and sizes, can read small JSON outputs, and can zip exports for download. */
  exports:{
    /** `options` (gerbers and drill only) change how KiCad writes the files; without them the export is as before.
     *  An older host ignores them: check the file names that come back. */
    run(kind:'gerbers',options?:PCBJamGerberOptions):Promise<{exportId:string;kind:string;files:{name:string;size:number}[]}>;
    run(kind:'drill',options?:PCBJamDrillOptions):Promise<{exportId:string;kind:string;files:{name:string;size:number}[]}>;
    run(kind:'ipc356'|'fab-components'):Promise<{exportId:string;kind:string;files:{name:string;size:number}[]}>;
    /** Several kinds of the open board in one KiCad run (the board loads once): faster than one `run` per kind.
     *  All or nothing, results in the order asked. Check `context.methods` for it; older hosts only have `run`.
     *  `options`: per kind, for the kinds asked. */
    runMany(kinds:('gerbers'|'drill'|'ipc356'|'fab-components')[],options?:{gerbers?:PCBJamGerberOptions;drill?:PCBJamDrillOptions}):Promise<{exportId:string;kind:string;files:{name:string;size:number}[]}[]>;
    /** A JSON output of an export, at most 1 MiB (e.g. `fab-components.json`). */
    readJson(exportId:string,name:string):Promise<PCBJamJSON>;
    /** Zip exports with text files you made (≤ 16 files, ≤ 2 MiB); `rename` maps an export's file names. */
    bundle(proposal:{parts:{exportId:string;rename?:Record<string,string>}[];extraFiles?:{name:string;text:string}[];zipName:string}):Promise<{bundleId:string;name:string;size:number;files:{name:string;size:number}[]}>;
  };
  board:{
    /** PCB editor only, needs `board:write`. Create, change and delete board items as ONE native commit: one
     *  undo step, sent to collaborators like any edit. `upsert` items are KiCad item text (`(segment …)`,
     *  `(via …)`, `(zone …)`, `(footprint …)`, `(gr_line …)`, …): an existing uuid replaces that item, a new one
     *  adds it; nets must already exist. `remove` takes top-level item ids. All or nothing: errors carry `code`
     *  (HELD: a collaborator holds an item, MISSING, INVALID, UNKNOWN_NET, BUSY, READ_ONLY). More than 50
     *  items ask the user first (`cancelled`). */
    edit(edit:{label:string;upsert?:{sexpr:string}[];remove?:string[];ask?:string}):Promise<PCBJamEditResult>;
    /** PCB editor only. The open board as shapes the editor computed, so you draw polygons instead of re-deriving
     *  pads, arcs and text: `board` (bbox, outline polygons, net names when tracks/zones are included), one record per
     *  footprint (ref, value, side, pos, angle, bbox, attrs, fields, pads with per-side polygons and hole polygons,
     *  drawings on silkscreen/fab/courtyard tagged reference|value|field|text), board drawings, and with `include`
     *  tracks/vias and zone fills. Millimetres, KiCad axes (Y down), degrees. Fetched in slices like
     *  documents.export(): rejects if the document changes; pass `onRecords` to process batches without keeping them. */
    geometry(options:PCBJamDocumentRef & {include?:('tracks'|'zones')[]},onRecords?:(records:PCBJamGeometryRecord[])=>unknown|Promise<unknown>):Promise<{revision:number;board:PCBJamGeometryRecord|null;footprints:PCBJamGeometryRecord[];drawings:PCBJamGeometryDrawing[];tracks:PCBJamJSON[];zones:PCBJamGeometryRecord[];count:number}>;
    /** PCB editor only, needs `board:write`. KiCad's Update PCB from Schematic on the open board. `dryRun` answers
     *  what it would change. Otherwise removals and rewires wait for the user's approval in the editor (`declined` if
     *  they say no); the run is one undo step. `relinkByReference` matches footprints to symbols by reference, not by
     *  symbol id: for symbols that moved to another sheet. Rejects with BUSY while another update runs or waits. */
    updateFromSchematic(options:{dryRun:boolean;deleteUnused?:boolean;relinkByReference?:boolean}):Promise<
      | {status:'previewed';report:PCBJamUpdateLine[];needsApproval:string[]}
      | {status:'applied';report:PCBJamUpdateLine[];added:string[];approved:string[]}
      | {status:'declined';needsApproval:string[]}
      | {error:string;code:string}>;
  };
  editor:{
    /** Confirms native tool handoff, not successful parsing/placement/saving. */
    requestPlacement(proposal:{label:string;sexpr:string}):Promise<{status:'placed'|'queued'|'cancelled'}>;
    /** Replace the editor selection with up to 500 items of the current document (`[]` clears it). Needs
     *  `editor:select`. `held` items are selected by a collaborator right now and were left alone; `missing`
     *  ids are not in the document. Rejects while the user has a tool running. */
    select(options:{document:string;ids:string[]}):Promise<{selected:string[];held:string[];missing:string[]}>;
    /** The user's next click on the canvas, in mm (snapped to the grid unless Alt is held); null if they cancel.
     *  Needs `editor:interact`. */
    pickPoint(prompt:string):Promise<{x:number;y:number}|null>;
    /** Asks the user to open another file of this project in the editor. Needs `project:navigate`. */
    openFile(path:string):Promise<{status:'opened'|'cancelled'}>;
    /** KiCad's own highlight on the open document: `ids` brightened, `nets` highlighted (the schematic editor shows
     *  the first net only), for `durationMs` (500–60000, default 5000). Replaces this plugin's previous highlight;
     *  both lists empty clears it. Needs `editor:overlay`. Changes nothing in the document. */
    highlight(options:{ids?:string[];nets?:string[];durationMs?:number}):Promise<{highlighted:string[];missing:string[];nets:string[];missingNets:string[]}>;
    /** Move the person's view, fitted into the canvas: to an area (centre `x`,`y` and half-extents in mm), or around
     *  parts by reference (`refs`; a pin's `C1.1` frames its part). On a sheet it is the sheet on screen; with `file`
     *  (a sheet's project path) the schematic editor goes to that sheet of the hierarchy first (`sheet`: the instance
     *  entered). `framed` is the area shown (null when no reference was found), `ids` the parts framed. Needs
     *  `editor:overlay`. Changes nothing in the document. */
    frame(request:({x:number;y:number;halfW:number;halfH:number}|{refs:string[]})&{file?:string}):Promise<{framed:{x:number;y:number;halfW:number;halfH:number}|null;ids:string[];missing:string[];sheet?:string}>;
  };
  /** The live simulation of the open schematic (the run the person sees on the sheet). Schematic editor only.
   *  Reading needs `simulation:read`; `start`, `stop` and `setControl` need `simulation:control`. Nothing here
   *  changes the document. */
  simulation:{
    /** Whether it runs, and what became of the run tried last: the symbols it left out and why, the supply
     *  wires powered by their names, and the problem that stopped it. */
    status():Promise<PCBJamSimulationStatus>;
    /** Play, as the toolbar button. Resolves when it runs, or with why it did not start. */
    start():Promise<PCBJamSimulationStatus>;
    stop():Promise<PCBJamSimulationStatus>;
    /** What a person can change while it runs: per control its symbol, kind and value now. */
    controls():Promise<PCBJamSimulationControl[]>;
    /** Set one control: a toggle `"on"`/`"off"`, a range to a number, or a momentary held for `pressMs` and released.
     *  `control` names it when the symbol has several. */
    setControl(request:{ref:string;control?:string;value?:number|"on"|"off";pressMs?:number}):Promise<PCBJamSimulationControl>;
    /** The values the sheet shows now, per symbol, after waiting `settleMs` (at most 2000), and the tail of each
     *  chip's serial console. */
    read(options?:{refs?:string[];settleMs?:number}):Promise<PCBJamSimulationReading>;
  };
  identity:{
    /** A signed token for this plugin's own site (a hosted UI only), valid 5 minutes. Send it to your backend and
     *  verify it with `createIdentityVerifier` from `@pcbjam/plugin-platform/backend-verifier.mjs`. Its audience is
     *  the hosted UI's origin. Claims: `enabled` always; `sub` with `identity:subject`; `uid` with
     *  `identity:account`; `role` with `identity:role`; `pro` and `limits` with `identity:entitlements`. */
    token(options?:{audience?:string}):Promise<{token:string;expiresAt:string}>;
  };
  randomUUID():string;
};
/** Only inside ui.html; handler logic runs in QuickJS. */
declare const pcbjamUI:{ready:Promise<void>;call(command:string,params?:unknown):Promise<any>};
