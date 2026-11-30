// @ts-nocheck — ported verbatim from the source project's Supabase Edge Functions.
// §AK Stage 2 (CORE PORT) — prices Edge Function.
// JWT required (session-gated like Node). Lazy refresh on read —
// no background cron (none exists on Node either).
//
// Routes (path suffix after /prices):
//   GET /board            — the prices board (fuel Pakistan-only,
//                           gold + dollar + silver + oil + top-5 coins)
//   GET /crypto           — top-100 coins + previous/change + budget
//   GET /silver | /oil    — one commodity, lazy refresh
//   GET /coin?symbol=BTC  — one coin from the cache
//   GET /coin?symbol=BTC&force=true — on-demand exact price (one live
//                           CMC refresh; counts against the monthly
//                           budget; falls back to cache with an honest
//                           note when the budget is nearly exhausted)
//
// Every row carries previous + change (v35) and a stale label. A
// first price honestly reports previous: null. Never invent a price.
import { errorResponse, json, methodNotAllowed } from "../_shared/http.ts";
import { requireAuth } from "../_shared/auth.ts";
import { serve, type Clients } from "../_shared/entry.ts";
import {
  cmcKeysFromEnv, computeChange, FINANCIAL_DISCLAIMER, getCachedValue,
  getCryptoPrices, getDollarRate, getFuelPrices, getGoldPrice,
  getOilPrice, getSilverPrice, localCurrencyForCountry, countryNameForCode,
  GRAMS_PER_TOLA, GRAMS_PER_TROY_OUNCE, VALUE_TTL_MS, type CoinEntry, type FetchFn,
} from "../_shared/prices.ts";
import type { Db } from "../_shared/types.ts";

const BOARD_COINS = ["BTC", "ETH", "BNB", "SOL", "XRP"];

interface CoinRow extends CoinEntry {
  previous: { usd: number; pkr: number | null; fetchedAt: number } | null;
  change: number | null;
  changePct: number | null;
  changeBasis: "usd";
}

async function coinRow(db: Db, coin: CoinEntry): Promise<CoinRow> {
  const prev = await db.getPreviousPrice(`crypto:${coin.symbol}`);
  const prevUsd = prev && prev.value && typeof (prev.value as Record<string, unknown>).usd === "number"
    ? ((prev.value as Record<string, unknown>).usd as number)
    : null;
  const prevPkr = prev && prev.value && typeof (prev.value as Record<string, unknown>).pkr === "number"
    ? ((prev.value as Record<string, unknown>).pkr as number)
    : null;
  const ch = prevUsd !== null ? computeChange(coin.usd, prevUsd) : null;
  return {
    ...coin,
    previous: prevUsd !== null ? { usd: prevUsd, pkr: prevPkr, fetchedAt: prev!.fetchedAt } : null,
    change: ch ? ch.change : null,
    changePct: ch ? ch.changePct : null,
    changeBasis: "usd",
  };
}

async function withPrevious(
  db: Db,
  itemKey: string,
  current: number,
  pick: (v: Record<string, unknown>) => number | null = (v) => typeof v.price === "number" ? (v.price as number) : null,
): Promise<{ previous: number | null; change: number | null; changePct: number | null }> {
  const prev = await db.getPreviousPrice(itemKey);
  const prevNum = prev && typeof prev.value === "number"
    ? (prev.value as number)
    : prev && prev.value && typeof prev.value === "object"
    ? pick(prev.value as Record<string, unknown>)
    : null;
  if (prevNum === null) return { previous: null, change: null, changePct: null };
  const ch = computeChange(current, prevNum);
  return { previous: prevNum, change: ch ? ch.change : null, changePct: ch ? ch.changePct : null };
}

