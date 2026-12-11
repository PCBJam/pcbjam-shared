import {backendPermissions, validateBackendRequest, validateUploadRequest, BACKEND_LIMITS, type BackendEndpoint} from '../backend-contract.mjs';
import { sitePermission, sitesSegment } from '../network-contract.mjs';
import { hostedUiUrl, isHostedUi, type HostedUi } from '../hosted-ui-contract.mjs';
import { effectiveRates } from '../manifest-limits.mjs';
const runtimeAsset = (name: string) => new URL(name, import.meta.url).href;
import { METHODS, LIMITS, LEASED_READS, LEASED_EDITS, SAVED_HTML_PREFIX, EXPORT_KINDS, EXPORT_LIMITS, externalUrlAllowed, pngBytes, boundedJSON, type Method, type DocumentAdapter, type PointerStep, type PartSaveRequest } from './package-api';
import { storageCall } from './package-storage';
import { platformConfiguration, platformRequest, platformBytes, platformPostBytes, verifyText, runtimeAssets, publishedMain } from './package-service';
import { browserExportStore, type BrowserExporter } from './browser-exports';
export type { BrowserExporter, BrowserExportRun } from './browser-exports';
export { configurePlatform } from './package-service';
export { cleanupPluginStorage } from './package-storage';
export interface PluginDescriptor {
    pluginId?: string;
    generation?: number;
    storageEpoch?: number;
    policyDigest?: string;
    grants?: string[];
    installed?: boolean;
    enabled?: boolean;
    /** Published in the marketplace: may load by hash (plugins 0022 M2). */
    published?: boolean;
    fileMetadata?: Record<string, {sha256:string;bytes:number}>;
    backends?: Array<BackendEndpoint & {endpoint:string;registrationId?:string;policyDigest:string;status:string;ready:boolean;audience?:string;issuer?:string}>;
    digest: string;
    manifest: {
        id: string;
        name: string;
        version: string;
        description: string;
        surfaces: string[];
        permissions: string[];
        endpoints?: Record<string,BackendEndpoint>;
        /** HTTPS sites the Worker may call directly (plugins 0022 M3). */
        network?: string[];
        uiSize?: {width: number; height: number};
    };
}
export interface EditorContext {
    tool: string;
    fileName: string;
    readOnly: boolean;
    canPlaceItems: boolean;
    /** The editor's theme now. Read on every call: the person can switch it while a panel is open. */
    theme?: 'light' | 'dark';
    /** The engine applies plugin edits (plugins 0023). Read on every call, like the flags below. */
    canEditItems?: boolean;
    /** Read on every call: the engine module can finish loading after the plugin mounts. */
    canSelectItems?: boolean;
    canReadGeometry?: boolean;
}
export interface PluginEditProposal {
    method: 'board.edit' | 'schematic.edit';
    label: string;
    upsert: { sexpr: string }[];
    remove: string[];
    libSymbols?: string[];
    /** The plugin's reason for asking the user first; the editor then confirms an edit of any size. */
    ask?: string;
}
export type PluginEditResult = { status: 'applied'; added: string[]; changed: string[]; removed: string[] } | { status: 'cancelled' };
export interface PackageHostOptions {
    plugin: PluginDescriptor;
    signal: AbortSignal;
    context(): EditorContext;
    chooseFile(extensions: string[], signal: AbortSignal): Promise<File | null>;
    requestPlacement(proposal: {
        label: string;
        sexpr: string;
    }, signal: AbortSignal): Promise<{
        status: string;
    }>;
    /** A plugin edit (plugins 0023) as one native commit. The editor confirms large edits, calls the
     *  authorization hook right before the native step, and resolves once the commit landed. */
    editItems?(proposal: PluginEditProposal, signal: AbortSignal): Promise<PluginEditResult>;
    /** KiCad's Update PCB on the open board (plugins 0025 §5.4). The editor asks the user, in its
     *  own dialog, before a run that removes or rewires; the plugin can't approve it. */
    updatePcb?(request: { dryRun: boolean; deleteUnused: boolean; relinkByReference?: boolean }, signal: AbortSignal): Promise<unknown>;
    /** The user's next click on the canvas, in mm; null when they cancel. */
    pickPoint?(prompt: string, signal: AbortSignal): Promise<{ x: number; y: number } | null>;
    /** Open another file of the project after the user confirms. */
    openFile?(path: string, signal: AbortSignal): Promise<{ status: 'opened' | 'cancelled' }>;
    /**
     * The live simulation of the open schematic (ai-chat 0031): the session the editor owns.
     * Left out in an editor without one; every method then answers "not available".
     */
    simulation?: {
        status(): Promise<unknown>;
        start(signal: AbortSignal): Promise<unknown>;
        stop(): Promise<unknown>;
        controls(): Promise<unknown>;
        setControl(request: { ref: string; control?: string; value?: number | 'on' | 'off'; pressMs?: number }, signal: AbortSignal): Promise<unknown>;
        read(request: { refs?: string[]; settleMs?: number }, signal: AbortSignal): Promise<unknown>;
    };
    /** KiCad's highlight of items and nets for a while; an empty request clears it. */
    highlight?(request: { ids: string[]; nets: string[]; durationMs: number }): Promise<{ highlighted: string[]; missing: string[]; nets: string[]; missingNets: string[] }>;
    /** Fit the person's view to an area of the open document in mm, or around parts by reference. */
    frame?(request: { x?: number; y?: number; halfW?: number; halfH?: number; refs?: string[]; file?: string }): Promise<{ framed: { x: number; y: number; halfW: number; halfH: number } | null; ids: string[]; missing: string[]; sheet?: string }>;
    onDisconnected(message: string): void;
    /** Run `exports.*` in the editor on the open board instead of on the server (plugins 0029). Unset, exports run on the server. */
    browserExports?: BrowserExporter;
    /**
     * A hosted page on localhost (the dev stack, plugins 0025 §12) reloaded itself after its
     * server restarted: the editor starts the plugin again with a fresh handshake instead of
     * stopping it. Unset, or on any other origin, a second page load stops the plugin.
     */
    onPageReloaded?(): void;
    documents?: DocumentAdapter;
    /** Stable trusted account/project binding, never supplied by a plugin. */
    storageBinding?(): string | null;
    authorize?(signal: AbortSignal): Promise<void>;
    /** Replace the editor selection. Must never take an item another collaborator holds, and must
     *  return only ids it was given. Absent where the engine cannot do this. */
    selectItems?(ids: string[], signal: AbortSignal): Promise<{ selected: string[]; held: string[]; missing: string[] }>;
    /** Draw the confirmation, authorize `method`, then download `bytes` as a file; never open or render them. */
    saveFile?(proposal: {
        name: string;
        /** Present for kind 'text' only. */
        text?: string;
        kind: 'text' | 'html' | 'image' | 'archive';
        bytes: Uint8Array;
        method: string;
    }, signal: AbortSignal): Promise<{
        status: 'download-requested' | 'cancelled';
    }>;
    /** Guided tours and pointers over the editor (overlay-system 0003). The adapter validates tour
     *  definitions, draws everything itself (plain text, the plugin named) and clears it all when
     *  the plugin stops. Absent where the editor has no overlay. */
    tours?: {
        start(tour: unknown, resume: boolean): { status: 'started' | 'not-active' | 'busy' };
        stop(): void;
        status(): { id: string | null; step: number; of: number; state: 'active' | 'done' | 'dismissed' | 'none' };
        showPointer(step: PointerStep): 'shown' | 'not-found';
        clearPointer(): void;
    };
    /** Draw the confirmation, authorize `parts.save`, then save the part into the plugin's own team
     *  library (never a library the plugin names) and optionally start its placement. Resolves once
     *  the part is stored; placement continues with the user. */
    savePart?(request: PartSaveRequest, signal: AbortSignal): Promise<{
        status: 'saved' | 'cancelled';
        library?: string;
        symbolLibId?: string;
        footprintLibId?: string;
    }>;
    /** The shown schematic sheet (overlay-system 0003): placed symbols and nets with their pins, as
     *  JSON-safe arrays. Absent outside the schematic editor or on engines without these reads. */
    sheet?: { symbols(): unknown[]; connectivity(): unknown[]; references?(): unknown[] };
    /** The part open in a library editor of this page (the symbol editor, also as a window of the
     *  schematic editor): read as shown, and replaced as one undo step. Absent on engines without it. */
    part?: {
        read(kind: 'symbol' | 'footprint'): unknown;
        check?(kind: 'symbol' | 'footprint'): unknown;
        save?(kind: 'symbol' | 'footprint', signal: AbortSignal): Promise<unknown>;
        show?(request: { kind: 'symbol' | 'footprint'; pins?: string[]; pads?: string[]; uuids?: string[]; property?: string; rulers?: Array<[number, number, number, number]>; clear?: boolean }, signal: AbortSignal): Promise<unknown>;
        apply(request: { kind: 'symbol' | 'footprint'; label: string; body: string; rev: string }, signal: AbortSignal): Promise<unknown>;
    };
    /** Draw the confirmation, then open `url` in a new tab (noopener). Never navigate the editor. */
    openExternal?(proposal: { url: string; site: string }, signal: AbortSignal): Promise<{ status: 'opened' | 'cancelled' }>;
    /** Test-only trusted configuration; publisher manifests cannot set origins. */
    uiOrigin?: string;
    /** Trusted confirmation UI must call this immediately before native effects. */
    onAuthorizationReady?(check:(method:string)=>Promise<void>):void;
    /** Editor-side checks (plugins 0022): calls are checked here, not by the server. The server
     *  is asked by the revocation check, by server-side methods' own routes, and per call only
     *  for writes outside this tab (SERVER_CHECKED). */
    localChecks?: boolean;
    /** Published releases load by hash (plugins 0022 M2): `main.js` and the UI page from immutable
     *  URLs, and an activation only once a call needs the server. From the editor's installed list,
     *  never from a plugin. */
    hashServing?: { userId: string; uiOrigin: string; placementEnabled: boolean; editsEnabled?: boolean };
    /** Direct sites (plugins 0022 M3): the plugin's granted
     *  `network` sites become reachable from its Worker, and only those. */
    network?: boolean;
}
/** With localChecks, these still ask the server on every call: they write to the project or a team library. */
const SERVER_CHECKED: ReadonlySet<string> = new Set(['editor.requestPlacement', 'parts.save', 'board.edit', 'schematic.edit', 'board.updateFromSchematic']);
/**
 * Host calls that may wait on the person (a file picker, a click to place, a card to confirm). The
 * UI command's timeout stops a plugin that runs away, not a person who takes their time: it stands
 * still while one of these waits, and starts again in full once the person has answered.
 */
