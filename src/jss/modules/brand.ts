// @ts-nocheck
/**
 * JSS website branding — Stream 6 (MASTER FINAL BUILD).
 *
 * Website name: JSS, alternative name JS Services. The site was named
 * JXS / JX Services on 17 Nov 2026 (§F11) and renamed JSS / JS Services
 * on 20 Nov 2026 (§AH Stream 8) — the app is JS Services / JSS, not JXS.
 * The finalized version of the Ali AI Voice Agent lives on the JSS website;
 * phone-only features live in the APK, whose download link is shown on
 * the website (see src/components/ApkDownloadSection.tsx).
 *
 * Single source of truth for the site name — the header, the document
 * title (index.html) and any other surface should read these constants
 * instead of hardcoding a name.
 */

/** Primary website name. */
export const SITE_NAME = 'JSS';

/** Alternative / full name, as named by Ali. */
export const SITE_ALT_NAME = 'JS Services';

/** Full display name used in the header and page title. */
export const SITE_DISPLAY_NAME = 'JSS — JS Services';

/** Short description of the site (kept in English: deliverables are English). */
export const SITE_TAGLINE = 'Ali AI Voice Agent — your voice assistant, on the web and on your phone.';

/**
 * File name of the Android APK. The APK is hosted on Google Drive (or,
 * once the admin publishes through the Admin Panel, in Supabase
 * Storage) — NOT bundled in this package: bundling it made the ZIP
 * ~89 MB, over Lovable's ~25 MB upload limit. The current build's
 * measured size/SHA-256 live in migration 0008 (app_settings seed).
 */
export const APK_FILE_NAME = 'jss.apk';

/**
 * FALLBACK download URL for the APK. Google Drive direct-download link
 * (same Drive file the APK download uses everywhere; replacing that
 * Drive file updates this link automatically). The download section
 * reads the current APK URL from the APK settings (Supabase
 * app_settings — see src/modules/apk.ts) and uses this link ONLY until
 * the admin publishes (or deletes) through the Admin Panel. Verified
 * live: HEAD returns 200 with Access-Control-Allow-Origin: *, so the
 * download section's existence check works cross-origin.
 */
export const APK_DOWNLOAD_PATH = 'https://drive.usercontent.google.com/download?id=14Mq9tXRgQxUM3vkROGymulXs9PhbWuoj&export=download&confirm=t';

/**
 * Latest verified Android APK build (28 Nov 2026, zero-cost Lovable
 * hosting + mobile download release round — Worker B). Verified from
 * the real file: versionCode 9, 161,782,046 bytes, SHA-256 below.
 * These facts are shown in the Download section next to the button;
 * the button itself never claims a version the link does not serve —
 * see APK_CURRENT_FILE_LABEL.
 */
export const APK_LATEST_VERSION = '1.8';
export const APK_LATEST_VERSION_CODE = 9;
export const APK_LATEST_FILE_NAME = 'jss-v1.8.apk';
export const APK_LATEST_SIZE_BYTES = 161782046;
export const APK_LATEST_SIZE_DISPLAY = '154.3 MB';
export const APK_LATEST_SHA256 =
  '2f3127eec1876b9f41f65fa2edce7879db07b7c0ff5ea8d009ef6c0d445676c5';
export const APK_LATEST_SHA256_SHORT = '2f3127ee…676c5';

/**
 * What the APK download link serves RIGHT NOW, before Ali replaces
 * the Drive file. VERIFIED 28 Nov 2026 by downloading the Drive file
 * and hashing it: v1.2, 161,609,109 bytes, SHA-256 c91ec6e7…355f.
 * NOTE (Lovable FINAL v2, 29 Nov 2026): the v1.2 label is the
 * RECORDED DEFAULT for pending question Q2 — the Drive file serves
 * v1.2 until Ali replaces it with v1.8. If Ali answers Q2 yes, this
 * label becomes the v1.8 label; the download path does not change.
 * Replacing that Drive file with v1.8 (Ali's approval) makes this
 * link serve v1.8 — no website change needed. The Download section
 * shows this label next to the button until then.
 */
export const APK_CURRENT_FILE_LABEL =
  'v1.2 (161,609,109 bytes, SHA-256 c91ec6e7…355f)';

/**
 * Final JSS website ZIP (28 Nov 2026). Verified from the real file:
 * jss-website-final-2026-11-28.zip, 29,017,121 bytes, SHA-256 below.
 * The ZIP is hosted on Google Drive (NOT bundled in this package:
 * bundling it made the ZIP ~89 MB, over Lovable's ~25 MB upload
 * limit) — see ZIP_DOWNLOAD_PATH.
 */
export const ZIP_FILE_NAME = 'jss-website-final-2026-11-28.zip';
export const ZIP_SIZE_BYTES = 29017121;
export const ZIP_SIZE_DISPLAY = '27.7 MB';
export const ZIP_SHA256 =
  '3e8dcf993fe744e97b31b93c3d7901cbf0cc023f610c2d5dae1826d3bcf029ab';
export const ZIP_SHA256_SHORT = '3e8dcf99…029ab';

/**
 * Download URL for the website ZIP — Google Drive direct-download
 * link. VERIFIED LIVE 28 Nov 2026: the file on this link right now is
 * jss-lovable-package-2026-11-21.zip (the 21 November 2026 Lovable
 * package), NOT the final ZIP above. Replacing that Drive file with the
 * final ZIP makes this link serve the final ZIP — no website change
 * needed. The Download section says so next to the button.
 */
export const ZIP_DOWNLOAD_PATH =
  'https://drive.usercontent.google.com/download?id=1RVBoRYoJH7mAoC9VjwfJ3g0UGju6snPu&export=download&confirm=t';

/** File the ZIP download link serves right now (verified live 28 Nov 2026). */
export const ZIP_CURRENT_FILE_NAME = 'jss-lovable-package-2026-11-21.zip';
export const ZIP_CURRENT_FILE_LABEL =
  'jss-lovable-package-2026-11-21.zip (21 November 2026 Lovable package)';

/** Logos shipped in public/logos/ (see README — "Logos"). */
export const LOGO_MAIN_PATH = '/logos/jss-main-logo.png';
export const LOGO_MIC_PATH = '/logos/jss-mic-logo.png';
export const LOGO_APP_PATH = '/logos/jss-app-logo.png';
