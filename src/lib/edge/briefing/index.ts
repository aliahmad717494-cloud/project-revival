// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — briefing Edge Function (P6, 25 Nov 2026).
//
// Closes the §3 BLOCKER in verify-logs/make-it-real/supabase-readiness.md:
// the Daily Briefing had no function to call on the Supabase path.
// Mirrors the Node implementation (server/lib/briefing.js + the v10
// tables briefing_settings / briefing_admin_features, now migration
// 0012) with the Supabase identity rule: the acting user comes ONLY
// from the validated JWT — never from a body/query `email` field.
//
// Routes (path suffix after /functions/v1/briefing):
//   GET  /briefing                       — the caller's settings
//                                          (time + effective features)
//   PUT  /briefing/settings              — set own time + own features
//   GET  /briefing/compose?city=&topic=  — compose the next briefing
//   POST /briefing/admin/briefing/features        — admin adds a feature
//   DELETE /briefing/admin/briefing/features/:feature — admin removes it
//
// BRIEFING RULES (binding, Node §E3/§F5 — unchanged here):
// - The client sets their own briefing time (05:00–09:59) and toggles
//   THEIR OWN features — no admin permission is needed for either.
// - A client may add features for THEMSELVES (stored in their own
//   settings.features JSON) — also no permission needed.
// - A feature the ADMIN adds appears on ALL clients' panels and is
//   locked (locked = true by default) until the admin removes it: a
//   client cannot turn a locked feature off (or on, when the admin
//   forced it off) — an attempt is HTTP 400 `feature_locked` and
//   changes nothing.
// - Built-in features: weather, dollar, petrol, prayer, news. All
//   default ON for a fresh client.
//
// COMPOSE HONESTY — and the deliberate differences from Node:
// - Compose reads ONLY the `daily_values` cache (written by the
//   cache-refresh function, every 30 min via the external scheduler).
//   It makes NO live provider call and spends NO budget. A missing or
//   malformed cache row is an honest unavailable section — never an
//   invented value.
// - Weather is the CURRENT conditions from the cache
//   (`weather:<city>`), NOT Node's next-24h hourly forecast: the
//   cache holds no hourly data, so threshold alerts (heat / wind /
//   bad weather) do NOT exist on this path. The section says what the
//   cached row says and carries its attribution.
// - News is the cached BBC RSS row (`news:<topic>:en`, falling back
//   to `news:top:en` — cache-refresh only caches the `top` topic).
//   Max 5 headlines, with attribution; a missing row is an honest
//   unavailable section, never invented headlines.
// - Petrol/diesel come from the cached `fuel` row (OGRA via
//   oilprices.pk). `change` uses price_history when a previous
//   reading exists; with no previous reading it is null with an
//   honest note — never a guessed direction.
// - Weather/prayer rows exist only for the cities cache-refresh
//   covers (Karachi, Lahore, Islamabad). Any other city honestly
//   reports those sections unavailable until the cache covers it.
// - Admin-added features with no live source wired here are reported
//   unavailable in compose — never faked.
// - No server-side push: the morning trigger stays client-side (app
//   open, speak once at the user's time). A truly proactive 5 AM
//   spoken briefing needs a push channel that does not exist — do
//   not promise it.
// - No country gate on petrol here (Node parity): the prices board
//   gates fuel to Pakistan profiles, but the briefing spec this
//   function implements does not. Whether briefing petrol should
//   also be Pakistan-only is an open decision for Ali — see
//   supabase/BRIEFING.md. Do not silently add the gate.
import { errorResponse, json, methodNotAllowed, readJson } from "../_shared/http.ts";
import { requireAdminUser, requireAuth } from "../_shared/auth.ts";
import { serve, type Clients } from "../_shared/entry.ts";
import { computeChange } from "../_shared/prices.ts";
import type { BriefingAdminFeature, BriefingSettings, Db } from "../_shared/types.ts";

/** Built-in briefing features (client-togglable unless admin-locked). */
export const BRIEFING_FEATURES = ["weather", "dollar", "petrol", "prayer", "news"];

/** Default briefing time for a fresh client. */
export const DEFAULT_BRIEFING_TIME = "07:00";

/** Earliest / latest briefing time (5 AM – 9 AM, Ali's §E3 choice). */
export const BRIEFING_TIME_MIN = "05:00";
export const BRIEFING_TIME_MAX = "09:59";

