import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { hostedUi, hostedUiPermissions, isHostedUi, validateContributes } from './hosted-ui-contract.mjs';
import { validateLimits } from './manifest-limits.mjs';
import { PROJECT_API_PERMISSION, validateProjectApi } from './project-api-contract.mjs';

export const LIMITS = { archive: 8 * 1024 * 1024, total: 12 * 1024 * 1024, file: 4 * 1024 * 1024, files: 32 };
export { default as PERMISSIONS } from './api-permissions.json' with { type: 'json' };
import PERMISSIONS from './api-permissions.json' with { type: 'json' };
import {validateEndpoints,backendPermissions} from './backend-contract.mjs';
import { validateNetwork, directPermissions } from './network-contract.mjs';
import { oauthClientId, providerOrigin, providerPermissions } from './remote-provider-contract.mjs';
const fail = message => { throw new Error(message); };
export const PACKAGE_KINDS = ['plugin', 'remote-provider'];
export const PROVIDER_PERMISSIONS = ['provider:embed', 'provider:download', 'editor:place-items'];
const metadataPath = name => name.split('/').some(part => part === '__MACOSX') || name.split('/').at(-1) === '.DS_Store' || name.split('/').at(-1).startsWith('._');
// A tutorial's project (overlay-system 0005): KiCad text files under template/ that PCBJam copies
// into the new project when a user starts the package as a tutorial. Never served to the plugin.
export const TEMPLATE_LIMITS = { files: 24, bytes: 4 * 1024 * 1024 };
const TEMPLATE_FILE = /^template\/(?:[A-Za-z0-9_.-]+\/)*(?:[A-Za-z0-9_.-]+\.(?:kicad_pro|kicad_sch|kicad_pcb|kicad_sym|kicad_mod|kicad_dru|kicad_wks)|sym-lib-table|fp-lib-table)$/;
export const isTemplatePath = name => TEMPLATE_FILE.test(name);
/** The file a started tutorial opens: the schematic named like the project, else the first schematic or board at the top. */
export function templateEntry(paths) {
  const top = paths.filter(p => /^[^/]+\.kicad_(?:pro|sch|pcb)$/.test(p)).sort();
  const project = top.find(p => p.endsWith('.kicad_pro'))?.slice(0, -'.kicad_pro'.length);
  return top.find(p => project !== undefined && p === `${project}.kicad_sch`) ?? top.find(p => p.endsWith('.kicad_sch')) ?? top.find(p => p.endsWith('.kicad_pcb')) ?? null;
}
function validPath(name) {
  if (typeof name !== 'string' || name.length > 180 || !/^[A-Za-z0-9_./-]+$/.test(name) || name.startsWith('/') || name.split('/').some(p => !p || p === '.' || p === '..')) fail('Unsafe package path');
  return name;
}
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const b of bytes) { crc ^= b; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Bounded, single-disk ZIP reader. Never extracts paths onto the filesystem. */
export function readZip(bytes) {
  if (bytes.length > LIMITS.archive || bytes.length < 22) fail('ZIP must be smaller than 8 MiB');
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50 && i + 22 + bytes.readUInt16LE(i + 20) === bytes.length) { end = i; break; }
  }
  if (end < 0 || bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6)) fail('Invalid or multi-disk ZIP');
  const count = bytes.readUInt16LE(end + 10), size = bytes.readUInt32LE(end + 12), start = bytes.readUInt32LE(end + 16);
  if (!count || count > LIMITS.files || bytes.readUInt16LE(end + 8) !== count || start + size !== end) fail('Invalid ZIP directory or too many files');
  const files = [], names = new Set(), ranges = [];
  let cursor = start, total = 0;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) fail('Invalid ZIP entry');
    const flags = bytes.readUInt16LE(cursor + 8), method = bytes.readUInt16LE(cursor + 10), crc = bytes.readUInt32LE(cursor + 16);
    const compressed = bytes.readUInt32LE(cursor + 20), expanded = bytes.readUInt32LE(cursor + 24);
    const n = bytes.readUInt16LE(cursor + 28), extra = bytes.readUInt16LE(cursor + 30), comment = bytes.readUInt16LE(cursor + 32);
    const mode = bytes.readUInt32LE(cursor + 38) >>> 16, local = bytes.readUInt32LE(cursor + 42);
    if (cursor + 46 + n + extra + comment > end || flags & ~0x808 || ![0, 8].includes(method) || bytes.readUInt16LE(cursor + 34)) fail('Unsupported ZIP entry');
    if ((mode & 0xf000) && ![0x8000, 0x4000].includes(mode & 0xf000)) fail('ZIP links and special files are forbidden');
    const rawName = bytes.subarray(cursor + 46, cursor + 46 + n);
    const name = new TextDecoder('utf-8', { fatal: true }).decode(rawName);
    cursor += 46 + n + extra + comment;
    const directory = name.endsWith('/');
    validPath(directory ? name.slice(0, -1) : name);
    if (names.has(name.toLowerCase())) fail('Duplicate ZIP path');
    names.add(name.toLowerCase());
    total += expanded;
    if (expanded > LIMITS.file || total > LIMITS.total || compressed > LIMITS.archive) fail('Expanded ZIP exceeds package limits');
    if (local + 30 > start || bytes.readUInt32LE(local) !== 0x04034b50) fail('Invalid ZIP local header');
    const ln = bytes.readUInt16LE(local + 26), le = bytes.readUInt16LE(local + 28), bodyStart = local + 30 + ln + le;
    if (bodyStart + compressed > start || bytes.readUInt16LE(local + 6) !== flags || bytes.readUInt16LE(local + 8) !== method || !bytes.subarray(local + 30, local + 30 + ln).equals(rawName)) fail('ZIP header mismatch');
    if (!(flags & 8) && (bytes.readUInt32LE(local + 14) !== crc || bytes.readUInt32LE(local + 18) !== compressed || bytes.readUInt32LE(local + 22) !== expanded)) fail('ZIP size mismatch');
    if (ranges.some(([a, b]) => local < b && bodyStart + compressed > a)) fail('Overlapping ZIP entries');
    ranges.push([local, bodyStart + compressed]);
    const packed = bytes.subarray(bodyStart, bodyStart + compressed);
    // Bound by the package file limit rather than the declared size: workerd's zlib
    // rejects some streams whose declared size sits near its chunk boundary
    // ("Memory limit exceeded"); the exact-size check below still applies.
    const body = method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: LIMITS.file + 1 });
    if (body.length !== expanded || crc32(body) !== crc) fail('ZIP content mismatch');
    if (directory) { if (body.length) fail('Directory contains data'); continue; }
    if (metadataPath(name)) continue; // Finder metadata is bounded/validated, never executable content.
    files.push({ path: name, text: new TextDecoder('utf-8', { fatal: true }).decode(body) });
  }
  if (cursor !== end) fail('ZIP directory mismatch');
  return files;
}

