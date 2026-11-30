// @ts-nocheck
/**
 * APK management — Admin Panel (21 Nov 2026).
 *
 * Ali manages the Android APK himself from the Admin Panel: upload a
 * new version, delete the old one — no new ZIP per APK change.
 *
 * How it works:
 *   - The APK lives in the public Supabase Storage bucket `apk`, one
 *     object `jss.apk` (replaced on every publish, so the public URL
 *     is stable). The admin uploads DIRECTLY from the browser to
 *     Storage with their Supabase Auth session — a ~170 MB file is
 *     never proxied through an Edge Function, and no service-role key
 *     (or any credential) ever goes in frontend code.
 *   - Current-APK metadata lives in the `app_settings` table
 *     (migration 0008): apk_url, apk_version, apk_sha256,
 *     apk_size_bytes, apk_uploaded_at, apk_managed.
 *   - Until the admin publishes (or deletes) through the panel,
 *     the website serves the Drive fallback link (brand.ts
 *     APK_DOWNLOAD_PATH). Once the admin takes over (apk_managed =
 *     'true'), the panel's state is authoritative: a deleted APK
 *     means the download section shows "coming soon" — the Drive
 *     fallback does NOT come back.
 *   - Enforcement is RLS in Postgres/Storage (migration 0008:
 *     public read, admin-only writes via is_admin()). The email
 *     check here gates ONLY the panel UI; it grants nothing on the
 *     server — a non-admin who reached the UI still gets a 403.
 *
 * Pure helpers (parse/resolve/gating/validation) are tested in
 * tests/apk.test.ts with no network and no Supabase project.
 */

import { APK_DOWNLOAD_PATH } from './brand';

/** The ONE admin email (binding, Ali 21 Nov 2026): only this account manages the APK. */
export const ADMIN_EMAIL = '494motors@gmail.com';

/** Supabase Storage bucket holding the current APK (migration 0008). */
export const APK_STORAGE_BUCKET = 'apk';
/** Object path of the current APK inside the bucket — stable across publishes. */
export const APK_STORAGE_PATH = 'jss.apk';

/** Fallback download URL while the APK is NOT yet managed through the Admin Panel. */
export const FALLBACK_APK_URL = APK_DOWNLOAD_PATH;

/** Max APK file size the panel accepts: 300 MiB (matches the bucket limit in migration 0008). */
export const MAX_APK_SIZE_BYTES = 300 * 1024 * 1024;

export const APK_SETTING_KEYS = [
  'apk_url',
  'apk_version',
  'apk_sha256',
  'apk_size_bytes',
  'apk_uploaded_at',
  'apk_managed',
] as const;

/** Keys the panel deletes when the APK is removed (apk_managed stays — see deleteApk). */
export const APK_PUBLISHED_SETTING_KEYS = [
  'apk_url',
  'apk_version',
  'apk_sha256',
  'apk_size_bytes',
  'apk_uploaded_at',
] as const;

export interface ApkSettings {
  /** Public download URL of the current APK, or null when none is published. */
  url: string | null;
  /** Version label the admin entered at publish time (e.g. "1.0"). */
  version: string | null;
  /** SHA-256 hex of the published APK file, or null when not recorded. */
  sha256: string | null;
  /** APK file size in bytes, or null when not recorded. */
  sizeBytes: number | null;
  /** ISO timestamp the current APK was published, or null when not recorded. */
  uploadedAt: string | null;
  /** True once the admin has published (or deleted) through the panel. */
  managed: boolean;
}

export const EMPTY_APK_SETTINGS: ApkSettings = {
  url: null,
  version: null,
  sha256: null,
  sizeBytes: null,
  uploadedAt: null,
  managed: false,
};

/** True only for the admin email (case-insensitive). UI gating only — RLS enforces on the server. */
export function isAdminEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === ADMIN_EMAIL;
}

export interface ApkSettingRow {
  key: string;
  value: string | null;
}