/** Feature-name rule (shared by the admin add endpoint). */
export const FEATURE_NAME_RE = /^[a-z][a-z0-9_-]{0,63}$/;

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** BBC news topics (same six as Node live-feeds.js + cache-refresh). */
export const NEWS_TOPICS: Record<string, string> = {
  top: "rss.xml",
  world: "world/rss.xml",
  business: "business/rss.xml",
  technology: "technology/rss.xml",
  health: "health/rss.xml",
  sport: "sport/rss.xml",
};

/** Max headlines in a composed briefing (Node: 5). */
export const NEWS_MAX_HEADLINES = 5;

/** Cities cache-refresh covers (weather/prayer rows exist only here). */
export const BRIEFING_CACHED_CITIES = ["karachi", "lahore", "islamabad"];

type FeatureConfig = { enabled: boolean; thresholds: Record<string, unknown> | null; topic: string | null };
type EffectiveFeature = { enabled: boolean; locked: boolean; source: "admin" | "client" };

/** A briefing time is valid when it is HH:MM between 05:00 and 09:59. */
export function isValidBriefingTime(value: unknown): boolean {
  if (typeof value !== "string" || !TIME_RE.test(value)) return false;
  return value >= BRIEFING_TIME_MIN && value <= BRIEFING_TIME_MAX;
}

/**
 * One feature's client config: `true`/`false`, or
 * `{ enabled, thresholds?, topic? }`. Anything else reads as default-ON.
 * `topic` is kept only when it is one of the six BBC news topics.
 */
function featureConfigValue(value: unknown): FeatureConfig {
  if (value === true) return { enabled: true, thresholds: null, topic: null };
  if (value === false) return { enabled: false, thresholds: null, topic: null };
  if (typeof value === "object" && value !== null) {
    const v = value as Record<string, unknown>;
    return {
      enabled: v.enabled !== false,
      thresholds: typeof v.thresholds === "object" && v.thresholds !== null
        ? (v.thresholds as Record<string, unknown>)
        : null,
      topic: typeof v.topic === "string" && NEWS_TOPICS[v.topic] ? v.topic : null,
    };
  }
  return { enabled: true, thresholds: null, topic: null };
}

function topicFor(value: unknown): string | null {
  return featureConfigValue(value).topic;
}

async function getClientSettings(db: Db, userId: string): Promise<BriefingSettings> {
  const row = await db.getBriefingSettings(userId);
  if (!row) return { userId, time: DEFAULT_BRIEFING_TIME, features: {} };
  return row;
}

/**
 * Effective features for one caller: admin rows force the value when
 * locked; otherwise the client's own config wins; built-ins default
 * ON. Each entry: `{ enabled, locked, source: 'admin' | 'client' }`.
 */
export async function effectiveFeatures(
  db: Db,
  userId: string,
): Promise<Record<string, EffectiveFeature>> {
  const client = await getClientSettings(db, userId);
  const adminRows = await db.listBriefingAdminFeatures();
  const adminByFeature = new Map(adminRows.map((r) => [r.feature, r]));
  const names = new Set([
    ...BRIEFING_FEATURES,
    ...Object.keys(client.features),
    ...adminRows.map((r) => r.feature),
  ]);
  const out: Record<string, EffectiveFeature> = {};
  for (const name of [...names].sort()) {
    const admin = adminByFeature.get(name);
    if (admin && admin.locked) {
      out[name] = { enabled: admin.enabled, locked: true, source: "admin" };
    } else if (admin) {
      // Admin added it but left it adjustable: the client's toggle wins.
      const cfg = featureConfigValue(client.features[name]);
      out[name] = { enabled: cfg.enabled, locked: false, source: "admin" };
    } else {
      const cfg = featureConfigValue(client.features[name]);
      out[name] = { enabled: cfg.enabled, locked: false, source: "client" };
    }
  }
  return out;
}

async function publicBriefingView(db: Db, userId: string): Promise<{ time: string; features: Record<string, EffectiveFeature> }> {
  const client = await getClientSettings(db, userId);
  return { time: client.time, features: await effectiveFeatures(db, userId) };
}

// --- Compose: one section per feature, cache-only -----------------------

type Section = Record<string, unknown>;