function exact(object, keys) {
  if (!object || typeof object !== 'object' || Array.isArray(object) || Object.keys(object).some(k => !keys.includes(k))) fail('Unknown manifest field');
}
export function validatePackage(input, { legacyDigest = false, allowLocalHostedUi = false } = {}) {
  if (!Array.isArray(input) || !input.length || input.length > LIMITS.files) fail('Package must contain 1–32 files');
  let files = input.map(file => {
    exact(file, ['path', 'text']); validPath(file.path);
    if (typeof file.text !== 'string' || Buffer.byteLength(file.text) > LIMITS.file || (!metadataPath(file.path) && file.text.includes('\0'))) fail('Invalid or oversized text file');
    return { path: file.path, text: file.text };
  });
  if (files.reduce((n, f) => n + Buffer.byteLength(f.text), 0) > LIMITS.total) fail('Package exceeds 12 MiB');
  files = files.filter(file => !metadataPath(file.path));
  if (!files.length) fail('Package has no plugin files');
  // A folder picker/ZIP may wrap the package in one top-level directory.
  if (!files.some(f => f.path === 'manifest.json')) {
    const prefix = files[0].path.split('/')[0] + '/';
    if (!files.every(f => f.path.startsWith(prefix))) fail('Put manifest.json at the package root');
    files = files.map(f => ({ ...f, path: f.path.slice(prefix.length) }));
  }
  const names = new Set();
  for (const file of files) {
    validPath(file.path);
    if (names.has(file.path.toLowerCase())) fail('Duplicate package path');
    names.add(file.path.toLowerCase());
    if (!['manifest.json', 'main.js', 'ui.html', 'README.md', 'LICENSE.txt', 'sdk.d.ts'].includes(file.path) && !isTemplatePath(file.path)) fail(`Unsupported package file: ${file.path}. Install bundled main.js and a self-contained ui.html (a tutorial's project goes under template/, KiCad files only). For the TypeScript/React starter, run npm run build locally and install dist/plugin or its generated ZIP.`);
  }
  const template = files.filter(f => isTemplatePath(f.path));
  if (template.length > TEMPLATE_LIMITS.files || template.reduce((n, f) => n + Buffer.byteLength(f.text), 0) > TEMPLATE_LIMITS.bytes) fail('template/ holds at most 24 KiCad files, 4 MiB in all');
  if (template.length && !templateEntry(template.map(f => f.path.slice('template/'.length)))) fail('template/ needs a schematic or board at its top level');
  const get = name => files.find(f => f.path === name)?.text;
  if (Buffer.byteLength(get('manifest.json') ?? '') > 16384) fail('Manifest exceeds 16 KiB');
  const manifest = JSON.parse(get('manifest.json') ?? fail('Missing manifest.json'));
  if (manifest && typeof manifest === 'object' && manifest.kind === 'remote-provider') return validateProviderPackage(files, manifest, legacyDigest);
  exact(manifest, ['apiVersion', 'kind', 'id', 'name', 'version', 'description', 'main', 'ui', 'uiSize', 'surfaces', 'permissions', 'endpoints', 'network', 'contributes', 'limits', 'api']);
  if (manifest.kind !== undefined && manifest.kind !== 'plugin') fail('Unsupported package kind');
  if (Object.hasOwn(manifest, 'uiSize')) {
    exact(manifest.uiSize, ['width', 'height']);
    const { width, height } = manifest.uiSize;
    if (!Number.isInteger(width) || width < 280 || width > 4096 || !Number.isInteger(height) || height < 240 || height > 4096)
      fail('uiSize requires integer width (280–4096) and height (240–4096) in CSS pixels');
  }
  const endpoints = validateEndpoints(manifest.endpoints);
  const requestedBackendPermissions=backendPermissions(endpoints);
  // Sites the Worker may call directly (plugins 0022 M3), each with its own consent.
  const network = validateNetwork(manifest.network);
  const requestedDirectPermissions = directPermissions(network);
  identity(manifest);
  // A hosted UI (plugins 0025 §5.1): the plugin's own origin serves the page; no ui.html.
  const hosted = isHostedUi(manifest.ui) ? hostedUi(manifest.ui, { allowLocalhost: allowLocalHostedUi }) : undefined;
  const hostedPermissions = hosted ? hostedUiPermissions(hosted.origin) : {};
  // Pages in the web app (plugins 0025 §5.2) come from the hosted UI's origin.
  const contributes = validateContributes(manifest.contributes);
  // Its own rate limits (plugins 0025 §5.3), within the platform's ceilings: part of the reviewed policy.
  const limits = validateLimits(manifest.limits);
  if (contributes && !hosted) fail('contributes needs a hosted ui: its pages come from that site');
  // Its own server on the PCBJam API as the person (plugins 0025 §5.6): reviewed with the release.
  const api = validateProjectApi(manifest.api);
  if (api && !hosted) fail('api needs a hosted ui: the key goes to the plugin\'s own site');
  if (!!api !== (Array.isArray(manifest.permissions) && manifest.permissions.includes(PROJECT_API_PERMISSION))) fail('api and the api:project permission go together');
  if (hosted) {
    if (manifest.main !== 'main.js' || !get('main.js')) fail('main.js is required');
    if (get('ui.html') !== undefined) fail('A hosted UI has no ui.html: its page comes from ui.origin');
    if (Buffer.byteLength(get('main.js')) > 1024 * 1024) fail('Logic entry exceeds its limit');
  } else {
    if (manifest.main !== 'main.js' || manifest.ui !== 'ui.html' || !get('main.js') || !get('ui.html')) fail('main.js and ui.html are required');
    if (Buffer.byteLength(get('main.js')) > 1024 * 1024 || Buffer.byteLength(get('ui.html')) > 512 * 1024) fail('Logic/UI entry exceeds its limit');
  }
  for (const [key, allowed] of [['surfaces', ['editor:eeschema', 'editor:pcbnew', 'editor:symbol_editor', 'editor:footprint_editor']], ['permissions', [...Object.keys(PERMISSIONS), ...Object.keys(requestedBackendPermissions), ...Object.keys(requestedDirectPermissions), ...Object.keys(hostedPermissions)]]]) {
    const values = manifest[key];
    if (!Array.isArray(values) || !values.length || values.length > allowed.length || new Set(values).size !== values.length || values.some(v => !allowed.includes(v))) fail(`Unsupported ${key}`);
  }
  if(Object.keys(requestedBackendPermissions).some(p=>!manifest.permissions.includes(p))) fail('Backend declarations require their network and identity permissions');
  if (Object.keys(requestedDirectPermissions).some(p => !manifest.permissions.includes(p))) fail('Each network site requires its direct:<hostname> permission');
  if (!manifest.permissions.includes('ui:custom') || !manifest.permissions.includes('ui:project-data')) fail('Custom UI and data disclosure permissions are required');
  if (hosted && Object.keys(hostedPermissions).some(p => !manifest.permissions.includes(p))) fail('A hosted UI requires its hosted:<hostname> permission');
  // Identity claims (plugins 0025 §5.5) go only to the plugin's own proven site, so they need a
  // hosted UI; the admin role only to a plugin with admin pages.
  if (!hosted && manifest.permissions.some(p => p.startsWith('identity:'))) fail('Identity permissions need a hosted ui');
  if (manifest.permissions.includes('identity:role') && !['adminNav', 'adminUser', 'adminProject'].some(k => contributes?.[k]?.length)) fail('identity:role needs an admin page in contributes');
  if (!hosted && /<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=/i.test(get('ui.html'))) fail('Bundle scripts and styles inline in ui.html; remote/module imports are not supported');
  const policyDigest = createHash('sha256').update(JSON.stringify({ apiVersion: 1, permissions: [...manifest.permissions].sort(), ...(endpoints?{backendPolicyVersion:1,endpoints}: {}), ...(network ? { networkPolicyVersion: 1, network } : {}), ...(hosted ? { hostedUiPolicyVersion: 1, hostedUi: hosted } : {}), ...(limits ? { limitsPolicyVersion: 1, limits } : {}), ...(api ? { projectApiPolicyVersion: 1, api } : {}) })).digest('hex');
  return { ...release(files, legacyDigest), manifest: hosted ? { ...manifest, ui: hosted, ...(contributes ? { contributes } : {}), ...(api ? { api } : {}) } : manifest, policyDigest, validationVersion: hosted ? 6 : network ? 5 : endpoints ? 3 : 2 };
}