const ASKS_PERSON: ReadonlySet<string> = new Set(['files.choose', 'editor.requestPlacement', 'editor.openFile', 'parts.save', 'board.edit', 'schematic.edit', 'board.updateFromSchematic']);
/** Methods whose server route names the activation. */
const needsActivation = (method: string) => method.startsWith('http.') || method.startsWith('exports.') || method === 'files.saveBundle' || method === 'identity.token';
/** With localChecks, how often the account and activation are re-checked (also when the tab is shown again). */
const REVOCATION_CHECK_MS = 30000;
async function api(path: string, method = 'GET', data?: unknown) {
    const response = await fetch('/plugin-dev/' + path, {
        method, credentials: 'omit', headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json', 'X-PCBJam-Plugin-Dev': '1' },
        body: data === undefined ? undefined : JSON.stringify(data),
    });
    const result = await response.json();
    if (!response.ok)
        throw new Error(result.error ?? 'Plugin operation failed');
    return result;
}
export const listPlugins = (): Promise<{
    plugins: PluginDescriptor[];
    permissions: Record<string, string>;
}> => platformConfiguration() ? platformRequest('installations') : api('plugins');
export const installPlugin = (plugin: PluginDescriptor | string): Promise<PluginDescriptor> => {
    if(!platformConfiguration())return api('install','POST',{digest:typeof plugin==='string'?plugin:plugin.digest});
    if(typeof plugin==='string'||!plugin.pluginId||!plugin.policyDigest)throw new Error('Review plugin permissions before installing');
    return platformRequest('installations/'+plugin.pluginId,'PUT',{digest:plugin.digest,policyDigest:plugin.policyDigest,
        grants:plugin.manifest.permissions,expectedGeneration:plugin.generation??0,enabled:true});
};
export const removePlugin = (id: string): Promise<void> => platformConfiguration() ? platformRequest('installations/'+id,'DELETE') : api('plugins', 'DELETE', { id });
export const setPluginEnabled = (plugin:PluginDescriptor,enabled:boolean) => platformRequest('installations/'+plugin.pluginId,'PUT',{
    digest:plugin.digest,policyDigest:plugin.policyDigest,grants:plugin.grants,expectedGeneration:plugin.generation,enabled,
});
export const resetPluginData = (id:string) => platformRequest('installations/'+id+'/reset-data','POST');
export async function preparePlugin(files: File[], zip: boolean): Promise<PluginDescriptor> {
    if (!files.length || files.length > 32 || files.reduce((n, f) => n + f.size, 0) > 12 * 1024 * 1024)
        throw new Error('Choose a plugin package with at most 32 files and 12 MiB');
    if (zip) {
        if (files.length !== 1 || files[0]!.size > 8 * 1024 * 1024)
            throw new Error('Choose one ZIP smaller than 8 MiB');
        const bytes = new Uint8Array(await files[0]!.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192)
            binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        const input={ kind: 'zip', base64: btoa(binary) };
        return platformConfiguration()?platformRequest('releases/prepare','POST',input):api('prepare','POST',input);
    }
    const input={ kind: 'folder', files: await Promise.all(files.map(async (file) => ({ path: file.webkitRelativePath || file.name, text: await file.text() }))) };
    return platformConfiguration()?platformRequest('releases/prepare','POST',input):api('prepare','POST',input);
}
function exact(value: any, fields: string[]) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value, key)))
        throw new Error('Invalid API arguments');
}
export async function mountPackagePlugin(container: HTMLElement, options: PackageHostOptions) {
    const controller = new AbortController(), signal = controller.signal;
    const files = new Map<string, File>(), channel = new MessageChannel(), uiChannel = new MessageChannel();
    let worker: Worker | undefined, frame: HTMLIFrameElement | undefined, closed = false, connected = false;
    let offered = false, loads = 0, lastUi = 0, lastHost = 0, activeId = 0;
    let commandTimer: ReturnType<typeof setTimeout> | undefined;
    /** Host calls in flight that wait on the person; the command timer stands still while there are any. */
    let askingPerson = 0;
    const startCommandTimer = () => {
        clearTimeout(commandTimer);
        commandTimer = setTimeout(() => fail('Plugin action timed out'), LIMITS.commandTimeoutMs);
    };
    let uiReadyTimer: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    const nonce = crypto.randomUUID();
    // A new handle per document: a persistent panel's references to the previous one fail.
    let documentHandle = crypto.randomUUID();
    // Exports the editor ran in the browser, and their bundles (browser-exports.ts). They belong to
    // the document they were made from: a move to another document clears them and stops a run
    // that is waiting (updateContext).
    const browserStore = browserExportStore();
    let browserRuns = new AbortController();
    const inBrowser = (method: string, params: any) => !!options.browserExports && (
        method === 'exports.run' || method === 'exports.runMany'
        || (method === 'exports.readJson' && browserStore.isExport(params?.exportId))
        || (method === 'exports.bundle' && Array.isArray(params?.parts) && params.parts.every((part: any) => browserStore.isExport(part?.exportId)))
        || (method === 'files.saveBundle' && browserStore.isBundle(params?.bundleId)));
    // A hosted UI (plugins 0025 §5.1) is framed from its own origin; a packaged one is an opaque document.
    const manifestUi = (options.plugin.manifest as unknown as { ui?: unknown }).ui;
    const hostedPage: HostedUi | undefined = isHostedUi(manifestUi) ? manifestUi : undefined;
    const uiPageOrigin = hostedPage ? new URL(hostedPage.origin).origin : 'null';
    const binding = options.storageBinding?.() ?? null;
    let activation: {id:string;grants:string[];userId:string;pluginId:string;storageEpoch:number;uiOrigin:string;placementEnabled:boolean;editsEnabled?:boolean;digest:string;manifest:unknown;startup?:{main:string;uiUrl:string}} | undefined;
    let grants=options.plugin.manifest.permissions;
    // The sites this plugin's Worker may reach (plugins 0022 M3), fixed when the Worker starts.
    let sites: string[] = [];
    // Loaded by hash: a published release, installed with its grants and storage epoch.
    const served = !!platformConfiguration() && !!options.hashServing && options.plugin.published === true && !!options.plugin.pluginId
        && Array.isArray(options.plugin.grants) && Number.isSafeInteger(options.plugin.storageEpoch) && Number.isSafeInteger(options.plugin.generation);
    // Whose hosted storage this is: the installed list's when loaded by hash, else the activation's.
    let owner: {userId:string;pluginId:string;storageEpoch:number} | undefined = served
        ? { userId: options.hashServing!.userId, pluginId: options.plugin.pluginId!, storageEpoch: options.plugin.storageEpoch! } : undefined;
    const activate = async (startup: boolean) => {
        const result = await platformRequest('activations','POST',{
            pluginId:options.plugin.pluginId,digest:options.plugin.digest,generation:options.plugin.generation,
            // A library opened in its own editor has no project: the activation names the library.
            ...(options.documents!.projectInfo().library?{libId:options.documents!.projectInfo().library!.id}:{projectId:options.documents!.projectInfo().id}),document:options.context().fileName,surface:'editor:'+options.context().tool,
            runtimeVersion:platformConfiguration()!.runtimeVersion,protocolVersion:1,...(startup?{}:{startup:false}),
        },signal);
        if(closed){void platformRequest('activations/'+result.id,'DELETE').catch(()=>{});throw new Error('Plugin stopped');}
        if(owner&&(result.userId!==owner.userId||result.pluginId!==owner.pluginId||result.storageEpoch!==owner.storageEpoch||result.digest!==options.plugin.digest)){
            fail('Plugin was removed or updated');throw new Error('Plugin was removed or updated');
        }
        activation=result;grants=result.grants;
        owner??={userId:result.userId,pluginId:result.pluginId,storageEpoch:result.storageEpoch};
    };
    // Loaded by hash, the activation is created by the first call that needs the server.
    let activating: Promise<void> | undefined;
    const activated = () => activation ? Promise.resolve() : activating ??= activate(false).finally(() => { activating = undefined; });
    const hosted = () => !!activation || served;
    // Keyed by permission: a lease only ever vouches for the grant the server actually checked.
    const leases=new Map<string,number>();
    const authorize=async(method='context.get',fresh=false)=>{
        // Grants, surface and the account/project binding are checked locally on every call.
        if(options.localChecks&&!fresh&&!SERVER_CHECKED.has(method)){check();return;}
        check();await options.authorize?.(signal);check();
        if(platformConfiguration()) {
            if(!activation&&!served)throw new Error('Plugin activation is missing');
            await activated();check();
            const id=activation!.id;
            const permission=(Object.hasOwn(METHODS,method)?METHODS[method as Method].permission:null)??'';
            const leaseMs=LEASED_EDITS.has(method)?LIMITS.editLeaseMs:LEASED_READS.has(method)?LIMITS.readLeaseMs:0;
            if(!fresh&&leaseMs&&performance.now()-(leases.get(permission)??-Infinity)<leaseMs)return;
            // A throttled check is not a denial: wait out the server's one-minute window
            // instead of ending the plugin. Nothing is delivered while unauthorized.
            for(let attempt=0;;attempt++) {
                try {await platformRequest('activations/'+id+'/check','POST',{method},signal);break;}
                catch(error){
                    // One wait fits inside the command timeout; after that the guest sees RATE_LIMITED.
                    if((error as {code?:string}).code==='RATE_LIMITED'&&!attempt){await sleep(60000-Date.now()%60000+500);check();continue;}
                    if((error as {code?:string}).code==='RATE_LIMITED')throw error;
                    fail('Plugin access ended. Reopen the plugin to continue.');throw error;
                }
            }
            leases.set(permission,performance.now());
            check();
        }
    };
    const check = () => {
        signal.throwIfAborted();
        if ((options.storageBinding?.() ?? null) !== binding)
            throw new Error('Plugin account or project changed');
        if (!options.plugin.manifest.surfaces.includes('editor:' + options.context().tool))
            throw new Error('Plugin is unavailable in this editor');
    };
    const SAVES = new Set(['files.save', 'files.saveHtml', 'files.saveImage']);
    const available = (method: string) => {
        if (method === 'net.fetch')
            return sites.length > 0;
        // Before the prefix rules below: `schematic.*` reads would otherwise claim schematic.edit.
        if (method === 'board.edit' || method === 'schematic.edit')
            return !!options.editItems && !options.context().readOnly && options.context().canEditItems === true
                && options.context().tool === (method === 'board.edit' ? 'pcbnew' : 'eeschema')
                && (!platformConfiguration() || (activation?.editsEnabled ?? (served && options.hashServing!.editsEnabled)) === true);
        if(method==='http.request')return hosted() && Object.entries(options.plugin.manifest.endpoints??{}).some(([name,p])=>Object.keys(backendPermissions({[name]:p})).every(grant=>grants.includes(grant)));
        if(method==='http.upload')return hosted() && Object.entries(options.plugin.manifest.endpoints??{}).some(([name,p])=>!!(p as BackendEndpoint).upload && Object.keys(backendPermissions({[name]:p})).every(grant=>grants.includes(grant)));
        if(method==='ui.openExternal')return hosted() && !!options.openExternal && Object.keys(options.plugin.manifest.endpoints??{}).length>0;
        if (SAVES.has(method))
            return !!options.saveFile;
        // Server-side exports exist only on the hosted platform, for the editors their kinds support.
        if (method.startsWith('exports.'))
            return hosted() && Object.values(EXPORT_KINDS).some(kind => kind.surface === 'editor:' + options.context().tool);
        if (method === 'files.saveBundle')
            return hosted() && !!options.saveFile;
        if (method === 'board.geometryStart')
            // The editor sets the flag for the PCB editor with a capable engine; the engine itself refuses anything else.
            return !!options.documents?.openGeometry && options.context().canReadGeometry === true;
        if (method === 'editor.select')
            return !!options.selectItems && !!options.documents && options.context().canSelectItems === true;
        if (method.startsWith('tour.') || method.startsWith('ui.overlay.'))
            return !!options.tours;
        if (method === 'parts.save')
            return !!options.savePart && !options.context().readOnly;
        if (method === 'library.current')
            return !!options.part;
        if (method === 'library.check')
            return !!options.part?.check;
        if (method === 'library.show')
            return !!options.part?.show;
        if (method === 'library.apply')
            return !!options.part && !options.context().readOnly;
        if (method === 'library.save')
            return !!options.part?.save && !options.context().readOnly;
        if (method === 'schematic.references')
            return !!options.sheet?.references && options.context().tool === 'eeschema';
        if (method.startsWith('schematic.'))
            return !!options.sheet && options.context().tool === 'eeschema';
        if (method === 'context.get' || method.startsWith('files.'))
            return true;
        if (method === 'board.updateFromSchematic')
            return !!options.updatePcb && !options.context().readOnly && options.context().tool === 'pcbnew';
        if (method === 'editor.pickPoint')
            return !!options.pickPoint;
        if (method === 'editor.openFile')
            return !!options.openFile && !!options.documents;
        if (method === 'editor.highlight')
            return !!options.highlight;
        if (method.startsWith('simulation.'))
            return !!options.simulation && options.context().tool === 'eeschema';
        if (method === 'editor.frame')
            return !!options.frame;
        if (method === 'identity.token')
            return hosted() && !!hostedPage;
        if (method === 'editor.requestPlacement')
            return !options.context().readOnly && options.context().canPlaceItems && (!platformConfiguration()||(activation?.placementEnabled ?? (served && options.hashServing!.placementEnabled))===true);
        if (method.startsWith('storage.'))
            return binding !== null;
        return !!options.documents;
    };
    const getDocument = (params: any, requireRevision = true) => {
        if (params.document !== documentHandle)
            throw new Error('Invalid or expired document handle');
        const revision = options.documents!.revision();
        if (requireRevision && params.revision !== revision)
            throw new Error('Document changed: get its current revision and retry');
        return revision;
    };
    let uiTimes: number[] = [], hostTimes: number[] = [], pendingHost = 0;
    // The plugin's own rates within the platform's ceilings (plugins 0025 §5.3), else the defaults.
    const rates = effectiveRates((options.plugin.manifest as { limits?: { uiCommandsPer10s?: number; hostCallsPer10s?: number } }).limits);
    let exportSession: { id: string; revision: number; cursor: { read(budgetMs: number, maxChars: number): { text: string; done: boolean } | Promise<{ text: string; done: boolean }> }; chars: number; lastEnd: number; lastCost: number } | undefined;
    const sleep = (ms: number) => new Promise<void>((resolve, reject) => {
        const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); if (signal.aborted) reject(new Error('Plugin stopped')); else resolve(); };
        const timer = setTimeout(done, ms);
        signal.addEventListener('abort', done, { once: true });
    });
    // An error here would mostly be retried in a tight loop. Delay calls over the
    // window in arrival order instead, so a plain read loop needs no pacing of its own.
    let paceQueue: Promise<void> = Promise.resolve();
    const pace = () => paceQueue = paceQueue.then(async () => {
        for (;;) {
            const now = performance.now();
            hostTimes = hostTimes.filter(t => now - t < LIMITS.hostCallWindowMs);
            if (hostTimes.length < rates.hostCallsPer10s) { hostTimes.push(now); return; }
            await sleep(hostTimes[0]! + LIMITS.hostCallWindowMs - now);
        }
    });
    let readyResolve!: () => void, readyReject!: (error: Error) => void;
    const ready = new Promise<void>((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    void ready.catch(() => { });
    const dispose = () => {
        if (closed)
            return;
        closed = true;
        controller.abort();
        options.signal.removeEventListener('abort', dispose);
        clearTimeout(commandTimer);
        clearTimeout(uiReadyTimer);
        clearInterval(poll);
        if(activation)void platformRequest('activations/'+activation.id,'DELETE').catch(()=>{});
        window.removeEventListener('message', handshake);
        files.clear();
        browserStore.clear();
        exportSession = undefined;
        worker?.terminate();
        frame?.remove();
        channel.port1.close();
        channel.port2.close();
        uiChannel.port1.close();
        uiChannel.port2.close();
        readyReject(new Error('Plugin stopped'));
    };
    const fail = (message: string) => { dispose(); options.onDisconnected(message); };
    function handshake(event: MessageEvent) {
        if (closed || offered || event.source !== frame?.contentWindow || event.origin !== uiPageOrigin || event.data?.type !== 'plugin-ui-ready' || event.data?.nonce !== nonce || event.data?.version !== 1)
            return;
        offered = true;
        frame!.contentWindow!.postMessage({ type: 'plugin-connect', version: 1, nonce }, '*', [uiChannel.port2]);
        window.removeEventListener('message', handshake);
    }
    const requirePermission = (permission: string) => { if (!grants.includes(permission))
        throw new Error('Permission denied: ' + permission); };
    async function callHost(method: string, params: any) {
        check();
        const spec = Object.hasOwn(METHODS, method) ? METHODS[method as Method] : null;
        if (!spec)
            throw new Error('Unknown PCBJam API method');
        if (spec.permission)
            requirePermission(spec.permission);
        if (!available(method))
            throw new Error('API unavailable in this context');
        if (!spec.input.safeParse(params).success)
            throw new Error('Invalid API arguments');
        await authorize(method);
        check();
        if (needsActivation(method) && !inBrowser(method, params)) { await activated(); check(); }
        const context = options.context();
        switch (method) {
            case 'http.request': {
                const endpoint=options.plugin.manifest.endpoints?.[params.endpointId];
                if(!endpoint)throw new Error('Undeclared backend');
                validateBackendRequest(params,endpoint);
                for(const permission of Object.keys(backendPermissions({[params.endpointId]:endpoint})))requirePermission(permission);
                return platformRequest('activations/'+activation!.id+'/http','POST',params,signal,BACKEND_LIMITS.hostDeadlineMs);
            }
            case 'http.upload': {
                const endpoint=options.plugin.manifest.endpoints?.[params.endpointId];
                if(!endpoint)throw new Error('Undeclared backend');
                validateUploadRequest(params,endpoint);
                for(const permission of Object.keys(backendPermissions({[params.endpointId]:endpoint})))requirePermission(permission);
                // A bundle zipped in the browser is stored on the server first, then sent like any other.
                if(browserStore.isBundle(params.bundleId)){
                    const id=activation!.id,handle=documentHandle;
                    const bundleId=await browserStore.serverBundle(params.bundleId,id,async bundle=>
                        String((await platformPostBytes('activations/'+id+'/bundles/browser?name='+encodeURIComponent(bundle.name),bundle.bytes,signal)).bundleId));
                    check();
                    // The panel moved to another document meanwhile: that bundle is not this document's.
                    if(handle!==documentHandle||activation?.id!==id)throw new Error('Bundle not found or expired');
                    params={...params,bundleId};
                }
                // The server sends the stored bundle; only its id crosses the sandbox.
                return platformRequest('activations/'+activation!.id+'/upload','POST',params,signal,60000);
            }
            case 'ui.openExternal': {
                const origins=Object.values(options.plugin.manifest.endpoints??{}).map(e=>(e as BackendEndpoint).origin);
                if(!externalUrlAllowed(params.url,origins))throw new Error('This link is not on one of the plugin\'s approved sites');
                const result=await options.openExternal!({url:params.url,site:new URL(params.url).hostname},signal);
                check();
                if(result.status!=='opened'&&result.status!=='cancelled')throw new Error('Invalid open result');
                return {status:result.status};
            }
            case 'context.get': return { tool: context.tool, fileName: context.fileName, readOnly: context.readOnly, ...(context.theme ? { theme: context.theme } : {}), canPlaceItems: available('editor.requestPlacement') && grants.includes('editor:place-items'),
                methods: Object.keys(METHODS).filter(name => available(name) && (!METHODS[name as Method].permission || grants.includes(METHODS[name as Method].permission!))), limits: LIMITS };
            case 'project.getInfo': {
                const info = options.documents!.projectInfo();
                // The tab's working copy when it isn't the project's default (plugins 0025): id and label only.
                const copy = info.copy && typeof info.copy.id === 'string' && typeof info.copy.label === 'string'
                    ? { copy: { id: info.copy.id.slice(0, 100), label: info.copy.label.slice(0, 200) } } : {};
                // In a library's own editor: the library, in place of a project (id is then the library's).
                const library = info.library && typeof info.library.id === 'string' ? { library: { id: info.library.id.slice(0, 100) } } : {};
                return { id: info.id, scope: info.scope, name: info.name, readOnly: context.readOnly, ...copy, ...library };
            }
            case 'documents.list': {
                const files = options.documents!.catalog();
                if (files.length > 5000)
                    throw new Error('Project catalog exceeds limits');
                if (params.cursor > files.length)
                    throw new Error('Invalid catalog cursor');
                return { files: files.slice(params.cursor, params.cursor + params.limit).map(file => ({ name: file.name, kind: file.kind, current: file.current })), nextCursor: params.cursor + params.limit < files.length ? params.cursor + params.limit : null };
            }
            case 'documents.getCurrent': return { document: documentHandle, name: context.fileName, revision: options.documents!.revision(), readOnly: context.readOnly };
            case 'documents.poll': {
                const revision = getDocument(params, false);
                if (params.since > revision)
                    throw new Error('Invalid document revision');
                return { revision, changed: revision !== params.since };
            }
            case 'documents.snapshot': {
                const revision = getDocument(params);
                const value = options.documents!.snapshot();
                return boundedJSON({ revision, root: value.root, items: value.items, layout: value.layout, libSymbols: value.libSymbols }, LIMITS.snapshotBytes);
            }
            case 'documents.exportStart': {
                const revision = getDocument(params);
                // One export per instance: starting another abandons the previous walk.
                exportSession = { id: crypto.randomUUID(), revision, cursor: options.documents!.openExport({ types: params.types, omit: params.omit, layout: params.layout, libSymbols: params.libSymbols }), chars: 0, lastEnd: 0, lastCost: 0 };
                return { export: exportSession.id, revision };
            }
            case 'board.geometryStart': {
                const revision = getDocument(params);
                // Shares the export session: one whole-document read per instance, same slicing, rest and size cap.
                exportSession = { id: crypto.randomUUID(), revision, cursor: options.documents!.openGeometry!({ tracks: params.include.includes('tracks'), zones: params.include.includes('zones') }), chars: 0, lastEnd: 0, lastCost: 0 };
                return { export: exportSession.id, revision };
            }
            case 'documents.exportRead': {
                const session = exportSession;
                if (!session || session.id !== params.export)
                    throw new Error('Invalid or finished export');
                // Rest at least as long as the last slice ran, so export never takes over half of the UI thread.
                const rest = session.lastCost - (performance.now() - session.lastEnd);
                if (rest > 0) { await sleep(rest); check(); }
                if (exportSession !== session)
                    throw new Error('Invalid or finished export');
                const started = performance.now();
                let part: { text: string; done: boolean };
                try { part = await session.cursor.read(LIMITS.exportSliceMs, LIMITS.exportSliceChars); }
                catch (error) { if (exportSession === session) exportSession = undefined; throw error; }
                check();
                if (exportSession !== session)
                    throw new Error('Invalid or finished export');
                session.lastEnd = performance.now(); session.lastCost = session.lastEnd - started;
                session.chars += part.text.length;
                if (session.chars > LIMITS.exportTotalChars) { exportSession = undefined; throw new Error('Export exceeds size limit'); }
                if (part.done) exportSession = undefined;
                return { revision: session.revision, text: part.text, done: part.done };
            }
            case 'items.list': {
                const revision = getDocument(params);
                const value = options.documents!.items(params.cursor, params.limit, params.types);
                return { revision, items: value.items.map(item => ({ id: item.id, type: item.type, parent: item.parent })), nextCursor: value.nextCursor };
            }
            case 'items.get': {
                const revision = getDocument(params);
                return { revision, items: options.documents!.getItems(params.ids, params.partial === true) };
            }
            case 'selection.get': {
                const selection = options.documents!.selection();
                if (selection.ids.length > 1000)
                    throw new Error('Selection exceeds limits');
                return { document: documentHandle, revision: options.documents!.revision(), selectionRevision: selection.revision, ids: selection.ids };
            }
            case 'editor.select': {
                getDocument(params, false);
                const result = await options.selectItems!(params.ids, signal);
                check();
                // The adapter is trusted code, but what a plugin receives is still limited to what it asked about.
                const asked = new Set<string>(params.ids);
                const only = (value: unknown) => Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && asked.has(entry)) : [];
                return { selected: only(result?.selected), held: only(result?.held), missing: only(result?.missing) };
            }
            case 'storage.get':
            case 'storage.set':
            case 'storage.delete':
            case 'storage.list':
                return storageCall(owner ? JSON.stringify(['hosted',platformConfiguration()!.apiBase,owner.userId,owner.pluginId,owner.storageEpoch,options.documents!.projectInfo().id]) : JSON.stringify([options.plugin.manifest.id, binding]), method, params, signal, check);
            case 'files.save':
            case 'files.saveHtml':
            case 'files.saveImage': {
                const kind = method === 'files.save' ? 'text' as const : method === 'files.saveHtml' ? 'html' as const : 'image' as const;
                const bytes = kind === 'image' ? pngBytes(params.base64) : new TextEncoder().encode(kind === 'html' ? SAVED_HTML_PREFIX + params.html : params.text);
                if (bytes.length > (kind === 'text' ? LIMITS.exportBytes : kind === 'html' ? LIMITS.htmlBytes : LIMITS.imageBytes))
                    throw new Error('Export exceeds size limit');
                const result = await options.saveFile!({ name: params.name, kind, bytes, method, ...(kind === 'text' ? { text: params.text } : {}) }, signal);
                check();
                if (result.status !== 'download-requested' && result.status !== 'cancelled')
                    throw new Error('Invalid download result');
                return { status: result.status };
            }
            case 'exports.run':
            case 'exports.runMany': {
                const kinds = method === 'exports.run' ? [params.kind as string] : params.kinds as string[];
                if (kinds.some(kind => EXPORT_KINDS[kind as keyof typeof EXPORT_KINDS].surface !== 'editor:' + context.tool))
                    throw new Error('This export is unavailable in this editor');
                if (options.browserExports) {
                    // KiCad's exporters on the board the editor has open, no server round trip.
                    browserStore.spend(kinds.length);
                    const handle = documentHandle, run = browserRuns.signal;
                    const files = await options.browserExports(kinds, AbortSignal.any([signal, run]), params.options);
                    check();
                    // The panel moved to another document while KiCad wrote: these are not its files.
                    if (run.aborted || handle !== documentHandle) throw new Error('The document changed during the export');
                    const runs = browserStore.add(files);
                    return method === 'exports.run' ? runs[0] : { exports: runs };
                }
                // Exports run KiCad on the server and may take a while. The route tells {kind} from {kinds}.
                return platformRequest('activations/' + activation!.id + '/exports', 'POST', params, signal, 120000);
            }
            case 'exports.readJson':
                if (inBrowser(method, params))
                    return browserStore.readJson(params.exportId, params.name);
                return platformRequest('activations/' + activation!.id + '/exports/' + params.exportId + '/json?name=' + encodeURIComponent(params.name), 'GET', undefined, signal);
            case 'exports.bundle':
                if (inBrowser(method, params))
                    return browserStore.bundle(params);
                return platformRequest('activations/' + activation!.id + '/bundles', 'POST', params, signal, 120000);
            case 'files.saveBundle': {
                const local = inBrowser(method, params) ? browserStore.bundleBytes(params.bundleId) : undefined;
                const bytes = local ? local.bytes : await platformBytes('activations/' + activation!.id + '/bundles/' + params.bundleId, EXPORT_LIMITS.bundleBytes, signal);
                check();
                // Only ever a ZIP: the server built it, the name says so, the bytes must agree.
                if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04)
                    throw new Error('Bundle is not a ZIP archive');
                const meta = local ?? await platformRequest('activations/' + activation!.id + '/bundles/' + params.bundleId + '/info', 'GET', undefined, signal);
                const result = await options.saveFile!({ name: String(meta.name), kind: 'archive', bytes, method }, signal);
                check();
                if (result.status !== 'download-requested' && result.status !== 'cancelled')
                    throw new Error('Invalid download result');
                return { status: result.status };
            }
            case 'files.choose': {
                requirePermission('files:choose');
                exact(params, ['extensions']);
                if (!Array.isArray(params.extensions) || params.extensions.length < 1 || params.extensions.length > 4 || params.extensions.some((ext: unknown) => !['.kicad_sym', '.kicad_mod', '.txt', '.json'].includes(ext as string)))
                    throw new Error('Unsupported file extensions');
                if (files.size >= 4)
                    throw new Error('Close another file first');
                const file = await options.chooseFile(params.extensions, signal);
                check();
                await authorize(method);
                check();
                if (!file)
                    return null;
                if (files.size >= 4)
                    throw new Error('Close another file first');
                if (file.size > 4 * 1024 * 1024 || !params.extensions.some((ext: string) => file.name.toLowerCase().endsWith(ext)))
                    throw new Error('Choose a matching file smaller than 4 MiB');
                const handle = crypto.randomUUID();
                files.set(handle, file);
                return { handle, name: file.name, size: file.size };
            }
            case 'files.readText':
            case 'files.close': {
                requirePermission('files:choose');
                exact(params, ['handle']);
                const file = files.get(params.handle);
                if (!file)
                    throw new Error('File handle is invalid or closed');
                if (method === 'files.close') {
                    files.delete(params.handle);
                    return null;
                }
                const text = await file.text();
                await authorize(method);
                check();
                if (!files.has(params.handle))
                    throw new Error('File handle is invalid or closed');
                return text;
            }
            case 'tour.start':
                return options.tours!.start(params.tour, params.resume === true);
            case 'tour.stop':
                options.tours!.stop();
                return null;
            case 'tour.status':
                return options.tours!.status();
            case 'ui.overlay.show':
                return { status: options.tours!.showPointer(params) };
            case 'ui.overlay.clear':
                options.tours!.clearPointer();
                return null;
            case 'board.updateFromSchematic': {
                const result = await options.updatePcb!({ dryRun: params.dryRun, deleteUnused: params.deleteUnused === true, ...(params.relinkByReference === true ? { relinkByReference: true } : {}) }, signal) as
                    { status?: string; added?: unknown[]; report?: Array<{ severity?: string; text?: string }> } | null;
                // An applied run is a plugin edit like board.edit (plugins 0023): history names the plugin.
                // KiCad names the new footprints by reference, so the record holds counts only; its report
                // says "Remove …" in a dry run and "Removed …" once applied.
                if (result?.status === 'applied' && activation) {
                    const actions = (result.report ?? []).filter(line => line.severity === 'action' && line.text?.trim()).map(line => line.text!);
                    const added = Math.min(result.added?.length ?? 0, 2000), removed = Math.min(actions.filter(text => /^Remov(e|ed)\b/.test(text)).length, 2000);
                    void platformRequest('activations/' + activation.id + '/operations', 'POST', {
                        method, label: 'Update PCB from Schematic', added, removed, changed: Math.min(Math.max(actions.length - added - removed, 0), 2000), items: [],
                    }).catch(() => { });
                }
                return result;
            }
            case 'editor.pickPoint':
                return options.pickPoint!(params.prompt, signal);
            case 'identity.token':
                // Signed on the server, for the hosted UI's origin only; the server checks it again.
                if (params.audience !== undefined && params.audience !== uiPageOrigin)
                    throw new Error('The audience must be this plugin\'s own site');
                return platformRequest('activations/' + activation!.id + '/identity-token', 'POST', {}, signal);
            case 'simulation.status':
                return options.simulation!.status();
            case 'simulation.controls':
                return options.simulation!.controls();
            case 'simulation.read':
                return options.simulation!.read({ ...(params.refs ? { refs: params.refs } : {}), ...(params.settleMs !== undefined ? { settleMs: params.settleMs } : {}) }, signal);
            case 'simulation.start':
                return options.simulation!.start(signal);
            case 'simulation.stop':
                return options.simulation!.stop();
            case 'simulation.setControl':
                return options.simulation!.setControl(params, signal);
            case 'editor.highlight':
                return options.highlight!({ ids: params.ids ?? [], nets: params.nets ?? [], durationMs: params.durationMs ?? 5000 });
            case 'editor.frame':
                return options.frame!({ ...(params.refs ? { refs: params.refs } : { x: params.x, y: params.y, halfW: params.halfW, halfH: params.halfH }), ...(params.file ? { file: params.file } : {}) });
            case 'editor.openFile': {
                // Only a file of this project, as its catalog names it.
                if (!options.documents!.catalog().some(f => f.name === params.path))
                    throw new Error('No such file in this project');
                return options.openFile!(params.path, signal);
            }
            case 'parts.save': {
                if (params.place && options.context().tool !== 'eeschema')
                    throw new Error('Placing a part needs the schematic editor');
                const result = await options.savePart!(params, signal);
                check();
                // Trusted adapter, but the plugin receives only these fields.
                const pick = (v: unknown) => typeof v === 'string' ? v : undefined;
                return result?.status === 'saved'
                    ? { status: 'saved', library: pick(result.library), symbolLibId: pick(result.symbolLibId), footprintLibId: pick(result.footprintLibId) }
                    : { status: 'cancelled' };
            }
            case 'schematic.symbols':
                return { symbols: options.sheet!.symbols() };
            case 'schematic.connectivity':
                return { nets: options.sheet!.connectivity() };
            case 'schematic.references':
                return { references: options.sheet!.references!() };
            case 'library.current':
                return options.part!.read(params.kind);
            case 'library.check':
                return options.part!.check!(params.kind);
            case 'library.show':
                // Selection and zoom in the library editor; the part is not changed.
                return options.part!.show!(params, signal);
            case 'library.save':
                return options.part!.save!(params.kind, signal);
            case 'library.apply':
                // One undo step in the library editor's unsaved part; nothing reaches the library.
                return options.part!.apply(params, signal);
            case 'editor.requestPlacement': {
                requirePermission('editor:place-items');
                exact(params, ['label', 'sexpr']);
                if (context.readOnly || !context.canPlaceItems)
                    throw new Error('Placement is unavailable in this editor');
                if (typeof params.label !== 'string' || !params.label.length || params.label.length > 100 || typeof params.sexpr !== 'string' || new TextEncoder().encode(params.sexpr).length > 512 * 1024)
                    throw new Error('Invalid placement proposal');
                // The editor adapter validates clipboard structure and owns confirmation.
                return options.requestPlacement(params, signal);
            }
            case 'board.edit':
            case 'schematic.edit': {
                // The editor confirms large edits, authorizes again right before the native commit and
                // resolves once it landed (or was cancelled).
                const result = await options.editItems!({ method, ...params }, signal);
                // History names the plugin (plugins 0023): what it changed, recorded for this account.
                // Best effort: the commit already landed and Undo still reverts it.
                if (result.status === 'applied' && activation)
                    void platformRequest('activations/' + activation.id + '/operations', 'POST', {
                        method, label: params.label, added: result.added.length, changed: result.changed.length, removed: result.removed.length,
                        items: [...result.added, ...result.changed, ...result.removed].slice(0, 500),
                    }).catch(() => { });
                return result;
            }
            // Runs inside the plugin's Worker, under that Worker's CSP; never on this thread.
            case 'net.fetch': throw new Error('API unavailable in this context');
            default: throw new Error('Unknown PCBJam API method');
        }
    }
    // Revoke other tabs after uninstall/update; local registry failure fails closed.
    let checking = false, lastCheck = performance.now();
    // Loaded by hash and not yet activated, the installed list is the check: it must still name this
    // account and this release, published, installed and enabled, at the same generation.
    const installed = async () => {
        const list: { plugins: PluginDescriptor[]; userId?: string; runtimeVersion?: string } = await listPlugins();
        // A deploy under this tab: the page URL names the old runtime, so say what the activation would.
        if (list.runtimeVersion !== platformConfiguration()!.runtimeVersion) { fail('Plugin runtime changed. Reload PCBJam.'); return { plugins: [options.plugin] }; }
        const p = list.plugins.find(p => p.pluginId === options.plugin.pluginId);
        const current = list.userId === owner!.userId && !!p && p.digest === options.plugin.digest && p.published === true
            && p.installed !== false && p.enabled !== false && p.generation === options.plugin.generation;
        return { plugins: current ? [options.plugin] : [] };
    };
    const revocationCheck = () => {
        if (checking || closed)
            return;
        checking = true;
        lastCheck = performance.now();
        void (activation ? authorize('context.get',true).then(()=>({plugins:[options.plugin]})) : served ? installed() : listPlugins()).then(({ plugins }) => {
            if (!closed && !plugins.some(p => p.digest === options.plugin.digest))
                fail('Plugin was removed or updated');
        }).catch(error => { if (!closed && error?.code !== 'RATE_LIMITED') // throttled: host calls are blocked on the same check
            fail('Plugin registry unavailable'); }).finally(() => { checking = false; });
    };
    const methodLimit = (method: string) => method === 'http.request' || method === 'http.upload' ? BACKEND_LIMITS.resultBytes : method === 'files.readText' ? 5 * 1024 * 1024 : method === 'exports.readJson' ? EXPORT_LIMITS.jsonBytes + 1024 : LIMITS.snapshotBytes;
    options.signal.addEventListener('abort', dispose, { once: true });
    try {
        options.signal.throwIfAborted();
        if(platformConfiguration()) {
            if(!options.documents||!options.plugin.pluginId)throw new Error('Open a saved project to use this plugin');
            if(served)grants=options.plugin.grants!;
            else await activate(true);
            options.onAuthorizationReady?.(authorize);
            // Loaded by hash, nothing asked the server yet: check the installed list now, alongside the start.
            if(served)revocationCheck();
        }
        // Loaded by hash, the logic downloads alongside the UI page and the runtime below. Otherwise current
        // servers start the plugin in one round trip: the activation carries its logic and a UI ticket.
        const pkg = served ? {digest:options.plugin.digest,manifest:options.plugin.manifest,main:null as string | null}
            : activation?.startup ? {digest:activation.digest,manifest:activation.manifest,main:activation.startup.main}
            : activation ? await platformRequest('activations/'+activation.id+'/logic','GET',undefined,signal) : await api('releases/' + options.plugin.digest);
        signal.throwIfAborted();
        if (pkg.digest !== options.plugin.digest || JSON.stringify(pkg.manifest) !== JSON.stringify(options.plugin.manifest))
            throw new Error('Plugin release changed');
        if(activation)await verifyText(pkg.main,options.plugin.fileMetadata?.['main.js']);
        const main: Promise<string> = served ? publishedMain(pkg.digest,options.plugin.fileMetadata?.['main.js'],signal) : Promise.resolve(pkg.main);
        void main.catch(() => { });
        // The UI page loads in parallel with the runtime below.
        frame = document.createElement('iframe');
        frame.title = pkg.manifest.name + ' plugin';
        frame.sandbox.add('allow-scripts');
        // A hosted UI (plugins 0025 §5.1) is its own origin's page: it keeps that origin (its
        // storage, its connections to its own backend), and may submit forms and open links.
        if (hostedPage) frame.sandbox.add('allow-same-origin', 'allow-forms', 'allow-popups');
        frame.referrerPolicy = 'no-referrer';
        frame.style.cssText = 'border:0;width:100%;height:100%;display:block;color-scheme:dark';
        frame.addEventListener('load', () => {
            if (++loads <= 1) return;
            // The page's one-use handshake is spent and it may have gone anywhere: never reconnect it.
            // A dev page restarts instead, from the approved URL with a fresh nonce.
            if (hostedPage && options.onPageReloaded && ['localhost', '127.0.0.1'].includes(new URL(hostedUiUrl(hostedPage)).hostname)) { dispose(); options.onPageReloaded(); return; }
            fail('Plugin navigation stopped this instance');
        });
        window.addEventListener('message', handshake);
        uiReadyTimer = setTimeout(() => fail('Plugin UI did not connect'), 10000);
        uiChannel.port1.onmessage = event => {
            if (closed)
                return;
            const message = event.data;
            if (!connected && message?.type === 'connected' && message.version === 1) {
                connected = true;
                clearTimeout(uiReadyTimer);
                return;
            }
            try {
                exact(message, ['id', 'command', 'params']);
                // Each refusal named: a stopped plugin's last line is all its author gets.
                if (activeId)
                    throw new Error('Invalid plugin UI request: another UI command is still running');
                if (JSON.stringify(message).length > LIMITS.uiCommandBytes)
                    throw new Error('Invalid plugin UI request: over ' + LIMITS.uiCommandBytes + ' characters');
                if (!connected || !Number.isSafeInteger(message.id) || message.id <= lastUi || typeof message.command !== 'string' || !/^[a-z][a-zA-Z0-9.:-]{0,63}$/.test(message.command))
                    throw new Error('Invalid plugin UI request');
                const now = performance.now();
                uiTimes = uiTimes.filter(t => now - t < LIMITS.uiCommandWindowMs);
                uiTimes.push(now);
                if (uiTimes.length > rates.uiCommandsPer10s)
                    throw new Error('Plugin UI rate limit exceeded');
                lastUi = activeId = message.id;
                startCommandTimer();
                // The UI loads while the Worker boots; a command waits for the runtime.
                void ready.then(() => { if (!closed) channel.port1.postMessage({ type: 'command', ...message }); }, () => { });
            }
            catch (error) {
                fail((error as Error).message);
            }
        };
        if(hostedPage) {
            // The approved page named in the consented manifest; never a ticket or the UI origin.
            const url=new URL(hostedUiUrl(hostedPage));
            if(url.origin===location.origin||url.origin===options.uiOrigin)throw new Error('Invalid plugin UI origin');
            if(activation?.startup?.uiUrl!==undefined&&activation.startup.uiUrl!==url.href)throw new Error('Plugin UI page changed');
            // Its page can't be told our origin by our UI server: it reads it here, and checks it
            // against the editors it trusts (hosted-ui-sdk.ts).
            // The theme too, so the page paints in it from its first frame (a later switch is the
            // `theme.changed` event).
            const theme=options.context().theme;
            frame.src=url.href+'#'+nonce+'&parent='+encodeURIComponent(location.origin)+(theme?'&theme='+theme:'');
        } else if(served) {
            // The published page for this runtime and digest, checked like a ticket's.
            const origin=options.hashServing!.uiOrigin, url=new URL(origin+'/release/'+platformConfiguration()!.runtimeVersion+'/'+pkg.digest);
            if(url.origin!==origin||url.origin===location.origin||!/^\/release\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(url.pathname))throw new Error('Invalid plugin UI origin');
            frame.src=url.href+'#'+nonce;
        } else if(activation) {
            const url=new URL(activation.startup?.uiUrl ?? (await platformRequest('activations/'+activation.id+'/ui-ticket','POST',undefined,signal)).url);
            if(url.origin!==activation.uiOrigin||url.origin===location.origin||!/^\/render\/[A-Za-z0-9_-]{43}$/.test(url.pathname)||url.search||url.hash)throw new Error('Invalid plugin UI ticket');
            frame.src=url.href+'#'+nonce;
        } else frame.src = (options.uiOrigin ?? 'http://127.0.0.1:4318') + '/plugin/' + pkg.digest + '#' + nonce;
        signal.throwIfAborted();
        container.append(frame);
        const verified=await runtimeAssets(new URL('.',import.meta.url).href,signal);
        const [wasm, prelude, mainText] = await Promise.all([
            verified ? verified.load('quickjs.wasm').then(b=>b.buffer) : fetch(runtimeAsset('quickjs.wasm'), { signal }).then(r => { if (!r.ok)
                throw new Error('Missing runtime'); return r.arrayBuffer(); }),
            verified ? verified.load('package-prelude.js').then(b=>new TextDecoder().decode(b)) : fetch(runtimeAsset('package-prelude.js'), { signal }).then(r => { if (!r.ok)
                throw new Error('Missing SDK'); return r.text(); }),
            main,
        ]);
        // Direct sites (plugins 0022 M3): the granted ones get a Worker whose CSP allows exactly
        // them; every other plugin keeps the Worker that can reach nothing.
        sites = options.network ? (options.plugin.manifest.network ?? []).filter(site => grants.includes(sitePermission(site))) : [];
        const workerFile = sites.length ? 'net/' + sitesSegment(sites) + '/package-worker.js' : 'package-worker.js';
        if(verified)await verified.load(workerFile);
        signal.throwIfAborted();
        worker = new Worker(runtimeAsset(workerFile), { name: 'pcbjam-plugin-' + pkg.manifest.id });
        const bootTimer = setTimeout(() => readyReject(new Error('Plugin runtime timed out')), 10000);
        channel.port1.onmessage = event => {
            if (closed)
                return;
            const message = event.data;
            if (message?.type === 'ready') {
                readyResolve();
                return;
            }
            if (message?.type === 'fatal') {
                fail(String(message.error).slice(0, 400));
                return;
            }
            if (message?.type === 'result') {
                if (!activeId || message.id !== activeId) {
                    fail('Invalid plugin result');
                    return;
                }
                activeId = 0;
                clearTimeout(commandTimer);
                uiChannel.port1.postMessage(message);
                return;
            }
            if (message?.type !== 'host-call' || !activeId || !Number.isSafeInteger(message.id) || message.id <= lastHost) {
                fail('Invalid plugin API request');
                return;
            }
            lastHost = message.id;
            if (++pendingHost > LIMITS.pendingHostCalls) {
                fail('Plugin API rate limit exceeded');
                return;
            }
            // Export slices are bounded by their own time budget and rest period, not by the call window.
            const asks = ASKS_PERSON.has(message.method);
            if (asks && askingPerson++ === 0) clearTimeout(commandTimer);
            const answered = () => { if (asks && --askingPerson === 0 && activeId && !closed) startCommandTimer(); };
            void (message.method === 'documents.exportRead' ? Promise.resolve() : pace()).then(() => callHost(message.method, message.params)).finally(answered).then(async result => {
                if(activation)await authorize(message.method);
                if (!closed) {
                    check();
                    const safe = boundedJSON(result, methodLimit(message.method));
                    channel.port1.postMessage({ type: 'host-result', id: message.id, ok: true, result: safe });
                }
            }).catch(error => {
                if (!closed)
                    channel.port1.postMessage({ type: 'host-result', id: message.id, ok: false, error: String(error.message).slice(0, 400), ...(typeof error.code==='string'&&/^[A-Z_]{1,40}$/.test(error.code)?{code:error.code}:{}) });
            }).finally(() => { pendingHost--; });
        };
        worker.onerror = () => fail('Plugin Worker failed');
        worker.postMessage({ type: 'init', wasm, prelude, main: mainText }, [channel.port2, wasm]);
        try {
            await ready;
        }
        finally {
            clearTimeout(bootTimer);
        }
        signal.throwIfAborted();
        poll = setInterval(revocationCheck, options.localChecks ? REVOCATION_CHECK_MS : 2000);
        if (options.localChecks) {
            // A tab that was hidden may have missed a revocation: check as soon as it is shown again.
            const shown = () => { if (document.visibilityState === 'visible' && performance.now() - lastCheck > 2000) revocationCheck(); };
            document.addEventListener('visibilitychange', shown);
            signal.addEventListener('abort', () => document.removeEventListener('visibilitychange', shown), { once: true });
        }
        /** Push an event to the UI (plugins 0025 §5.3): context, selection, document or theme changes. */
        const emit = (name: string, data: unknown) => {
            if (!closed && connected) uiChannel.port1.postMessage({ type: 'event', name, data });
        };
        /**
         * A persistent panel (plugins 0025 §5.3) follows the editor to another file, tool or
         * read-only state instead of restarting: the new document's reader, a new handle, and a
         * new activation for that document, then `context.changed` to the UI.
         */
        const updateContext = async (next: { documents?: DocumentAdapter }) => {
            check();
            if (next.documents) options.documents = next.documents;
            exportSession = undefined;
            documentHandle = crypto.randomUUID();
            browserRuns.abort();
            browserRuns = new AbortController();
            browserStore.clear();
            if (activation) {
                const previous = activation;
                activation = undefined;
                void platformRequest('activations/' + previous.id, 'DELETE').catch(() => {});
                await activate(false);
            }
            const c = options.context();
            emit('context.changed', { fileName: c.fileName, tool: c.tool, readOnly: c.readOnly });
        };
        return { dispose, updateContext, emit };
    }
    catch (error) {
        dispose();
        throw error;
    }
}
