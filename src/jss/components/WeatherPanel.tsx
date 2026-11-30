// @ts-nocheck
/**
 * Weather panel — L4 Weather ON (Big round, 18 Nov 2026; backlog §L L4).
 *
 *   GET /api/v1/weather?city=Karachi -> current conditions (Open-Meteo,
 *   no key). Default city Karachi; the client can type any city.
 *
 * The weather already existed server-side (info.js getWeather, used by
 * the briefing); this panel surfaces it clearly in the Client Panel.
 */
import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../modules/config';
import { BACKEND_UNAVAILABLE, authHeaders, readBody, type SectionProps } from './_shared/SectionKit';

export interface WeatherPanelProps extends SectionProps {}

export function WeatherPanel({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: WeatherPanelProps) {
  void userEmail; // Identity comes from the signed-in session server-side.
  const [city, setCity] = useState('Karachi');
  const [weather, setWeather] = useState<any>(null);
  const [loading, setLoading] = useState(!skipInitialLoad);
  const [error, setError] = useState<string | null>(null);

  const loadWeather = useCallback(async (cityName: string) => {
    const doFetch = fetchFn ?? fetch;
    setLoading(true);
    setError(null);
    try {
      const res = await doFetch(`${baseUrl}/weather?city=${encodeURIComponent(cityName)}`, { headers: authHeaders(csrfToken, 'GET') });
      const body = await readBody(res);
      if (!res.ok || body?.ok === false) {
        setError(body?.error?.message ?? body?.message ?? `Weather load nahi ho saka (server answered ${res.status}).`);
        setWeather(null);
      } else {
        setWeather(body);
      }
    } catch {
      setError(BACKEND_UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, csrfToken, fetchFn]);

  useEffect(() => {
    if (!skipInitialLoad) void loadWeather('Karachi');
  }, [loadWeather, skipInitialLoad]);

  return (
    <section className="panel weather-panel" aria-label="Weather">
      <h2>Mausam (Weather)</h2>
      <p className="hint-text">Live conditions — Open-Meteo se.</p>
      <div className="row">
        <input
          type="text"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          placeholder="City — jaisay Karachi, Lahore, Islamabad"
          aria-label="City"
        />
        <button className="btn" onClick={() => void loadWeather(city.trim() || 'Karachi')} disabled={loading}>
          {loading ? 'Loading…' : 'Dekhain'}
        </button>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {weather && (
        <div className="weather-now">
          <p className="weather-temp">{weather.temperatureC}°C — {weather.condition}</p>
          <p>{weather.city}{weather.country ? `, ${weather.country}` : ''}</p>
          <p>
            {weather.feelsLikeC !== null && weather.feelsLikeC !== undefined ? `Feels like ${weather.feelsLikeC}°C. ` : ''}
            {weather.humidityPct !== null && weather.humidityPct !== undefined ? `Humidity ${weather.humidityPct}%. ` : ''}
            {weather.windKmh !== null && weather.windKmh !== undefined ? `Hawa ${weather.windKmh} km/h.` : ''}
          </p>
          <p className="hint-text">Source: {weather.source ?? 'Open-Meteo'}{weather.time ? ` — ${weather.time}` : ''}</p>
        </div>
      )}
    </section>
  );
}

export default WeatherPanel;