function identity(manifest) {
  if (manifest.apiVersion !== 1 || typeof manifest.id !== 'string' || !/^[a-z][a-z0-9-]{2,63}$/.test(manifest.id) || typeof manifest.version !== 'string' || manifest.version.length > 32 || !/^\d+\.\d+\.\d+$/.test(manifest.version)) fail('Unsupported API version, plugin ID or version');
  if (typeof manifest.name !== 'string' || manifest.name.length < 1 || manifest.name.length > 80 || typeof manifest.description !== 'string' || manifest.description.length > 300) fail('Invalid plugin name or description');
}
function release(files, legacyDigest) {
  files.sort((a, b) => legacyDigest ? a.path.localeCompare(b.path) : (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const digest = createHash('sha256').update(JSON.stringify(files)).digest('hex');
  const fileMetadata = Object.fromEntries(files.map(f => [f.path, {
    sha256: createHash('sha256').update(f.text).digest('hex'), bytes: Buffer.byteLength(f.text),
  }]));
  return { digest, files, fileMetadata };
}

// A remote-provider package is manifest-only: its interface is the provider's
// own web page (KiCad 10 remote-symbol panel) rendered by the editor in a
// cross-origin iframe, so there is no bundled code to hash or sandbox. Consent
// is the provider origin, which is therefore part of the policy digest.
function validateProviderPackage(files, manifest, legacyDigest) {
  for (const file of files) if (!['manifest.json', 'README.md', 'LICENSE.txt'].includes(file.path)) fail(`Remote-provider packages hold no code: unexpected ${file.path}`);
  exact(manifest, ['apiVersion', 'kind', 'id', 'name', 'version', 'description', 'surfaces', 'permissions', 'provider']);
  identity(manifest);
  exact(manifest.provider ?? fail('Unknown manifest field'), ['origin', 'oauthClientId']);
  let origin;
  try { origin = providerOrigin(manifest.provider.origin); } catch { fail('provider.origin must be an https origin with a public hostname and no path or port'); }
  // A client the provider registered for PCBJam alone (sign-in only). It is part of what an operator
  // approves, not of what a user consents to, so it stays out of the policy digest below.
  if (manifest.provider.oauthClientId !== undefined) try { oauthClientId(manifest.provider.oauthClientId); } catch { fail('provider.oauthClientId must be 1 to 200 printable characters'); }
  if (!Array.isArray(manifest.surfaces) || manifest.surfaces.length !== 1 || manifest.surfaces[0] !== 'editor:eeschema') fail('Remote providers place symbols: surfaces must be exactly ["editor:eeschema"]');
  const permissions = manifest.permissions;
  if (!Array.isArray(permissions) || new Set(permissions).size !== permissions.length || permissions.length !== PROVIDER_PERMISSIONS.length || permissions.some(p => !PROVIDER_PERMISSIONS.includes(p)))
    fail('Remote providers must declare exactly ' + PROVIDER_PERMISSIONS.join(', '));
  providerPermissions(origin); // consent strings are derivable, so a caller can render them without re-validating
  const policyDigest = createHash('sha256').update(JSON.stringify({ apiVersion: 1, kind: 'remote-provider', permissions: [...permissions].sort(), provider: { origin } })).digest('hex');
  return { ...release(files, legacyDigest), manifest, policyDigest, validationVersion: 4 };
}