/** Parse app_settings rows into ApkSettings. Unknown keys are ignored; bad numbers become null. */
export function parseApkSettings(rows: ApkSettingRow[] | null | undefined): ApkSettings {
  const settings: ApkSettings = { ...EMPTY_APK_SETTINGS };
  if (!rows) return settings;
  for (const row of rows) {
    if (typeof row?.key !== 'string') continue;
    const value = typeof row.value === 'string' ? row.value : null;
    switch (row.key) {
      case 'apk_url':
        settings.url = value;
        break;
      case 'apk_version':
        settings.version = value;
        break;
      case 'apk_sha256':
        settings.sha256 = value;
        break;
      case 'apk_size_bytes': {
        const n = value === null ? NaN : Number(value);
        settings.sizeBytes = Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
        break;
      }
      case 'apk_uploaded_at':
        settings.uploadedAt = value;
        break;
      case 'apk_managed':
        settings.managed = value === 'true';
        break;
      default:
        break;
    }
  }
  return settings;
}

/**
 * Resolve the URL the download section serves. Until the admin takes
 * over, the Drive fallback serves. Once managed, the panel's URL is
 * authoritative — null means "no APK published" (coming soon).
 */
export function resolveApkDownloadUrl(settings: ApkSettings): string | null {
  if (!settings.managed) return FALLBACK_APK_URL;
  return settings.url;
}

/** Where a download URL is hosted — shown in the panel so the admin sees which APK is live. */
export function apkUrlSource(url: string | null): 'drive' | 'supabase-storage' | 'other' | null {
  if (!url) return null;
  if (url.includes('drive.usercontent.google.com')) return 'drive';
  if (url.includes('/storage/v1/object/public/apk/')) return 'supabase-storage';
  return 'other';
}

/** Human size for the panel ("159.0 MB" for the 166,692,390-byte APK). MiB units, MB label. */
export function formatApkSize(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/** Validate a picked file before anything is uploaded. Pure — no network. */
export function validateApkFile(file: { name: string; size: number }): { ok: true } | { ok: false; error: string } {
  if (!file.name.toLowerCase().endsWith('.apk')) {
    return { ok: false, error: 'That file is not an APK — pick a file ending in .apk.' };
  }
  if (file.size <= 0) {
    return { ok: false, error: 'That APK file is empty (0 bytes).' };
  }
  if (file.size > MAX_APK_SIZE_BYTES) {
    return {
      ok: false,
      error: `That APK is ${formatApkSize(file.size)} — the limit is ${formatApkSize(MAX_APK_SIZE_BYTES)}. Use a smaller build.`,
    };
  }
  return { ok: true };
}

/**
 * Minimal Supabase surface this feature uses. The real supabase-js
 * client satisfies it; tests pass a fake. Returns are PromiseLike
 * (the query builder is thenable) so both shapes typecheck.
 */
export interface ApkSupabaseClient {
  storage: {
    from(bucket: string): {
      upload(
        path: string,
        file: Blob,
        options?: { upsert?: boolean; contentType?: string; cacheControl?: string },
      ): PromiseLike<{ error: { message: string } | null }>;
      remove(paths: string[]): PromiseLike<{ error: { message: string } | null }>;
      getPublicUrl(path: string): { data: { publicUrl: string } };
    };
  };
  from(table: string): {
    select(columns: string): {
      in(
        column: string,
        values: string[],
      ): PromiseLike<{ data: ApkSettingRow[] | null; error: { message: string } | null }>;
    };
    upsert(
      rows: Array<{ key: string; value: string | null; updated_at: string }>,
    ): PromiseLike<{ error: { message: string } | null }>;
    delete(): {
      in(column: string, values: string[]): PromiseLike<{ error: { message: string } | null }>;
    };
  };
}

/**
 * Read the apk_* rows. Never throws: any failure (Supabase not
 * configured, table missing before migration 0008, network error)
 * returns empty settings, so the caller falls back to the Drive link
 * instead of breaking the download section.
 */
export async function fetchApkSettings(client: ApkSupabaseClient | null): Promise<ApkSettings> {
  if (client === null) return { ...EMPTY_APK_SETTINGS };
  try {
    const { data, error } = await client
      .from('app_settings')
      .select('key,value')
      .in('key', [...APK_SETTING_KEYS]);
    if (error || !data) return { ...EMPTY_APK_SETTINGS };
    return parseApkSettings(data);
  } catch {
    return { ...EMPTY_APK_SETTINGS };
  }
}

/** The URL the download section should serve right now (null = coming soon). Never throws. */
export async function loadCurrentApkUrl(client: ApkSupabaseClient | null): Promise<string | null> {
  const settings = await fetchApkSettings(client);
  return resolveApkDownloadUrl(settings);
}

/** Read a Blob/File into an ArrayBuffer. Real browsers have Blob.arrayBuffer(); jsdom's Blob does not, so fall back to FileReader there. */
async function blobToArrayBuffer(file: Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.readAsArrayBuffer(file);
  });
}