export async function handlePrices(req: Request, clients: Clients): Promise<Response> {
  try {
    if (req.method !== "GET") return methodNotAllowed("GET");
    const user = await requireAuth(req, clients.auth, clients.db);
    const db = clients.db;
    const fetchFn = globalThis.fetch as unknown as FetchFn;
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean);
    const route = parts[parts.length - 1] ?? "board";
    const now = Date.now();
    const keys = cmcKeysFromEnv(clients.env);

    if (route === "crypto" || route === "coin") {
      const symbol = (url.searchParams.get("symbol") ?? "").toUpperCase();
      const force = url.searchParams.get("force") === "true";
      const result = await getCryptoPrices(db, { fetchFn, keys, now, force });
      const coins = result.ok && Array.isArray(result.value) ? (result.value as CoinEntry[]) : [];
      const rows = await Promise.all(coins.map((c) => coinRow(db, c)));
      if (route === "coin") {
        if (!symbol) {
          return json(400, { error: { code: "validation_failed", message: "A coin symbol is required (?symbol=BTC)." } });
        }
        const found = rows.find((c) => c.symbol === symbol);
        if (!found) {
          return json(200, {
            ok: true, available: false, symbol,
            reason: result.ok ? `No price for ${symbol} in the crypto cache yet.` : (result.message ?? "Crypto live prices are unavailable right now."),
            previous: null, change: null, changePct: null, percentChange24h: null,
            stale: true, fetchedAt: result.fetchedAt ?? null,
          });
        }
        return json(200, { ok: true, available: true, source: "coinmarketcap", ...found, fetchedAt: result.fetchedAt ?? null, stale: result.stale ?? false, budget: result.budget });
      }
      const cached = await db.getDailyValue("crypto");
      return json(200, {
        ok: true,
        available: result.ok,
        source: "coinmarketcap",
        coins: rows,
        count: rows.length,
        fetchedAt: result.ok ? result.fetchedAt : (cached?.fetchedAt ?? null),
        stale: result.ok ? result.stale === true : true,
        fetchFailed: result.fetchFailed === true,
        reason: result.ok ? null : (result.message ?? "Crypto live prices are unavailable right now."),
        budget: result.budget,
      });
    }

    if (route === "silver" || route === "oil") {
      const key = route;
      const result = await getCachedValue(db, key, {
        ttlMs: VALUE_TTL_MS[key],
        now,
        fetcher: async () => {
          const r = key === "silver" ? await getSilverPrice({ fetchFn }) : await getOilPrice({ fetchFn });
          if (!r.ok) return { ok: false as const, message: r.message };
          return { ok: true as const, value: r.value, source: r.value ? (key === "silver" ? "gold-api.com" : "OilPriceAPI (demo endpoint)") : "", effectiveDate: r.effectiveDate };
        },
      });
      return json(200, {
        ok: true,
        available: result.ok,
        item: key,
        value: result.ok ? result.value : null,
        fetchedAt: result.fetchedAt ?? null,
        stale: result.ok ? result.stale === true : true,
        reason: result.ok ? null : (result.message ?? "The live price could not be reached right now."),
      });
    }

    // ---- Board (default) ----
    const profile = await db.getProfile(user.userId);
    const country = profile?.country ?? null;
    const showFuel = country === "PK";

    const fuel = showFuel
      ? await getCachedValue(db, "fuel", {
        ttlMs: VALUE_TTL_MS.petrol, now,
        fetcher: async () => {
          const r = await getFuelPrices({ fetchFn, now });
          if (!r.ok) return { ok: false as const, message: r.message };
          return { ok: true as const, value: { prices: r.prices, effectiveDate: r.effectiveDate }, source: r.source, effectiveDate: r.effectiveDate };
        },
      })
      : null;
    const dollar = await getCachedValue(db, "dollar", {
      ttlMs: VALUE_TTL_MS.dollar, now,
      fetcher: async () => {
        const r = await getDollarRate({ fetchFn });
        if (!r.ok) return { ok: false as const, message: r.message };
        // P6: keep the full rates map in the cached value so the board
        // can show a non-Pakistan user their own currency.
        return { ok: true as const, value: { rate: r.rate, date: r.date, rates: r.rates ?? null }, source: r.source, effectiveDate: r.date };
      },
    });
    const gold = await getCachedValue(db, "gold", {
      ttlMs: VALUE_TTL_MS.gold, now,
      fetcher: async () => {
        const d = dollar.ok && dollar.value && typeof (dollar.value as Record<string, unknown>).rate === "number"
          ? { rate: (dollar.value as Record<string, unknown>).rate as number, date: (dollar.value as Record<string, unknown>).date as string }
          : null;
        const r = await getGoldPrice({ fetchFn, dollarRate: d });
        if (!r.ok) return { ok: false as const, message: r.message };
        return {
          ok: true as const,
          value: { priceUsdPerOunce: r.priceUsdPerOunce, pkrPerTola: r.pkrPerTola, dollarRateDate: r.dollarRateDate, updatedAt: r.updatedAt },
          source: r.source, effectiveDate: r.updatedAt ?? null,
        };
      },
    });
    const silver = await getCachedValue(db, "silver", {
      ttlMs: VALUE_TTL_MS.silver, now,
      fetcher: async () => {
        const r = await getSilverPrice({ fetchFn });
        if (!r.ok) return { ok: false as const, message: r.message };
        return { ok: true as const, value: r.value, source: r.source, effectiveDate: r.effectiveDate };
      },
    });
    const oil = await getCachedValue(db, "oil", {
      ttlMs: VALUE_TTL_MS.oil, now,
      fetcher: async () => {
        const r = await getOilPrice({ fetchFn });
        if (!r.ok) return { ok: false as const, message: r.message };
        return { ok: true as const, value: r.value, source: r.source, effectiveDate: r.effectiveDate };
      },
    });
    const crypto = await getCryptoPrices(db, { fetchFn, keys, now });
    const cryptoCoins = crypto.ok && Array.isArray(crypto.value) ? (crypto.value as CoinEntry[]) : [];
    const boardCoins = await Promise.all(
      cryptoCoins.filter((c) => BOARD_COINS.includes(c.symbol)).map((c) => coinRow(db, c)),
    );

    const fuelRows: Array<Record<string, unknown>> = [];
    if (fuel && fuel.ok && fuel.value && typeof fuel.value === "object") {
      const prices = ((fuel.value as Record<string, unknown>).prices as Array<Record<string, unknown>>) ?? [];
      for (const p of prices) {
        const prev = await withPrevious(db, p.fuel as string, Number(p.price));
        fuelRows.push({ ...p, ...prev, firstRecorded: prev.previous === null });
      }
    }
    const goldPrev = gold.ok && gold.value && typeof (gold.value as Record<string, unknown>).pkrPerTola === "number"
      ? await withPrevious(db, "gold", (gold.value as Record<string, unknown>).pkrPerTola as number, (v) => typeof v.pkrPerTola === "number" ? (v.pkrPerTola as number) : null)
      : { previous: null, change: null, changePct: null };
    // P6: for a non-Pakistan user the gold change is computed on the
    // USD basis (never PKR), so no PKR "previously" can leak to them.
    const goldPrevUsd = country !== "PK" && gold.ok && gold.value && typeof (gold.value as Record<string, unknown>).priceUsdPerOunce === "number"
      ? await withPrevious(db, "gold", (gold.value as Record<string, unknown>).priceUsdPerOunce as number, (v) => typeof v.priceUsdPerOunce === "number" ? (v.priceUsdPerOunce as number) : null)
      : { previous: null, change: null, changePct: null };
    const silverPrev = silver.ok && silver.value && typeof (silver.value as Record<string, unknown>).priceUsdPerOunce === "number"
      ? await withPrevious(db, "silver", (silver.value as Record<string, unknown>).priceUsdPerOunce as number, (v) => typeof v.priceUsdPerOunce === "number" ? (v.priceUsdPerOunce as number) : null)
      : { previous: null, change: null, changePct: null };
    const oilPrev = oil.ok && oil.value && typeof (oil.value as Record<string, unknown>).priceUsdPerBarrel === "number"
      ? await withPrevious(db, "oil", (oil.value as Record<string, unknown>).priceUsdPerBarrel as number, (v) => typeof v.priceUsdPerBarrel === "number" ? (v.priceUsdPerBarrel as number) : null)
      : { previous: null, change: null, changePct: null };

    // P6 gaps (b) — BOARD SHAPE ALIGNMENT (25 Nov 2026): the Supabase
    // prices function used to return a FLAT board ({ country, fuel: {
    // rows }, dollar, gold, silver, oil, crypto: { coins } }) while
    // the client (src/components/PricesBoard.tsx, identical to the
    // main tree) expects the MAIN shape ({ values: { petrol, diesel,
    // gold, silver, oil, coins, dollarRate }, locationCountry,
    // locationName, isPakistan, localCurrency, ... }). `board.values`
    // was undefined, so the board could not render against this
    // function at all. The function now returns the MAIN shape, so
    // both trees consume identically; the /crypto, /coin, /silver
    // and /oil routes keep their own shapes. Field mapping is exact:
    // fuel rows -> { available, label, pricePkrPerLitre, currency,
    // unit, previous: { pricePkrPerLitre, fetchedAt }, change,
    // changePct, source, effectiveDate, fetchedAt, stale };
    // gold/silver -> { available, usdPerOunce, usdPerTola,
    // pkrPerTola (PK only), previous: { pkrPerTola, usdPerOunce,
    // fetchedAt }, change, changePct, changeBasis, ... } with the
    // change on the PKR basis for Pakistan and the USD basis for
    // everyone else (same rule as the Node board); oil -> {
    // usdPerBarrel, pkrPerBarrel (PK only), previous: {
    // usdPerBarrel, fetchedAt }, changeBasis: 'usdPerBarrel', ... };
    // coins -> the main coin row (previous: { usd, pkr, fetchedAt },
    // changeBasis: 'usd', percentChange24h, source, fetchedAt,
    // stale). For a non-Pakistan user NO key containing "pkr" is
    // present anywhere in the board (the PKR legs are omitted, not
    // nulled), and `dollarRate` is the rate that matters to them
    // (USD->local, or honestly unavailable when prices are USD).
    // Pakistan is unchanged in substance. `locationName` comes from
    // the generated COUNTRY_NAMES map in _shared/prices.ts.
    const isPakistan = country === "PK";
    const dollarRates = dollar.ok && dollar.value && typeof dollar.value === "object"
      ? (dollar.value as Record<string, unknown>).rates as Record<string, number> | null ?? null
      : null;
    const localCurrency = localCurrencyForCountry(country, dollarRates ? { rates: dollarRates } : null, dollar.source);
    const round2 = (n: number): number => Math.round(n * 100) / 100;
    const dollarRate = dollar.ok && dollar.value && typeof (dollar.value as Record<string, unknown>).rate === "number"
      ? (dollar.value as Record<string, unknown>).rate as number
      : null;
    const tolaFactor = GRAMS_PER_TOLA / GRAMS_PER_TROY_OUNCE;

    const fuelRowFor = (key: string, label: string): Record<string, unknown> => {
      if (!showFuel || !fuel || !fuel.ok) {
        return { available: false, label, reason: showFuel ? (fuel?.message ?? "The live fuel-price service could not be reached right now.") : "Fuel prices are Pakistan-only — this board shows petrol and diesel only for users in Pakistan." };
      }
      const row = fuelRows.find((r) => (r as Record<string, unknown>).fuel === key) as Record<string, unknown> | undefined;
      if (!row || typeof row.price !== "number") {
        return { available: false, label, reason: "The fuel-price service answered but without a price for this fuel." };
      }
      return {
        available: true, label,
        pricePkrPerLitre: row.price, currency: "PKR", unit: (row.unit as string) ?? "litre",
        previous: typeof row.previous === "number" ? { pricePkrPerLitre: row.previous, fetchedAt: null } : null,
        change: (row.change as number | null) ?? null,
        changePct: (row.changePct as number | null) ?? null,
        source: fuel.source,
        effectiveDate: (fuel.value as Record<string, unknown> | undefined)?.effectiveDate ?? fuel.effectiveDate ?? null,
        fetchedAt: fuel.fetchedAt ?? null,
        stale: fuel.stale === true,
        fetchFailed: fuel.fetchFailed === true,
      };
    };

    const goldUsd = gold.ok && gold.value && typeof (gold.value as Record<string, unknown>).priceUsdPerOunce === "number"
      ? (gold.value as Record<string, unknown>).priceUsdPerOunce as number : null;
    const goldPkrPerTola = gold.ok && gold.value && typeof (gold.value as Record<string, unknown>).pkrPerTola === "number"
      ? (gold.value as Record<string, unknown>).pkrPerTola as number : null;
    const goldRow: Record<string, unknown> = gold.ok && goldUsd !== null
      ? {
          available: true,
          usdPerOunce: round2(goldUsd),
          usdPerTola: round2(goldUsd * tolaFactor),
          ...(isPakistan
            ? {
                pkrPerTola: goldPkrPerTola !== null ? round2(goldPkrPerTola) : null,
                pkrConvertedFromUsd: goldPkrPerTola !== null,
                usdConvertedFromPkr: false,
                previous: goldPrev.previous !== null ? { pkrPerTola: goldPrev.previous, usdPerOunce: null, fetchedAt: null } : null,
                change: goldPrev.change, changePct: goldPrev.changePct,
                changeBasis: goldPrev.previous !== null ? "pkrPerTola" : null,
              }
            : {
                previous: goldPrevUsd.previous !== null ? { usdPerOunce: goldPrevUsd.previous, fetchedAt: null } : null,
                change: goldPrevUsd.change, changePct: goldPrevUsd.changePct,
                changeBasis: goldPrevUsd.previous !== null ? "usdPerOunce" : null,
                ...(localCurrency ? { localPerOunce: round2(goldUsd * localCurrency.rateVsUsd), localCode: localCurrency.code, localConvertedFromUsd: true } : {}),
              }),
          source: gold.source,
          effectiveDate: gold.effectiveDate ?? (gold.value as Record<string, unknown>).updatedAt ?? null,
          fetchedAt: gold.fetchedAt ?? null,
          stale: gold.stale === true,
          fetchFailed: gold.fetchFailed === true,
        }
      : { available: false, reason: gold.message ?? "The live gold price could not be reached right now." };

    const silverUsd = silver.ok && silver.value && typeof (silver.value as Record<string, unknown>).priceUsdPerOunce === "number"
      ? (silver.value as Record<string, unknown>).priceUsdPerOunce as number : null;
    const silverPkrPerTola = isPakistan && silverUsd !== null && dollarRate !== null
      ? round2(silverUsd * tolaFactor * dollarRate) : null;
    const silverRow: Record<string, unknown> = silver.ok && silverUsd !== null
      ? {
          available: true,
          usdPerOunce: round2(silverUsd),
          usdPerTola: round2(silverUsd * tolaFactor),
          ...(isPakistan
            ? {
                pkrPerTola: silverPkrPerTola,
                pkrConvertedFromUsd: silverPkrPerTola !== null,
                usdConvertedFromPkr: false,
              }
            : {}),
          previous: silverPrev.previous !== null ? { usdPerOunce: silverPrev.previous, fetchedAt: null } : null,
          change: silverPrev.change, changePct: silverPrev.changePct,
          changeBasis: silverPrev.previous !== null ? "usdPerOunce" : null,
          ...(!isPakistan && localCurrency ? { localPerOunce: round2(silverUsd * localCurrency.rateVsUsd), localCode: localCurrency.code, localConvertedFromUsd: true } : {}),
          source: silver.source,
          effectiveDate: silver.effectiveDate ?? (silver.value as Record<string, unknown>).updatedAt ?? null,
          fetchedAt: silver.fetchedAt ?? null,
          stale: silver.stale === true,
          fetchFailed: silver.fetchFailed === true,
        }
      : { available: false, reason: silver.message ?? "The live silver price could not be reached right now." };

    const oilUsd = oil.ok && oil.value && typeof (oil.value as Record<string, unknown>).priceUsdPerBarrel === "number"
      ? (oil.value as Record<string, unknown>).priceUsdPerBarrel as number : null;
    const oilRow: Record<string, unknown> = oil.ok && oilUsd !== null
      ? {
          available: true,
          usdPerBarrel: round2(oilUsd),
          ...(isPakistan
            ? { pkrPerBarrel: dollarRate !== null ? round2(oilUsd * dollarRate) : null, pkrConvertedFromUsd: dollarRate !== null }
            : {}),
          benchmark: (oil.value as Record<string, unknown>).benchmark ?? null,
          contractMonth: (oil.value as Record<string, unknown>).contractMonth ?? null,
          previous: oilPrev.previous !== null ? { usdPerBarrel: oilPrev.previous, fetchedAt: null } : null,
          change: oilPrev.change, changePct: oilPrev.changePct,
          changeBasis: "usdPerBarrel",
          ...(!isPakistan && localCurrency ? { localPerBarrel: round2(oilUsd * localCurrency.rateVsUsd), localCode: localCurrency.code, localConvertedFromUsd: true } : {}),
          source: oil.source,
          effectiveDate: oil.effectiveDate ?? (oil.value as Record<string, unknown>).updatedAt ?? null,
          fetchedAt: oil.fetchedAt ?? null,
          stale: oil.stale === true,
          fetchFailed: oil.fetchFailed === true,
        }
      : { available: false, reason: oil.message ?? "The live oil price could not be reached right now." };

    const coinsOut: Record<string, Record<string, unknown>> = {};
    for (const c of boardCoins) {
      const row = c as CoinRow & { pkr?: number };
      if (isPakistan) {
        coinsOut[row.symbol] = {
          ...row,
          source: "coinmarketcap",
          fetchedAt: crypto.fetchedAt ?? null,
          stale: crypto.ok ? crypto.stale === true : true,
        };
      } else {
        const { pkr: _pkr, ...rest } = row;
        const prev = rest.previous ? { usd: rest.previous.usd, fetchedAt: rest.previous.fetchedAt } : null;
        coinsOut[row.symbol] = {
          ...rest,
          previous: prev,
          ...(localCurrency && typeof rest.usd === "number"
            ? { local: round2(rest.usd * localCurrency.rateVsUsd), localCode: localCurrency.code, localConvertedFromUsd: true }
            : {}),
          source: "coinmarketcap",
          fetchedAt: crypto.fetchedAt ?? null,
          stale: crypto.ok ? crypto.stale === true : true,
        };
      }
    }
    // A coin in the cache but outside the five board coins never
    // appears; a board coin with no cached value is honestly
    // unavailable (same rule as the Node board).
    for (const symbol of BOARD_COINS) {
      if (!coinsOut[symbol]) {
        coinsOut[symbol] = {
          available: false, symbol,
          reason: crypto.ok ? `No price for ${symbol} in the crypto cache yet.` : (crypto.message ?? "Crypto live prices are unavailable right now."),
          previous: null, change: null, changePct: null, percentChange24h: null,
        };
      }
    }

    const dollarOut = dollar.ok
      ? (isPakistan
        ? { available: true, rate: (dollar.value as Record<string, unknown>).rate, currency: "PKR", date: (dollar.value as Record<string, unknown>).date, source: dollar.source, fetchedAt: dollar.fetchedAt ?? null, stale: dollar.stale === true, fetchFailed: dollar.fetchFailed === true }
        : (localCurrency
          ? { available: true, rate: localCurrency.rateVsUsd, currency: localCurrency.code, date: (dollar.value as Record<string, unknown>).date, source: dollar.source ?? localCurrency.source, fetchedAt: dollar.fetchedAt ?? null, stale: dollar.stale === true, fetchFailed: dollar.fetchFailed === true }
          : { available: false, reason: "Prices are shown in USD for your location, so no dollar conversion rate applies." }))
      : { available: false, reason: dollar.message ?? "The live dollar rate could not be reached right now." };

    const fetchedAts = [fuel?.fetchedAt, gold?.fetchedAt, dollar?.fetchedAt, silver?.fetchedAt, oil?.fetchedAt, crypto.fetchedAt]
      .filter((t): t is number => typeof t === "number" && Number.isFinite(t));

    return json(200, {
      ok: true,
      locationCountry: country,
      locationName: countryNameForCode(country),
      isPakistan,
      localCurrency,
      generatedAt: now,
      lastUpdated: fetchedAts.length ? Math.max(...fetchedAts) : null,
      fuelNote: isPakistan ? null : "Fuel prices are Pakistan-only — this board shows petrol and diesel only for users in Pakistan.",
      locationNote: country ? null : "Your country is not set — set it in your profile to see the prices for your location (fuel prices are Pakistan-only).",
      values: {
        petrol: isPakistan ? fuelRowFor("petrol", "Petrol") : null,
        diesel: isPakistan ? fuelRowFor("diesel", "Diesel") : null,
        gold: goldRow,
        silver: silverRow,
        oil: oilRow,
        coins: coinsOut,
        dollarRate: dollarOut,
      },
      disclaimer: FINANCIAL_DISCLAIMER,
    });
  } catch (e) {
    return errorResponse(e);
  }
}

