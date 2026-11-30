// @ts-nocheck
/**
 * On-device answers (§AL Stream 2) — the fallback when no backend is
 * reachable. Backend-first stays the action's job; these modules are
 * only called after the backend attempt fails.
 */
export { fetchWeatherOnDevice, wmoCodeToCondition, DEFAULT_ONDEVICE_PLACE } from './weather';
export type { OnDeviceWeatherData, OnDeviceWeatherResult } from './weather';
export { fetchDollarOnDevice, DOLLAR_DISCLAIMER } from './dollar';
export type { OnDeviceDollarData, OnDeviceDollarResult } from './dollar';
export { resolveOpenApp, openAppOnDevice, OPEN_APP_CATALOGUE } from './open-app';
export type { OpenAppRequest, OpenAppOutcome, OpenAppCatalogEntry } from './open-app';