/** SHA-256 hex of a file, computed in the browser (Web Crypto). */
export async function computeFileSha256(file: Blob): Promise<string> {
  const buffer = await blobToArrayBuffer(file);
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface PublishApkResult {
  url: string;
  version: string;
  sha256: string;
  sizeBytes: number;
  uploadedAt: string;
}

/**
 * Publish a new APK: hash it first (a bad file fails before anything
 * is uploaded), upload it to Storage (replacing the old object), then
 * record the new metadata in app_settings and mark the APK managed.
 * Throws an Error with a plain message on failure — the panel shows it
 * as-is. If the metadata save fails after a successful upload, the
 * error says so: the old download link keeps serving until the save
 * succeeds, so a half-publish never silently swaps the APK.
 */
export async function publishApk(
  client: ApkSupabaseClient,
  file: File,
  version: string,
): Promise<PublishApkResult> {
  const check = validateApkFile(file);
  if (!check.ok) throw new Error(check.error);
  const cleanVersion = version.trim() || '1.0';
  const sha256 = await computeFileSha256(file);
  const { error: uploadError } = await client.storage.from(APK_STORAGE_BUCKET).upload(APK_STORAGE_PATH, file, {
    upsert: true,
    contentType: 'application/vnd.android.package-archive',
    cacheControl: '3600',
  });
  if (uploadError) throw new Error(`APK upload failed: ${uploadError.message}`);
  const { data } = client.storage.from(APK_STORAGE_BUCKET).getPublicUrl(APK_STORAGE_PATH);
  const uploadedAt = new Date().toISOString();
  const rows = [
    { key: 'apk_url', value: data.publicUrl, updated_at: uploadedAt },
    { key: 'apk_version', value: cleanVersion, updated_at: uploadedAt },
    { key: 'apk_sha256', value: sha256, updated_at: uploadedAt },
    { key: 'apk_size_bytes', value: String(file.size), updated_at: uploadedAt },
    { key: 'apk_uploaded_at', value: uploadedAt, updated_at: uploadedAt },
    { key: 'apk_managed', value: 'true', updated_at: uploadedAt },
  ];
  const { error: settingsError } = await client.from('app_settings').upsert(rows);
  if (settingsError) {
    throw new Error(
      `APK uploaded, but saving its details failed: ${settingsError.message}. The download section still serves the previous APK — try publishing again.`,
    );
  }
  return { url: data.publicUrl, version: cleanVersion, sha256, sizeBytes: file.size, uploadedAt };
}

/**
 * Delete the current APK: remove the Storage object, then clear the
 * published metadata rows. apk_managed deliberately stays 'true' —
 * the admin has taken over, so the Drive fallback must NOT come
 * back; the download section shows "coming soon" until the admin
 * publishes again.
 */
export async function deleteApk(client: ApkSupabaseClient): Promise<void> {
  const { error: removeError } = await client.storage.from(APK_STORAGE_BUCKET).remove([APK_STORAGE_PATH]);
  if (removeError) throw new Error(`APK delete failed: ${removeError.message}`);
  const { error: settingsError } = await client
    .from('app_settings')
    .delete()
    .in('key', [...APK_PUBLISHED_SETTING_KEYS]);
  if (settingsError) {
    throw new Error(
      `APK file deleted, but clearing its details failed: ${settingsError.message}. The download section may still show the old APK — try deleting again.`,
    );
  }
}
