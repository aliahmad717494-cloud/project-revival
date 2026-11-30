// @ts-nocheck
/**
 * Admin Feature Manager section (migration v26, 19 Nov 2026;
 * backlog §AC-B — Ali: the Admin Panel must manage big/small
 * features: toggle on/off, per-client enable, limits, custom
 * commands/responses).
 *
 *   GET  /api/v1/admin/feature-manager/features
 *   PUT  /api/v1/admin/feature-manager/features/:key   { enabled }
 *   GET  /api/v1/admin/feature-manager/overrides
 *   PUT  /api/v1/admin/feature-manager/overrides       { featureKey, userEmail, enabled|null }
 *   GET  /api/v1/admin/feature-manager/limits
 *   PUT  /api/v1/admin/feature-manager/limits          { featureKey, userEmail|'*', dailyLimit|null }
 *   GET  /api/v1/admin/feature-manager/custom-commands
 *   POST /api/v1/admin/feature-manager/custom-commands { triggers, reply }
 *   PUT  /api/v1/admin/feature-manager/custom-commands/:id { triggers?, reply?, enabled? }
 *   DELETE /api/v1/admin/feature-manager/custom-commands/:id
 *   POST /api/v1/admin/feature-manager/features         { key, name, description?, triggers, reply, enabled? }
 *   GET  /api/v1/admin/feature-manager/custom-features
 *   PUT  /api/v1/admin/feature-manager/features/:key/meta { name?, description? }
 *   DELETE /api/v1/admin/feature-manager/features/:key
 *   GET  /api/v1/admin/feature-manager/panel-sections
 *   POST /api/v1/admin/feature-manager/panel-sections  { title, body, placement?, featureKey?, order?, enabled? }
 *   PUT  /api/v1/admin/feature-manager/panel-sections/:id
 *   DELETE /api/v1/admin/feature-manager/panel-sections/:id
 *   POST /api/v1/admin/feature-manager/feature-packages { filename, encoding: 'json'|'zip-base64', data }
 *   GET  /api/v1/admin/feature-manager/feature-packages
 *   GET  /api/v1/admin/feature-manager/feature-packages/:key
 *   DELETE /api/v1/admin/feature-manager/feature-packages/:key
 *
 * HONEST BOUNDARY (shown in the panel, binding): this panel manages
 * toggles / config / custom commands for features THAT EXIST. A
 * brand-new native capability still needs a code build — the panel
 * can never invent one. NOT-BUILT features are listed disabled and
 * the server refuses to enable them. A feature switched OFF answers
 * honestly ("ye feature abhi band hai") — it never runs anyway and
 * never invents a result.
 *
 * STAGE C1 (25 Nov 2026): the global on/off toggle TABLE for all
 * features was removed from this section — global toggles live in
 * the Feature Management Center (Control Center), where every toggle
 * writes a config version + audit row. This section keeps per-client
 * overrides, limits, custom commands/features, panel sections and
 * packages; its custom-feature and package toggle buttons stay,
 * because those objects belong to this section's remit.
 *
 * EASY ADD-NEW-FEATURES (§AE Stream 3, 20 Nov 2026 — Ali): the ONE
 * exception is an admin-defined CUSTOM feature: the admin adds a
 * key + name + trigger phrases + a canned reply, and the feature
 * works at once — saying a trigger gets the reply. That is real,
 * but it is ONLY a canned reply: it cannot run a new native
 * capability, call a provider, or change state. Custom panel
 * sections are content blocks (title + text), not capabilities.
 * The Admin Panel is SHARED: the JSS web app and the app use the
 * same backend and the same panel, so a feature, command or section
 * added here serves both.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';
import { adminFetchWithCsrfRetry } from '../modules/admin/admin-csrf';

export interface FeatureManagerAdminSectionProps extends SectionProps {}

interface FeatureRow {
  key: string;
  name: string;
  description: string;
  kind: string;
  enabledGlobal: boolean;
  updatedBy: string | null;
  updatedAt: number;
}

interface OverrideRow {
  featureKey: string;
  userEmail: string;
  enabled: boolean;
  updatedBy: string | null;
  updatedAt: number;
}

interface LimitRow {
  featureKey: string;
  userEmail: string;
  dailyLimit: number;
  updatedBy: string | null;
  updatedAt: number;
}

interface CustomCommandRow {
  id: string;
  triggers: string[];
  reply: string;
  enabled: boolean;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
}

interface CustomFeatureRow {
  key: string;
  name: string;
  description: string;
  kind: string;
  enabledGlobal: boolean;
  updatedBy: string | null;
  updatedAt: number;
  commands: CustomCommandRow[];
  commandsMissing: number;
  replyLive: boolean;
}

interface PanelSectionRow {
  id: string;
  title: string;
  body: string;
  placement: string;
  featureKey: string | null;
  order: number;
  enabled: boolean;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
}

interface InstalledPackageRow {
  id: string;
  name: string;
  category: string;
  description: string;
  version: string;
  gateKey: string | null;
  actions: string[];
  icon: string | null;
  sourceFilename: string | null;
  installedBy: string | null;
  installedAt: number;
  commandIds: string[];
  sectionId: string | null;
}

export function FeatureManagerAdminSection({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: FeatureManagerAdminSectionProps) {
  const [features, setFeatures] = useState<FeatureRow[]>([]);
  const [overrides, setOverrides] = useState<OverrideRow[]>([]);
  const [limits, setLimits] = useState<LimitRow[]>([]);
  const [commands, setCommands] = useState<CustomCommandRow[]>([]);
  const [customFeatures, setCustomFeatures] = useState<CustomFeatureRow[]>([]);
  const [sections, setSections] = useState<PanelSectionRow[]>([]);
  // [§AH Stream 5] Installed feature packages (upload-a-feature).
  const [packages, setPackages] = useState<InstalledPackageRow[]>([]);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const [overrideFeature, setOverrideFeature] = useState('');
  const [overrideEmail, setOverrideEmail] = useState('');
  const [overrideEnabled, setOverrideEnabled] = useState('on');
  const [limitFeature, setLimitFeature] = useState('');
  const [limitEmail, setLimitEmail] = useState('*');
  const [limitValue, setLimitValue] = useState('');
  const [newTriggers, setNewTriggers] = useState('');
  const [newReply, setNewReply] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editTriggers, setEditTriggers] = useState('');
  const [editReply, setEditReply] = useState('');
  // [§AE Stream 3] Add-a-feature form: key + name + optional
  // description + the trigger phrases and canned reply that ARE the
  // feature's behaviour. No reply = no feature (server refuses).
  const [newFeatureKey, setNewFeatureKey] = useState('');
  const [newFeatureName, setNewFeatureName] = useState('');
  const [newFeatureDescription, setNewFeatureDescription] = useState('');
  const [newFeatureTriggers, setNewFeatureTriggers] = useState('');
  const [newFeatureReply, setNewFeatureReply] = useState('');
  const [newFeatureEnabled, setNewFeatureEnabled] = useState(true);
  const [metaEditKey, setMetaEditKey] = useState<string | null>(null);
  const [metaEditName, setMetaEditName] = useState('');
  const [metaEditDescription, setMetaEditDescription] = useState('');
  // [§AE Stream 3] Add-a-section form: content block for the panels.
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newSectionBody, setNewSectionBody] = useState('');
  const [newSectionPlacement, setNewSectionPlacement] = useState('both');
  const [newSectionFeature, setNewSectionFeature] = useState('');
  const [newSectionOrder, setNewSectionOrder] = useState('0');

  // D4 (26 Nov 2026, 1C F1/F2 client side): every mutation in this
  // section goes through the ADMIN CSRF refresh+retry helper — the
  // mount-time prop token is often already stale (GET /admin/session
  // rotates on every call), so a mutation sent with it 403s with
  // `csrf_failed`; the helper fetches a fresh admin token once and
  // retries once. GET loads keep the plain fetch (reads need no CSRF
  // under the central-gate rule).
  const mutate = async (url: string, init: RequestInit): Promise<Response> => {
    const doFetch = fetchFn ?? fetch;
    const { res } = await adminFetchWithCsrfRetry(doFetch, baseUrl, url, init, csrfToken ?? '');
    return res;
  };

  const load = useCallback(async () => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const [fRes, oRes, lRes, cRes, cfRes, sRes] = await Promise.all([
        doFetch(`${baseUrl}/admin/feature-manager/features`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/feature-manager/overrides`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/feature-manager/limits`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/feature-manager/custom-commands`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/feature-manager/custom-features`, { headers: authHeaders(csrfToken, 'GET') }),
        doFetch(`${baseUrl}/admin/feature-manager/panel-sections`, { headers: authHeaders(csrfToken, 'GET') }),
      ]);
      const [fBody, oBody, lBody, cBody, cfBody, sBody] = await Promise.all([readBody(fRes), readBody(oRes), readBody(lRes), readBody(cRes), readBody(cfRes), readBody(sRes)]);
      if (!fRes.ok || fBody?.ok === false) {
        setError(fBody?.error?.message ?? `Features load nahi ho sake (server answered ${fRes.status}).`);
      } else {
        setFeatures(Array.isArray(fBody?.features) ? fBody.features : []);
        setOverrides(Array.isArray(oBody?.overrides) ? oBody.overrides : []);
        setLimits(Array.isArray(lBody?.limits) ? lBody.limits : []);
        setCommands(Array.isArray(cBody?.commands) ? cBody.commands : []);
        setCustomFeatures(Array.isArray(cfBody?.features) ? cfBody.features : []);
        setSections(Array.isArray(sBody?.sections) ? sBody.sections : []);
      }
      // [§AH Stream 5] Installed packages load separately: a failure
      // here must never blank the whole manager (older mocks do not
      // know this route yet).
      try {
        const pRes = await doFetch(`${baseUrl}/admin/feature-manager/feature-packages`, { headers: authHeaders(csrfToken, 'GET') });
        const pBody = await readBody(pRes);
        if (pRes.ok && pBody?.ok !== false) setPackages(Array.isArray(pBody?.packages) ? pBody.packages : []);
      } catch {
        // Packages list stays as-is — the manager still works.
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void load();
  }, [load, skipInitialLoad]);

  async function toggleFeature(key: string, enabled: boolean) {

    setError(null);
    setNotice(null);
    setSaving(`feature:${key}`);
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/features/${encodeURIComponent(key)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ enabled }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Feature toggle save nahi ho saka.');
        return;
      }
      setNotice(`${body?.feature?.name ?? key} ${enabled ? 'ON' : 'OFF'} kar diya gaya.`);
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function saveOverride() {

    const email = overrideEmail.trim().toLowerCase();
    if (!overrideFeature) {
      setError('Per-client override ke liye feature chunein.');
      return;
    }
    if (!email.includes('@')) {
      setError('Per-user override ke liye user ki email likhain.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('override');
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/overrides`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ featureKey: overrideFeature, userEmail: email, enabled: overrideEnabled === 'on' }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Per-user override save nahi ho saka.');
        return;
      }
      setNotice('Per-user override save ho gaya.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function clearOverride(featureKey: string, userEmail: string) {

    setError(null);
    setNotice(null);
    setSaving(`clear-override:${featureKey}:${userEmail}`);
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/overrides`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ featureKey, userEmail, enabled: null }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Override clear nahi ho saka.');
        return;
      }
      setNotice('Override clear ho gaya — user ab global toggle par hai.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  function parseLimit(raw: string): number | null | 'invalid' {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 0) return 'invalid';
    return n;
  }

  async function saveLimit() {

    const email = limitEmail.trim().toLowerCase();
    if (!limitFeature) {
      setError('Limit ke liye feature chunein.');
      return;
    }
    if (email !== '*' && !email.includes('@')) {
      setError('Limit ke liye user ki email likhain, ya * (sab users ke liye).');
      return;
    }
    const value = parseLimit(limitValue);
    if (value === 'invalid') {
      setError('Limit aik poora number (0 ya zyada) hona chahiye — khali chhorain to limit clear ho jati hai. 0 = feature band (koi use nahi).');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('limit');
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/limits`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ featureKey: limitFeature, userEmail: email, dailyLimit: value }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Limit save nahi ho saka.');
        return;
      }
      setNotice('Limit save ho gayi.');
      setLimitValue('');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function clearLimit(featureKey: string, userEmail: string) {

    setError(null);
    setNotice(null);
    setSaving(`clear-limit:${featureKey}:${userEmail}`);
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/limits`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ featureKey, userEmail, dailyLimit: null }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Limit clear nahi ho saka.');
        return;
      }
      setNotice('Limit clear ho gayi.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  function parseTriggers(raw: string): string[] {
    return raw.split('\n').map((s) => s.trim()).filter(Boolean);
  }

  async function createCommand() {

    const triggers = parseTriggers(newTriggers);
    if (triggers.length === 0) {
      setError('Custom command ke liye kam az kam aik trigger phrase likhain (har line par aik).');
      return;
    }
    if (!newReply.trim()) {
      setError('Custom command ke liye reply likhain.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('command-create');
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/custom-commands`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ triggers, reply: newReply.trim() }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Custom command save nahi ho saka.');
        return;
      }
      setNotice('Custom command save ho gaya.');
      setNewTriggers('');
      setNewReply('');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function saveCommandEdit(id: string) {

    const triggers = parseTriggers(editTriggers);
    if (triggers.length === 0) {
      setError('Custom command ke liye kam az kam aik trigger phrase likhain.');
      return;
    }
    if (!editReply.trim()) {
      setError('Custom command ke liye reply likhain.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving(`command-edit:${id}`);
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/custom-commands/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ triggers, reply: editReply.trim() }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Custom command update nahi ho saka.');
        return;
      }
      setNotice('Custom command update ho gaya.');
      setEditId(null);
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function toggleCommand(id: string, enabled: boolean) {

    setError(null);
    setNotice(null);
    setSaving(`command-toggle:${id}`);
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/custom-commands/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ enabled }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Custom command toggle save nahi ho saka.');
        return;
      }
      setNotice(`Custom command ${enabled ? 'ON' : 'OFF'} kar diya gaya.`);
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function deleteCommand(id: string) {

    setError(null);
    setNotice(null);
    setSaving(`command-delete:${id}`);
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/custom-commands/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Custom command delete nahi ho saka.');
        return;
      }
      setNotice('Custom command delete ho gaya.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  // ---- [§AE Stream 3] Add a custom feature ---------------------------
  // One call creates the feature row AND its canned-reply command.
  // The reply IS the feature: without it the server refuses, so a
  // custom feature can never be an empty promise. Toggling it in
  // the table above enables/disables its reply with it (server).

  async function createCustomFeature() {

    const key = newFeatureKey.trim().toLowerCase();
    const triggers = parseTriggers(newFeatureTriggers);
    if (!key) {
      setError('New feature ke liye aik key likhain — lowercase, harf se shuru (masalan: dukaan-timings).');
      return;
    }
    if (!newFeatureName.trim()) {
      setError('New feature ke liye aik naam likhain.');
      return;
    }
    if (triggers.length === 0) {
      setError('New feature ke liye kam az kam aik trigger phrase likhain — reply ke baghair feature nahi banta.');
      return;
    }
    if (!newFeatureReply.trim()) {
      setError('New feature ke liye canned reply likhain — yehi reply feature ka kaam hai.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('feature-create');
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/features`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({
          key,
          name: newFeatureName.trim(),
          description: newFeatureDescription.trim(),
          triggers,
          reply: newFeatureReply.trim(),
          enabled: newFeatureEnabled,
        }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Custom feature save nahi ho saka.');
        return;
      }
      setNotice(`Custom feature "${body?.feature?.name ?? key}" ban gaya — trigger bolne par ab yehi reply mile ga.`);
      setNewFeatureKey('');
      setNewFeatureName('');
      setNewFeatureDescription('');
      setNewFeatureTriggers('');
      setNewFeatureReply('');
      setNewFeatureEnabled(true);
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function saveMetaEdit(key: string) {

    if (!metaEditName.trim()) {
      setError('Feature ka naam khali nahi ho sakta.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving(`feature-meta:${key}`);
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/features/${encodeURIComponent(key)}/meta`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ name: metaEditName.trim(), description: metaEditDescription.trim() }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Feature update nahi ho saka.');
        return;
      }
      setNotice('Custom feature update ho gaya.');
      setMetaEditKey(null);
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function deleteCustomFeature(key: string) {

    setError(null);
    setNotice(null);
    setSaving(`feature-delete:${key}`);
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/features/${encodeURIComponent(key)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Custom feature delete nahi ho saka.');
        return;
      }
      setNotice(`Custom feature "${key}" delete ho gaya (us ka reply bhi).`);
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  // ---- [§AH Stream 5] Upload a feature package ----------------------
  // .json manifest, or .zip (manifest.json + image assets). The file
  // is read HERE in the browser and sent as JSON ({ filename,
  // encoding, data }) — the server validates STRICTLY before storing
  // anything (schema allowlist only; any script/code/executable field
  // is rejected naming the field) and installs it as a kind='custom'
  // feature + linked commands + panel section. The registry version
  // bumps at once, so the website, web app and APK see it live with
  // no manual step. A package can never inject native code.

  function arrayBufferToBase64(buf: ArrayBuffer): string {
    const bytes = new Uint8Array(buf);
    let binary = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
    }
    return btoa(binary);
  }

  /** Read a file as bytes — arrayBuffer() where available, FileReader fallback otherwise. */
  function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
    if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error('Could not read the file.'));
      reader.readAsArrayBuffer(file);
    });
  }

  async function uploadPackageFile(file: File) {

    const lower = file.name.toLowerCase();
    const isZip = lower.endsWith('.zip');
    const isJson = lower.endsWith('.json');
    if (!isZip && !isJson) {
      setError('Upload a .json manifest or a .zip package (manifest.json + optional assets/).');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('package-upload');
    try {
      const buf = await readFileAsArrayBuffer(file);
      const encoding = isJson ? 'json' : 'zip-base64';
      const data = isJson ? new TextDecoder().decode(buf) : arrayBufferToBase64(buf);
      const res = await mutate(`${baseUrl}/admin/feature-manager/feature-packages`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({ filename: file.name, encoding, data }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Feature package upload nahi ho saka.');
        return;
      }
      setNotice(`Feature package "${body?.feature?.name ?? file.name}" install ho gaya — website, web app aur APK ke liye live hai (registry + updates manifest khud update ho gaye).`);
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function uninstallPackage(key: string) {

    setError(null);
    setNotice(null);
    setSaving(`package-delete:${key}`);
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/feature-packages/${encodeURIComponent(key)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Feature package uninstall nahi ho saka.');
        return;
      }
      setNotice(`Feature package "${key}" uninstall ho gaya (us ki feature, replies aur section bhi).`);
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  // ---- [§AE Stream 3] Custom panel sections ---------------------------
  // Content blocks only (title + text). A section linked to a feature
  // shows only while that feature is ON for the viewing user.

  async function createSection() {

    if (!newSectionTitle.trim()) {
      setError('Section ke liye title likhain.');
      return;
    }
    if (!newSectionBody.trim()) {
      setError('Section ke liye text likhain.');
      return;
    }
    const order = Number(newSectionOrder);
    if (!Number.isInteger(order) || order < 0) {
      setError('Section order aik poora number (0 ya zyada) hona chahiye.');
      return;
    }
    setError(null);
    setNotice(null);
    setSaving('section-create');
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/panel-sections`, {
        method: 'POST',
        headers: authHeaders(csrfToken, 'POST'),
        body: JSON.stringify({
          title: newSectionTitle.trim(),
          body: newSectionBody.trim(),
          placement: newSectionPlacement,
          featureKey: newSectionFeature || null,
          order,
          enabled: true,
        }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Panel section save nahi ho saka.');
        return;
      }
      setNotice(`Panel section "${body?.section?.title ?? newSectionTitle}" ban gaya.`);
      setNewSectionTitle('');
      setNewSectionBody('');
      setNewSectionPlacement('both');
      setNewSectionFeature('');
      setNewSectionOrder('0');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function toggleSection(id: string, enabled: boolean) {

    setError(null);
    setNotice(null);
    setSaving(`section-toggle:${id}`);
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/panel-sections/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: authHeaders(csrfToken, 'PUT'),
        body: JSON.stringify({ enabled }),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Panel section toggle save nahi ho saka.');
        return;
      }
      setNotice(`Panel section ${enabled ? 'ON' : 'OFF'} kar diya gaya.`);
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  async function deleteSection(id: string) {

    setError(null);
    setNotice(null);
    setSaving(`section-delete:${id}`);
    try {
      const res = await mutate(`${baseUrl}/admin/feature-manager/panel-sections/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(csrfToken, 'DELETE'),
      });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? 'Panel section delete nahi ho saka.');
        return;
      }
      setNotice('Panel section delete ho gaya.');
      await load();
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setSaving(null);
    }
  }

  const enabledCount = features.filter((f) => f.enabledGlobal).length;
  const featureName = (key: string) => features.find((f) => f.key === key)?.name ?? key;

  return (
    <section className="admin-section">
      <h3>Feature Manager — per-user overrides, limits, custom commands (Admin)</h3>
      <p className="privacy-note">
        Ye panel un features ko manage karta hai jo PEHLE SE maujood hain — aik user ke liye alag
        enable/disable (per-client override), daily limit, aur apne custom commands (trigger phrase →
        tayyar jawab). Global on/off toggles is panel mein NAHI hain — wo Feature Management Center
        (Control Center) mein hain, jahan har toggle versioned aur audited hota hai. Bilkul naya native
        feature is panel se NAHI banta — us ke liye code build chahiye hota hai. Jo feature band hai, wo
        imaandari se mana karta hai (“ye feature abhi band hai”) — kabhi chalaya nahi jata, kabhi jhoota
        jawab nahi diya jata. NOT BUILT features list mein band dikhaye gaye hain aur unhain ON nahi kiya
        ja sakta.
      </p>
      <p className="privacy-note">
        Naya feature aasani se add karain (neeche “Add a new feature”): aik key, naam, trigger phrases aur
        canned reply likhain — feature foran kaam karta hai, kyunke reply hi us ka kaam hai. Ye sirf tayyar
        jawab de sakta hai; koi naya native kaam, provider call ya state change nahi kar sakta. Custom panel
        sections sirf content blocks hain (title + text) — koi capability nahi. Ye Admin Panel SHARED hai:
        JSS web app aur app aik hi backend aur aik hi panel use karte hain, is liye yahan add ki gayi feature,
        command ya section dono jagah milti hai.
      </p>
      {loading ? <p>Loading…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {notice ? <p>{notice}</p> : null}
      {features.length > 0 ? (
        <p>
          {enabledCount} / {features.length} features globally ON.
        </p>
      ) : null}
      {!loading && features.length === 0 ? <p>No features configured yet — the v26 migration seeds the real feature list.</p> : null}

      <p className="privacy-note">
        Global on/off toggles live in the Feature Management Center (Control Center) above — every
        toggle there writes a config version and an audit row. This section keeps per-client overrides,
        daily limits, custom commands, custom features, panel sections and packages.
      </p>

      <h4>Add a new feature (custom — no code deploy needed)</h4>
      <p className="privacy-note">
        Key, naam, trigger phrases aur canned reply likhain — feature foran ban jata hai aur ON hote hi
        trigger bolne par yehi reply deta hai. Ye sirf tayyar jawab hai: is se koi naya native kaam nahi
        banta — native capability ke liye ab bhi code build chahiye. Key maujooda feature se takrana nahi
        chahiye; reply ke baghair feature nahi banta.
      </p>
      <div>
        <label>
          Key (lowercase, harf se shuru)
          <input type="text" value={newFeatureKey} onChange={(e) => setNewFeatureKey(e.target.value)} placeholder="e.g. dukaan-timings" />
        </label>
        <label>
          Name
          <input type="text" value={newFeatureName} onChange={(e) => setNewFeatureName(e.target.value)} placeholder="e.g. Dukaan timings" />
        </label>
        <label>
          Description (optional)
          <input type="text" value={newFeatureDescription} onChange={(e) => setNewFeatureDescription(e.target.value)} placeholder="Ye feature kya karta hai" />
        </label>
        <label>
          Trigger phrases (one per line, up to 10)
          <textarea value={newFeatureTriggers} onChange={(e) => setNewFeatureTriggers(e.target.value)} placeholder={'dukaan kab khulti hai\ndukaan timings'} rows={3} />
        </label>
        <label>
          Canned reply (yehi feature ka kaam hai)
          <textarea value={newFeatureReply} onChange={(e) => setNewFeatureReply(e.target.value)} placeholder="Dukaan subah 9 baje khulti hai." rows={3} />
        </label>
        <label>
          <input type="checkbox" checked={newFeatureEnabled} onChange={(e) => setNewFeatureEnabled(e.target.checked)} /> Enabled (ON) from the start
        </label>
        <button type="button" onClick={() => void createCustomFeature()} disabled={saving === 'feature-create'}>
          {saving === 'feature-create' ? 'Saving…' : 'Add custom feature'}
        </button>
      </div>
      {customFeatures.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>Custom feature</th>
              <th>Reply</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {customFeatures.map((f) => (
              <tr key={f.key}>
                <td>
                  {metaEditKey === f.key ? (
                    <span>
                      <label>
                        Name
                        <input type="text" value={metaEditName} onChange={(e) => setMetaEditName(e.target.value)} />
                      </label>
                      <label>
                        Description
                        <input type="text" value={metaEditDescription} onChange={(e) => setMetaEditDescription(e.target.value)} />
                      </label>
                    </span>
                  ) : (
                    <span>
                      {f.name} <small>({f.key})</small>
                      <br />
                      <small>{f.description}</small>
                    </span>
                  )}
                  <br />
                  <small>
                    {f.replyLive ? 'Reply live — trigger bolne par jawab mile ga.' : 'Reply missing — is ka jawab delete ho gaya hai; feature OFF par hai.'}
                    {f.commandsMissing > 0 ? ` (${f.commandsMissing} linked reply missing)` : ''}
                  </small>
                </td>
                <td>
                  {f.commands.length > 0 ? f.commands.map((c) => c.triggers.join(', ')).join(' | ') : '—'}
                  <br />
                  <small>{f.commands.length > 0 ? f.commands[0].reply : ''}</small>
                </td>
                <td>
                  {metaEditKey === f.key ? (
                    <button type="button" onClick={() => void saveMetaEdit(f.key)} disabled={saving === `feature-meta:${f.key}`}>
                      Save
                    </button>
                  ) : (
                    <button type="button" onClick={() => { setMetaEditKey(f.key); setMetaEditName(f.name); setMetaEditDescription(f.description); }}>
                      Edit
                    </button>
                  )}
                  <button type="button" onClick={() => void toggleFeature(f.key, !f.enabledGlobal)} disabled={saving === `feature:${f.key}`}>
                    {f.enabledGlobal ? 'Turn OFF' : 'Turn ON'}
                  </button>
                  <button type="button" onClick={() => void deleteCustomFeature(f.key)} disabled={saving === `feature-delete:${f.key}`}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No custom features yet — add one above.</p>
      )}

      <h4>Upload a feature (.json or .zip) — no code deploy needed</h4>
      <p className="privacy-note">
        Apni banayi hui feature package upload karain: aik .json manifest, ya .zip (manifest.json + tasaveer/assets).
        Server pehle sakhti se check karta hai — sirf tay shuda fields (id, naam, category, voice intents, EN/UR/Roman
        replies, panel fields, gate key, maujooda tools se actions) — aur koi script, code ya executable field milte hi
        package reject kar deta hai, aur batata hai kaun sa field galat tha. Manzoor shuda package foran live ho jata hai:
        Feature Manager mein aa jata hai, aur website, web app aur APK ko live registry se milta hai — koi manual step nahi.
        Ye sirf manifest wali features hain (intents + replies + panel + maujooda tools): bilkul naya native kaam is se NAHI
        banta — us ke liye ab bhi code build chahiye. Sample package: <a href="/feature-packages/daily-water-reminder.json" download>daily-water-reminder.json</a> — download karain aur upload kar ke dekhain.
      </p>
      <div>
        <label>
          Feature package file (.json or .zip)
          <input
            type="file"
            accept=".json,.zip"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void uploadPackageFile(f);
              e.target.value = '';
            }}
          />
        </label>
        {saving === 'package-upload' ? <p>Uploading…</p> : null}
      </div>
      {packages.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>Uploaded package</th>
              <th>Live</th>
              <th>Source</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {packages.map((p) => {
              const live = features.find((f) => f.key === p.id)?.enabledGlobal ?? false;
              return (
                <tr key={p.id}>
                  <td>
                    {p.name} <small>({p.id} · v{p.version} · {p.category})</small>
                    <br />
                    <small>{p.description}</small>
                    <br />
                    <small>Installed: {new Date(p.installedAt).toISOString().slice(0, 10)}</small>
                  </td>
                  <td>{live ? 'ON' : 'OFF'}</td>
                  <td>{p.sourceFilename ?? '—'}</td>
                  <td>
                    <button type="button" onClick={() => void toggleFeature(p.id, !live)} disabled={saving === `feature:${p.id}`}>
                      {live ? 'Turn OFF' : 'Turn ON'}
                    </button>
                    <button type="button" onClick={() => void uninstallPackage(p.id)} disabled={saving === `package-delete:${p.id}`}>
                      Uninstall
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p>No uploaded feature packages yet — upload one above.</p>
      )}

      <h4>Custom panel sections (content blocks — no code deploy needed)</h4>
      <p className="privacy-note">
        Panels mein apne content blocks add karain: title + text, kahan dikhe (Admin Panel, client panels,
        ya dono), aur kis feature se jura ho (jura section sirf us waqt dikhta hai jab wo feature us user
        ke liye ON ho). Section sirf text dikhata hai — koi capability nahi. JSS web app aur app dono ko
        yehi sections milte hain (shared backend).
      </p>
      <div>
        <label>
          Title
          <input type="text" value={newSectionTitle} onChange={(e) => setNewSectionTitle(e.target.value)} placeholder="e.g. Welcome" />
        </label>
        <label>
          Text
          <textarea value={newSectionBody} onChange={(e) => setNewSectionBody(e.target.value)} placeholder="Assalam-o-Alaikum! …" rows={3} />
        </label>
        <label>
          Show in
          <select value={newSectionPlacement} onChange={(e) => setNewSectionPlacement(e.target.value)}>
            <option value="both">Admin Panel + client panels</option>
            <option value="admin">Admin Panel only</option>
            <option value="client">Client panels only</option>
          </select>
        </label>
        <label>
          Link to feature (optional)
          <select value={newSectionFeature} onChange={(e) => setNewSectionFeature(e.target.value)}>
            <option value="">— no link (always shows when ON) —</option>
            {features.map((f) => (
              <option key={f.key} value={f.key}>{f.name}</option>
            ))}
          </select>
        </label>
        <label>
          Order (smaller shows first)
          <input type="number" min={0} value={newSectionOrder} onChange={(e) => setNewSectionOrder(e.target.value)} />
        </label>
        <button type="button" onClick={() => void createSection()} disabled={saving === 'section-create'}>
          {saving === 'section-create' ? 'Saving…' : 'Add panel section'}
        </button>
      </div>
      {sections.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>Section</th>
              <th>Shows in</th>
              <th>State</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {sections.map((s) => (
              <tr key={s.id}>
                <td>
                  <strong>{s.title}</strong>
                  <br />
                  <small>{s.body}</small>
                  {s.featureKey ? (
                    <span>
                      <br />
                      <small>Linked to: {featureName(s.featureKey)} (shows only while it is ON for the user)</small>
                    </span>
                  ) : null}
                </td>
                <td>{s.placement === 'both' ? 'Admin + client' : s.placement === 'admin' ? 'Admin only' : 'Client only'} · order {s.order}</td>
                <td>{s.enabled ? 'ON' : 'OFF'}</td>
                <td>
                  <button type="button" onClick={() => void toggleSection(s.id, !s.enabled)} disabled={saving === `section-toggle:${s.id}`}>
                    {s.enabled ? 'Turn OFF' : 'Turn ON'}
                  </button>
                  <button type="button" onClick={() => void deleteSection(s.id)} disabled={saving === `section-delete:${s.id}`}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No custom panel sections yet — add one above.</p>
      )}

      <h4>Per-user enable / disable</h4>
      <p className="privacy-note">
        Aik user ke liye feature alag se ON ya OFF karain — override global toggle se upar hota hai.
        Clear karne par user dobara global toggle par aa jata hai.
      </p>
      <div>
        <label>
          Feature
          <select value={overrideFeature} onChange={(e) => setOverrideFeature(e.target.value)}>
            <option value="">— choose —</option>
            {features.map((f) => (
              <option key={f.key} value={f.key}>{f.name}</option>
            ))}
          </select>
        </label>
        <label>
          User email
          <input type="email" value={overrideEmail} onChange={(e) => setOverrideEmail(e.target.value)} placeholder="user@example.com" />
        </label>
        <label>
          State
          <select value={overrideEnabled} onChange={(e) => setOverrideEnabled(e.target.value)}>
            <option value="on">ON for this user</option>
            <option value="off">OFF for this user</option>
          </select>
        </label>
        <button type="button" onClick={() => void saveOverride()} disabled={saving === 'override'}>
          {saving === 'override' ? 'Saving…' : 'Set override'}
        </button>
      </div>
      {overrides.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>User</th>
              <th>Feature</th>
              <th>State</th>
              <th>Clear</th>
            </tr>
          </thead>
          <tbody>
            {overrides.map((o) => (
              <tr key={`${o.featureKey}:${o.userEmail}`}>
                <td>{o.userEmail}</td>
                <td>{featureName(o.featureKey)}</td>
                <td>{o.enabled ? 'ON' : 'OFF'}</td>
                <td>
                  <button type="button" onClick={() => void clearOverride(o.featureKey, o.userEmail)} disabled={saving === `clear-override:${o.featureKey}:${o.userEmail}`}>
                    Clear
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      <h4>Daily limits</h4>
      <p className="privacy-note">
        Aik feature ki daily use limit set karain — sab users ke liye (*) ya aik user ke liye.
        Per-user limit global se upar hoti hai. Khali = limit clear (koi admin limit nahi). 0 = band (koi use nahi).
      </p>
      <div>
        <label>
          Feature
          <select value={limitFeature} onChange={(e) => setLimitFeature(e.target.value)}>
            <option value="">— choose —</option>
            {features.map((f) => (
              <option key={f.key} value={f.key}>{f.name}</option>
            ))}
          </select>
        </label>
        <label>
          User email or * (all users)
          <input type="text" value={limitEmail} onChange={(e) => setLimitEmail(e.target.value)} placeholder="* or user@example.com" />
        </label>
        <label>
          Daily limit
          <input type="number" min={0} value={limitValue} onChange={(e) => setLimitValue(e.target.value)} placeholder="e.g. 5 (khali = clear)" />
        </label>
        <button type="button" onClick={() => void saveLimit()} disabled={saving === 'limit'}>
          {saving === 'limit' ? 'Saving…' : 'Set limit'}
        </button>
      </div>
      {limits.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>Feature</th>
              <th>User</th>
              <th>Limit / day</th>
              <th>Clear</th>
            </tr>
          </thead>
          <tbody>
            {limits.map((l) => (
              <tr key={`${l.featureKey}:${l.userEmail}`}>
                <td>{featureName(l.featureKey)}</td>
                <td>{l.userEmail === '*' ? 'All users (*)' : l.userEmail}</td>
                <td>{l.dailyLimit}</td>
                <td>
                  <button type="button" onClick={() => void clearLimit(l.featureKey, l.userEmail)} disabled={saving === `clear-limit:${l.featureKey}:${l.userEmail}`}>
                    Clear
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      <h4>Custom commands (trigger phrase → canned reply)</h4>
      <p className="privacy-note">
        Apne custom commands banayen: jab user trigger phrase bole, agent tayyar jawab de deta hai —
        KB ya API se pehle, lekin asal local action ke baad. Custom command sirf tayyar jawab de sakta hai;
        koi naya native kaam, provider call ya state change nahi kar sakta.
      </p>
      <div>
        <label>
          Trigger phrases (one per line, up to 10)
          <textarea value={newTriggers} onChange={(e) => setNewTriggers(e.target.value)} placeholder={'meri dukaan ka hisaab\ndukaan hisaab'} rows={3} />
        </label>
        <label>
          Reply
          <textarea value={newReply} onChange={(e) => setNewReply(e.target.value)} placeholder="Dukaan hisaab ke liye…" rows={3} />
        </label>
        <button type="button" onClick={() => void createCommand()} disabled={saving === 'command-create'}>
          {saving === 'command-create' ? 'Saving…' : 'Add custom command'}
        </button>
      </div>
      {commands.length > 0 ? (
        <table>
          <thead>
            <tr>
              <th>Triggers</th>
              <th>Reply</th>
              <th>State</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {commands.map((c) => (
              <tr key={c.id}>
                <td>{c.triggers.join(', ')}</td>
                <td>
                  {editId === c.id ? (
                    <textarea value={editReply} onChange={(e) => setEditReply(e.target.value)} rows={3} />
                  ) : (
                    c.reply
                  )}
                  {editId === c.id ? (
                    <div>
                      <label>
                        Trigger phrases (one per line)
                        <textarea value={editTriggers} onChange={(e) => setEditTriggers(e.target.value)} rows={3} />
                      </label>
                    </div>
                  ) : null}
                </td>
                <td>{c.enabled ? 'ON' : 'OFF'}</td>
                <td>
                  {editId === c.id ? (
                    <button type="button" onClick={() => void saveCommandEdit(c.id)} disabled={saving === `command-edit:${c.id}`}>
                      Save
                    </button>
                  ) : (
                    <button type="button" onClick={() => { setEditId(c.id); setEditTriggers(c.triggers.join('\n')); setEditReply(c.reply); }}>
                      Edit
                    </button>
                  )}
                  <button type="button" onClick={() => void toggleCommand(c.id, !c.enabled)} disabled={saving === `command-toggle:${c.id}`}>
                    {c.enabled ? 'Turn OFF' : 'Turn ON'}
                  </button>
                  <button type="button" onClick={() => void deleteCommand(c.id)} disabled={saving === `command-delete:${c.id}`}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No custom commands yet.</p>
      )}
    </section>
  );
}

export default FeatureManagerAdminSection;