function unavailable(message: string, reason = "unavailable"): Section {
  return { available: false, reason, message };
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function weatherSection(row: { value: unknown; source: string; fetchedAt: number; stale: boolean } | null, city: string): Section {
  const v = row ? asRecord(row.value) : null;
  const tempC = v ? num(v.temperatureC) : null;
  const code = v ? num(v.weatherCode) : null;
  if (!row || !v || tempC === null || code === null) {
    return unavailable(
      row
        ? "The weather service answered but without current conditions — try again in a moment."
        : `No weather is cached for ${city} yet — the cache refresh covers Karachi, Lahore and Islamabad.`,
    );
  }
  return {
    available: true,
    source: row.source,
    city: str(v.city) ?? city,
    temperatureC: tempC,
    feelsLikeC: num(v.feelsLikeC),
    weatherCode: code,
    condition: str(v.condition),
    humidityPct: num(v.humidityPct),
    maxWindKmh: num(v.windKmh),
    windDirectionDeg: num(v.windDirectionDeg),
    time: str(v.time),
    stale: row.stale === true,
    fetchedAt: row.fetchedAt,
    // Current conditions only — the cache holds no hourly forecast,
    // so threshold alerts (heat/wind/bad weather) do not exist here.
    alerts: [],
    attribution: str(v.attribution) ?? "Weather data by Open-Meteo — CC BY 4.0",
    attributionUrl: "https://open-meteo.com/",
  };
}

function dollarSection(row: { value: unknown; source: string; fetchedAt: number; stale: boolean } | null): Section {
  const v = row ? asRecord(row.value) : null;
  const rate = v ? num(v.rate) : null;
  if (!row || !v || rate === null) {
    return unavailable("The dollar rate is not available right now — no rate is cached yet.");
  }
  return {
    available: true,
    rate,
    currency: str(v.currency) ?? "PKR",
    base: str(v.base) ?? "USD",
    source: row.source,
    date: str(v.date),
    stale: row.stale === true,
    fetchedAt: row.fetchedAt,
  };
}

async function petrolSection(
  db: Db,
  row: { value: unknown; source: string; fetchedAt: number; stale: boolean } | null,
): Promise<Section> {
  const v = row ? asRecord(row.value) : null;
  const prices = v && Array.isArray(v.prices) ? (v.prices as Array<Record<string, unknown>>) : null;
  const petrol = prices?.find((p) => p.fuel === "petrol") ?? null;
  const diesel = prices?.find((p) => p.fuel === "diesel") ?? null;
  const petrolPrice = petrol ? num(petrol.price) : null;
  const dieselPrice = diesel ? num(diesel.price) : null;
  if (!row || !v || !prices || petrolPrice === null || dieselPrice === null) {
    return unavailable("Fuel prices are not available right now — no prices are cached yet.");
  }
  // Previous readings (price_history) for an honest up/down; with no
  // previous reading change is null — never a guessed direction.
  const withPrevious = async (itemKey: string, current: number) => {
    const prev = await db.getPreviousPrice(itemKey);
    const prevNum = prev
      ? (typeof prev.value === "number"
        ? prev.value
        : asRecord(prev.value) ? num((asRecord(prev.value) as Record<string, unknown>).price) : null)
      : null;
    if (prevNum === null) return { previous: null, change: null, changePct: null };
    const ch = computeChange(current, prevNum);
    return { previous: prevNum, change: ch ? ch.change : null, changePct: ch ? ch.changePct : null };
  };
  const petrolPrev = await withPrevious("petrol", petrolPrice);
  const dieselPrev = await withPrevious("diesel", dieselPrice);
  const hasPrevious = petrolPrev.previous !== null || dieselPrev.previous !== null;
  return {
    available: true,
    source: row.source,
    sourceNote: "OGRA via oilprices.pk — Pakistan only",
    effectiveDate: str(v.effectiveDate),
    stale: row.stale === true || v.stale === true,
    fetchedAt: row.fetchedAt,
    petrol: { price: petrolPrice, currency: str(petrol?.currency) ?? "PKR", unit: str(petrol?.unit) ?? "litre", ...petrolPrev },
    diesel: { price: dieselPrice, currency: str(diesel?.currency) ?? "PKR", unit: str(diesel?.unit) ?? "litre", ...dieselPrev },
    // Top-level change follows petrol (the headline fuel). With no
    // previous reading anywhere it is null with an honest note —
    // never a guessed direction.
    change: petrolPrev.change,
    changeNote: hasPrevious ? null : "No previous price is recorded, so I cannot say up or down yet — this is the first reading.",
    attribution: "Fuel prices by OGRA via oilprices.pk",
    attributionUrl: "https://oilprices.pk/",
  };
}

function prayerSection(row: { value: unknown; source: string; fetchedAt: number; stale: boolean } | null, city: string): Section {
  const v = row ? asRecord(row.value) : null;
  const timings = v ? asRecord(v.timings) : null;
  const keys = ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"];
  const okTimings = timings && keys.every((k) => typeof timings[k] === "string" && /^\d{2}:\d{2}$/.test(timings[k] as string));
  if (!row || !v || !okTimings) {
    return unavailable(
      row
        ? "The prayer-times service answered but without today's timetable."
        : `No prayer times are cached for ${city} yet — the cache refresh covers Karachi, Lahore and Islamabad.`,
    );
  }
  return {
    available: true,
    source: row.source,
    city: str(v.city) ?? city,
    date: str(v.date),
    timings: {
      fajr: timings!.fajr, sunrise: timings!.sunrise, dhuhr: timings!.dhuhr,
      asr: timings!.asr, maghrib: timings!.maghrib, isha: timings!.isha,
    },
    stale: row.stale === true,
    fetchedAt: row.fetchedAt,
    attribution: str(v.attribution) ?? "Prayer times by Aladhan (api.aladhan.com)",
  };
}

function newsSection(
  row: { value: unknown; source: string; fetchedAt: number; stale: boolean } | null,
  topic: string,
): Section {
  const v = row ? asRecord(row.value) : null;
  const headlines = v && Array.isArray(v.headlines)
    ? (v.headlines as Array<Record<string, unknown>>)
      .filter((h) => typeof h.title === "string" && (h.title as string).trim())
      .slice(0, NEWS_MAX_HEADLINES)
      .map((h) => ({ title: h.title as string, link: str(h.link), publishedAt: str(h.publishedAt) }))
    : [];
  if (!row || !v || headlines.length === 0) {
    return unavailable("The BBC news feed did not answer — headlines are never invented, so this briefing has no news headlines.");
  }
  return {
    available: true,
    source: str(v.source) ?? "bbc-news-rss",
    sourceName: str(v.sourceName) ?? "BBC News",
    topic: str(v.topic) ?? topic,
    count: headlines.length,
    headlines,
    stale: row.stale === true,
    fetchedAt: row.fetchedAt,
    attribution: "Headlines only, as published by the BBC. Full stories open at the linked BBC page.",
  };
}

/**
 * Compose one briefing for the caller. Sections appear only for
 * features that are effectively enabled; every unavailable section
 * carries an honest message instead of a value. `text` is the
 * speak-in-one-go summary.
 */
export async function composeBriefing(
  db: Db,
  userId: string,
  { city = "Karachi", topic }: { city?: string; topic?: string } = {},
): Promise<Record<string, unknown>> {
  const view = await publicBriefingView(db, userId);
  const features = view.features;
  const client = await getClientSettings(db, userId);
  const cityKey = city.toLowerCase();
  const sections: Record<string, Section> = {};

  if (features.weather?.enabled) {
    sections.weather = weatherSection(await db.getDailyValue(`weather:${cityKey}`), city);
  }
  if (features.dollar?.enabled) {
    sections.dollar = dollarSection(await db.getDailyValue("dollar"));
  }
  if (features.petrol?.enabled) {
    sections.petrol = await petrolSection(db, await db.getDailyValue("fuel"));
  }
  if (features.prayer?.enabled) {
    sections.prayer = prayerSection(await db.getDailyValue(`prayer:${cityKey}`), city);
  }
  if (features.news?.enabled) {
    // News: topic precedence — explicit `topic` arg, else the client's
    // saved `features.news.topic`, else 'top'. Cache-refresh only
    // caches the `top` topic, so any other topic falls back to the
    // `top` row when its own row is missing. An unknown topic is
    // ignored (never an error, never a guessed feed).
    const savedTopic = topicFor(client.features.news);
    const newsTopic = typeof topic === "string" && NEWS_TOPICS[topic]
      ? topic
      : (savedTopic || "top");
    const row = (await db.getDailyValue(`news:${newsTopic}:en`))
      ?? (newsTopic !== "top" ? await db.getDailyValue("news:top:en") : null);
    sections.news = newsSection(row, newsTopic);
  }
  // Admin-added features with no live source wired here: honest gap.
  for (const [name, feat] of Object.entries(features)) {
    if (!feat.enabled || sections[name] !== undefined) continue;
    sections[name] = unavailable(`The "${name}" briefing feature has no live source wired up yet — it is listed but cannot report values.`);
  }

  const lines = [`Good morning — here is your briefing for ${city}.`];
  const w = sections.weather;
  if (w?.available === true) {
    lines.push(
      `Weather in ${city}: ${w.temperatureC} degrees${typeof w.feelsLikeC === "number" ? `, feels like ${w.feelsLikeC} degrees` : ""}${typeof w.maxWindKmh === "number" ? `, wind up to ${w.maxWindKmh} kilometres per hour` : ""}.`,
    );
  } else if (features.weather?.enabled) {
    lines.push("Weather is not available right now.");
  }
  const d = sections.dollar;
  if (d?.available === true) {
    lines.push(`Dollar: 1 US dollar is ${d.rate} Pakistani rupees.`);
  } else if (features.dollar?.enabled) {
    lines.push("The dollar rate is not available right now.");
  }
  const p = sections.petrol;
  if (p?.available === true) {
    const petrol = p.petrol as Record<string, unknown> | undefined;
    const diesel = p.diesel as Record<string, unknown> | undefined;
    lines.push(`Petrol is ${petrol?.price ?? "not published"} rupees per litre, diesel ${diesel?.price ?? "not published"} rupees per litre.`);
  } else if (features.petrol?.enabled) {
    lines.push("Fuel prices are not available right now.");
  }
  const pr = sections.prayer;
  if (pr?.available === true) {
    const t = pr.timings as Record<string, string>;
    lines.push(`Prayer times: Fajr ${t.fajr}, Dhuhr ${t.dhuhr}, Asr ${t.asr}, Maghrib ${t.maghrib}, Isha ${t.isha}.`);
  } else if (features.prayer?.enabled) {
    lines.push("Prayer times are not available right now.");
  }
  const n = sections.news;
  if (n?.available === true) {
    const spoken = (n.headlines as Array<{ title: string }>).slice(0, 3).map((h) => h.title).filter(Boolean);
    lines.push(spoken.length > 0 ? `News: ${spoken.join(". ")}.` : "News is not available right now.");
  } else if (features.news?.enabled) {
    lines.push("News headlines are not available yet.");
  }

  return {
    city,
    time: view.time,
    features: view.features,
    sections,
    alerts: [],
    text: lines.join(" "),
  };
}

// --- Handler ---------------------------------------------------------------

export async function handleBriefing(req: Request, clients: Clients): Promise<Response> {
  try {
    const user = await requireAuth(req, clients.auth, clients.db);
    const db = clients.db;
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean);
    // Segments after the "briefing" function name (Supabase invokes
    // as /functions/v1/briefing[/...]). Use the FIRST "briefing"
    // segment: the admin routes repeat the word
    // (/briefing/admin/briefing/features), so lastIndexOf would
    // swallow the admin prefix.
    const idx = parts.indexOf("briefing");
    const rest = idx >= 0 ? parts.slice(idx + 1) : parts;
    const isAdminRoute = rest[0] === "admin" && rest[1] === "briefing" && rest[2] === "features";
    const adminFeature = isAdminRoute && typeof rest[3] === "string" ? rest[3].trim().toLowerCase() : "";

    // GET /briefing — effective features for the caller.
    if (rest.length === 0) {
      if (req.method !== "GET") return methodNotAllowed("GET");
      const view = await publicBriefingView(db, user.userId);
      return json(200, { ok: true, ...view });
    }

    // PUT /briefing/settings — client sets time + THEIR OWN features.
    // No admin permission needed (§F5). Locked admin features cannot
    // be changed: the whole update is rejected, nothing applied.
    if (rest.length === 1 && rest[0] === "settings") {
      if (req.method !== "PUT") return methodNotAllowed("PUT");
      const body = await readJson(req);
      const current = await getClientSettings(db, user.userId);
      const effective = await effectiveFeatures(db, user.userId);

      let time = current.time;
      if (body.time !== undefined) {
        if (!isValidBriefingTime(body.time)) {
          return json(400, { error: { code: "validation_failed", message: "Briefing time must be between 05:00 and 09:59 (5 AM to 9 AM)." } });
        }
        time = body.time as string;
      }

      const features: Record<string, unknown> = { ...current.features };
      if (body.features !== undefined) {
        if (typeof body.features !== "object" || body.features === null || Array.isArray(body.features)) {
          return json(400, { error: { code: "validation_failed", message: "features must be an object of feature name to true/false." } });
        }
        const lockedAttempts: string[] = [];
        for (const [name, value] of Object.entries(body.features as Record<string, unknown>)) {
          if (typeof name !== "string" || name.length === 0 || name.length > 64) {
            return json(400, { error: { code: "validation_failed", message: "Feature names must be 1–64 characters." } });
          }
          const wanted = featureConfigValue(value).enabled;
          const eff = effective[name];
          if (eff && eff.locked && eff.enabled !== wanted) {
            lockedAttempts.push(name);
            continue;
          }
          // Client self-add / own toggle: always allowed (§F5).
          features[name] = value === true || value === false ? value : { enabled: wanted };
          if (typeof value === "object" && value !== null) {
            // Preserve per-feature extras the client sent (weather
            // thresholds, news topic) — anything else is dropped.
            // Thresholds are stored but NOT applied on this path: the
            // cache holds current conditions only, no hourly forecast
            // to evaluate them against (see the header note).
            const extras: Record<string, unknown> = {};
            const v = value as Record<string, unknown>;
            if (v.thresholds) extras.thresholds = v.thresholds;
            if (typeof v.topic === "string" && NEWS_TOPICS[v.topic]) extras.topic = v.topic;
            if (Object.keys(extras).length > 0) features[name] = { enabled: wanted, ...extras };
          }
        }
        if (lockedAttempts.length > 0) {
          return json(400, {
            error: {
              code: "feature_locked",
              message: `These briefing features are locked by the admin and cannot be changed: ${lockedAttempts.join(", ")}.`,
              features: lockedAttempts,
            },
          });
        }
      }

      await db.saveBriefingSettings(user.userId, time, features);
      const view = await publicBriefingView(db, user.userId);
      return json(200, { ok: true, ...view });
    }

    // GET /briefing/compose — the briefing content itself.
    if (rest.length === 1 && rest[0] === "compose") {
      if (req.method !== "GET") return methodNotAllowed("GET");
      const city = typeof url.searchParams.get("city") === "string" && (url.searchParams.get("city") as string).trim()
        ? (url.searchParams.get("city") as string).trim()
        : "Karachi";
      if (city.length > 100) {
        return json(400, { error: { code: "validation_failed", message: "City name is too long." } });
      }
      // News topic: `?topic=` wins, else the client's saved topic,
      // else 'top'. An unknown topic is ignored (never an error,
      // never a guessed feed) — composeBriefing applies the fallback.
      const topicParam = (url.searchParams.get("topic") ?? "").trim();
      const topic = NEWS_TOPICS[topicParam] ? topicParam : undefined;
      const composed = await composeBriefing(db, user.userId, { city, topic });
      return json(200, { ok: true, ...composed });
    }

    // POST /briefing/admin/briefing/features — admin adds a feature:
    // it appears on ALL clients' panels, locked until the admin
    // removes it.
    if (isAdminRoute && rest.length === 3) {
      if (req.method !== "POST") return methodNotAllowed("POST");
      requireAdminUser(user);
      const body = await readJson(req);
      const feature = typeof body.feature === "string" ? body.feature.trim().toLowerCase() : "";
      if (!FEATURE_NAME_RE.test(feature)) {
        return json(400, { error: { code: "validation_failed", message: "feature must be a lowercase name (letters, digits, _ or -, starting with a letter)." } });
      }
      const enabled = body.enabled === undefined ? true : body.enabled === true;
      const locked = body.locked === undefined ? true : body.locked === true;
      const row: BriefingAdminFeature = await db.upsertBriefingAdminFeature(feature, enabled, locked, user.email);
      return json(200, { ok: true, feature: row.feature, enabled: row.enabled, locked: row.locked, addedBy: row.addedBy, createdAt: row.createdAt });
    }

    // DELETE /briefing/admin/briefing/features/:feature — admin
    // removes it; clients lose the forced feature (their own
    // toggles, if any, apply).
    if (isAdminRoute && rest.length === 4) {
      if (req.method !== "DELETE") return methodNotAllowed("DELETE");
      requireAdminUser(user);
      if (!FEATURE_NAME_RE.test(adminFeature)) {
        return json(400, { error: { code: "validation_failed", message: "feature must be a lowercase name (letters, digits, _ or -, starting with a letter)." } });
      }
      const gone = await db.deleteBriefingAdminFeature(adminFeature);
      if (!gone) {
        return json(404, { error: { code: "not_found", message: `No admin briefing feature called "${adminFeature}".` } });
      }
      return json(200, { ok: true, removed: true, feature: adminFeature });
    }

    return json(404, { error: { code: "not_found", message: "No such briefing route." } });
  } catch (e) {
    return errorResponse(e);
  }
}

