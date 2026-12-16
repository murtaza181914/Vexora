import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  CloudSun,
  Coins,
  Compass,
  ExternalLink,
  Globe,
  MapPin,
  Newspaper,
  Orbit,
  RefreshCw,
  Search,
  Sparkles,
  Volume2,
  Wind,
} from 'lucide-react';

type LiveTab = 'all' | 'weather' | 'markets' | 'news' | 'earth-orbit' | 'wiki';

interface LiveCryptoAsset {
  id: string;
  symbol: string;
  name: string;
  priceUsd: number;
  change24h: number | null;
}

interface LiveFxRate {
  currency: string;
  rateFromUsd: number;
}

interface LiveNewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  publishedAt: string;
  score?: number;
  summary?: string;
}

interface LiveEarthquakeItem {
  id: string;
  magnitude: number;
  place: string;
  time: string;
  depthKm: number | null;
  url: string;
}

interface LiveIssTelemetry {
  latitude: number;
  longitude: number;
  altitudeKm: number | null;
  velocityKmh: number | null;
  visibility: string | null;
  timestamp: string;
}

interface LiveWebOverview {
  fetchedAt: string;
  crypto: LiveCryptoAsset[];
  fxBase: string;
  fxDate: string | null;
  fxRates: LiveFxRate[];
  techNews: LiveNewsItem[];
  spaceNews: LiveNewsItem[];
  earthquakes: LiveEarthquakeItem[];
  iss: LiveIssTelemetry | null;
  feedErrors: string[];
}

interface LiveWeatherPayload {
  locationName: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  observedAt: string;
  temperatureC: number;
  apparentTemperatureC: number;
  humidityPercent: number;
  windSpeedKmh: number;
  condition: string;
  usAqi: number | null;
  pm25: number | null;
  pm10: number | null;
  hourlyOutlook: Array<{ time: string; tempC: number }>;
}

interface LiveWikiItem {
  title: string;
  description: string;
  extract: string;
  url: string;
  thumbnailUrl?: string;
}

interface LiveWikiPayload {
  query: string;
  fetchedAt: string;
  items: LiveWikiItem[];
}

interface LiveWebHubProps {
  onAskVexora: (prompt: string) => void;
  onSpeak: (text: string, id: string) => void;
}

const QUICK_CITIES = ['New York', 'London', 'Tokyo', 'Dubai', 'Mumbai'];

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${Math.round(diffHours / 24)}d ago`;
}

function describeAqi(aqi: number | null): string {
  if (aqi === null) return 'Unavailable';
  if (aqi <= 50) return `${aqi} (Good)`;
  if (aqi <= 100) return `${aqi} (Moderate)`;
  if (aqi <= 150) return `${aqi} (Sensitive)`;
  return `${aqi} (Unhealthy)`;
}

export const LiveWebHub: React.FC<LiveWebHubProps> = ({ onAskVexora, onSpeak }) => {
  const [activeTab, setActiveTab] = useState<LiveTab>('all');
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [overview, setOverview] = useState<LiveWebOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [cityInput, setCityInput] = useState('New York');
  const [weather, setWeather] = useState<LiveWeatherPayload | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(true);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const [usdAmount, setUsdAmount] = useState('100');

  const [wikiInput, setWikiInput] = useState('');
  const [wikiData, setWikiData] = useState<LiveWikiPayload | null>(null);
  const [wikiLoading, setWikiLoading] = useState(true);
  const [wikiError, setWikiError] = useState<string | null>(null);

  const loadOverview = useCallback(async (forceRefresh = false) => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const res = await fetch(`/api/live-web/overview${forceRefresh ? '?refresh=1' : ''}`);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || `Failed (${res.status})`);
      }
      const data = (await res.json()) as LiveWebOverview;
      setOverview(data);
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Unable to load live feeds.');
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadWeather = useCallback(
    async (opts: { city?: string; lat?: number; lon?: number; forceRefresh?: boolean }) => {
      setWeatherLoading(true);
      setWeatherError(null);
      try {
        const qs = new URLSearchParams();
        if (typeof opts.lat === 'number' && typeof opts.lon === 'number') {
          qs.set('lat', String(opts.lat));
          qs.set('lon', String(opts.lon));
        } else {
          qs.set('city', opts.city || 'New York');
        }
        if (opts.forceRefresh) qs.set('refresh', '1');

        const res = await fetch(`/api/live-web/weather?${qs.toString()}`);
        const data = (await res.json().catch(() => ({}))) as LiveWeatherPayload & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Weather unavailable (${res.status})`);
        }
        setWeather(data);
      } catch (err) {
        setWeatherError(err instanceof Error ? err.message : 'Unable to fetch live weather.');
      } finally {
        setWeatherLoading(false);
      }
    },
    []
  );

  const loadWiki = useCallback(async (query: string, forceRefresh = false) => {
    setWikiLoading(true);
    setWikiError(null);
    try {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set('q', query.trim());
      if (forceRefresh) qs.set('refresh', '1');
      const res = await fetch(`/api/live-web/wiki?${qs.toString()}`);
      const data = (await res.json().catch(() => ({}))) as LiveWikiPayload & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Wikipedia unavailable (${res.status})`);
      }
      setWikiData(data);
    } catch (err) {
      setWikiError(err instanceof Error ? err.message : 'Unable to fetch Wikipedia feed.');
    } finally {
      setWikiLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(false);
    void loadWeather({ city: 'New York' });
    void loadWiki('');
  }, [loadOverview, loadWeather, loadWiki]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadOverview(true);
      }
    }, 30_000);
    return () => window.clearInterval(id);
  }, [autoRefresh, loadOverview]);

  const parsedUsd = useMemo(() => {
    const num = Number(usdAmount);
    return Number.isFinite(num) && num >= 0 ? num : 100;
  }, [usdAmount]);

  const tabs: Array<{ id: LiveTab; label: string }> = [
    { id: 'all', label: 'All Live Feeds' },
    { id: 'weather', label: 'Weather & Air' },
    { id: 'markets', label: 'Crypto & FX' },
    { id: 'news', label: 'Tech & Space News' },
    { id: 'earth-orbit', label: 'Earth & ISS Orbit' },
    { id: 'wiki', label: 'Wikipedia Live' },
  ];

  const showWeather = activeTab === 'all' || activeTab === 'weather';
  const showMarkets = activeTab === 'all' || activeTab === 'markets';
  const showNews = activeTab === 'all' || activeTab === 'news';
  const showEarthOrbit = activeTab === 'all' || activeTab === 'earth-orbit';
  const showWiki = activeTab === 'all' || activeTab === 'wiki';

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setWeatherError('Geolocation is not supported in this browser.');
      return;
    }
    setWeatherLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void loadWeather({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          forceRefresh: true,
        });
      },
      () => {
        setWeatherLoading(false);
        setWeatherError('Location permission denied. Search any city name instead.');
      },
      { timeout: 6000 }
    );
  };

  const lastUpdatedText = overview?.fetchedAt
    ? new Date(overview.fetchedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'Loading';

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
      {/* Header & Controls */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              Live Web Pulse
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Real-time data streams from free public web APIs with zero extra API keys required.
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 pt-0.5">
              <span>Last synced {lastUpdatedText}</span>
              <span aria-hidden="true">·</span>
              <span>Open-Meteo, CoinGecko, Frankfurter, Hacker News, Spaceflight, USGS, ISS, Wikipedia</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                autoRefresh
                  ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>{autoRefresh ? 'Auto-Refresh: 30s' : 'Auto-Refresh: Off'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void loadOverview(true);
                void loadWeather({ city: weather?.locationName || cityInput, forceRefresh: true });
                void loadWiki(wikiInput, true);
              }}
              disabled={overviewLoading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${overviewLoading ? 'animate-spin' : ''}`} />
              <span>Refresh All</span>
            </button>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Live Web feed categories"
          className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-900/80 p-1"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white dark:bg-[#0B1224] text-cyan-600 dark:text-cyan-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {overviewError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
            {overviewError}
          </div>
        )}
      </div>

      {/* Weather & Air Quality (Open-Meteo) */}
      {showWeather && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CloudSun className="h-5 w-5 text-cyan-500" />
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Live Weather &amp; Air Quality
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {weather && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onSpeak(
                        `Live weather in ${weather.locationName}: ${weather.temperatureC} degrees Celsius, ${weather.condition}, humidity ${weather.humidityPercent} percent, wind ${weather.windSpeedKmh} kilometers per hour.`,
                        'live-weather-tts'
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-cyan-500/50"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    <span>Read Aloud</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onAskVexora(
                        `Give me practical clothing, travel, and outdoor recommendations based on these live conditions in ${weather.locationName}${weather.country ? `, ${weather.country}` : ''}: ${weather.temperatureC}°C (feels like ${weather.apparentTemperatureC}°C), ${weather.condition}, humidity ${weather.humidityPercent}%, wind ${weather.windSpeedKmh} km/h, US AQI ${weather.usAqi ?? 'unavailable'}.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Ask VEXORA</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadWeather({ city: cityInput, forceRefresh: true });
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={cityInput}
                onChange={(e) => setCityInput(e.target.value)}
                placeholder="Search any city worldwide (e.g., Tokyo, London, Paris)"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={weatherLoading}
              className="rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
            >
              {weatherLoading ? 'Loading...' : 'Check City'}
            </button>
            <button
              type="button"
              onClick={handleUseMyLocation}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-cyan-500/50"
            >
              <MapPin className="h-3.5 w-3.5 text-cyan-500" />
              <span>Use My Location</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_CITIES.map((city) => (
              <button
                key={city}
                type="button"
                onClick={() => {
                  setCityInput(city);
                  void loadWeather({ city, forceRefresh: true });
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/60 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-cyan-500/50 hover:text-cyan-600 dark:hover:text-cyan-300"
              >
                {city}
              </button>
            ))}
          </div>

          {weatherError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
              {weatherError}
            </div>
          )}

          {weather && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="md:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-2">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  <span>{weather.locationName}</span>
                  {weather.country ? (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>{weather.country}</span>
                    </>
                  ) : null}
                  <span aria-hidden="true"> · </span>
                  <span>{weather.timezone}</span>
                </div>
                <div className="flex items-baseline gap-3">
                  <span className="font-display text-4xl font-bold text-slate-900 dark:text-white">
                    {weather.temperatureC}°C
                  </span>
                  <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                    {weather.condition}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Feels like {weather.apparentTemperatureC}°C · Humidity {weather.humidityPercent}% · Wind{' '}
                  {weather.windSpeedKmh} km/h
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <Wind className="h-3.5 w-3.5 text-cyan-500" />
                  <span>Air Quality (US AQI)</span>
                </div>
                <p className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  {describeAqi(weather.usAqi)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  PM2.5: {weather.pm25 ?? '—'} µg/m³ · PM10: {weather.pm10 ?? '—'} µg/m³
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-2">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Next Hours Outlook
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {weather.hourlyOutlook.slice(0, 6).map((slot) => (
                    <div key={slot.time} className="text-xs">
                      <span className="block text-slate-500 dark:text-slate-400">{slot.time}</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {slot.tempC}°C
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Live Crypto & Foreign Exchange (CoinGecko + Frankfurter ECB) */}
      {showMarkets && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Coins className="h-5 w-5 text-cyan-500" />
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Live Crypto Prices (USD)
                </h2>
              </div>
              {overview && overview.crypto.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onAskVexora(
                      `Analyze today's live crypto market snapshot: ${overview.crypto
                        .map(
                          (c) =>
                            `${c.name} (${c.symbol}): $${c.priceUsd.toLocaleString()} (${
                              c.change24h !== null ? `${c.change24h}% 24h` : 'n/a'
                            })`
                        )
                        .join(', ')}. Keep it concise and factual.`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Ask VEXORA</span>
                </button>
              )}
            </div>

            {overview?.crypto.length ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {overview.crypto.map((coin) => {
                  const positive = (coin.change24h ?? 0) >= 0;
                  return (
                    <div key={coin.id} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {coin.name}
                        </span>
                        <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                          {coin.symbol}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">
                          ${coin.priceUsd.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                        </span>
                        {coin.change24h !== null && (
                          <span
                            className={`ml-3 text-xs font-semibold ${
                              positive
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {positive ? '+' : ''}
                            {coin.change24h}%
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {overviewLoading ? 'Fetching live prices...' : 'Live crypto feed temporarily unavailable.'}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="h-5 w-5 text-cyan-500" />
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Live Currency Exchange (USD)
                </h2>
              </div>
              {overview?.fxDate && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  ECB Rate Date: {overview.fxDate}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="live-usd-amount"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap"
              >
                Convert USD:
              </label>
              <input
                id="live-usd-amount"
                type="number"
                min="0"
                step="any"
                value={usdAmount}
                onChange={(e) => setUsdAmount(e.target.value)}
                className="w-36 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-sm font-mono text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>

            {overview?.fxRates.length ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {overview.fxRates.map((fx) => (
                  <div
                    key={fx.currency}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3"
                  >
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {fx.currency} · 1 USD = {fx.rateFromUsd.toFixed(3)}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-white">
                      {(parsedUsd * fx.rateFromUsd).toLocaleString(undefined, {
                        maximumFractionDigits: 2,
                      })}{' '}
                      {fx.currency}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {overviewLoading ? 'Loading exchange rates...' : 'FX feed temporarily unavailable.'}
              </p>
            )}
          </div>
        </section>
      )}

      {/* Live Tech & Space News */}
      {showNews && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Newspaper className="h-5 w-5 text-cyan-500" />
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Live Tech Headlines
              </h2>
            </div>

            {overview?.techNews.length ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {overview.techNews.map((item) => (
                  <div key={item.id} className="py-3 space-y-1.5">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-start gap-1.5 text-sm font-semibold text-slate-900 dark:text-white hover:text-cyan-600 dark:hover:text-cyan-400"
                    >
                      <span>{item.title}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 mt-1 opacity-70" />
                    </a>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        {item.source} · {formatRelativeTime(item.publishedAt)}
                        {typeof item.score === 'number' ? ` · ${item.score} points` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onAskVexora(
                            `Explain this tech story and why it matters: "${item.title}" (${item.url})`
                          )
                        }
                        className="font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
                      >
                        Ask VEXORA &rarr;
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {overviewLoading ? 'Loading live tech news...' : 'Tech news temporarily unavailable.'}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Orbit className="h-5 w-5 text-cyan-500" />
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Live Space &amp; Science News
              </h2>
            </div>

            {overview?.spaceNews.length ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {overview.spaceNews.map((item) => (
                  <div key={item.id} className="py-3 space-y-1.5">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-start gap-1.5 text-sm font-semibold text-slate-900 dark:text-white hover:text-cyan-600 dark:hover:text-cyan-400"
                    >
                      <span>{item.title}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 mt-1 opacity-70" />
                    </a>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        {item.source} · {formatRelativeTime(item.publishedAt)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onAskVexora(
                            `Summarize this space news story: "${item.title}" (${item.url})`
                          )
                        }
                        className="font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
                      >
                        Ask VEXORA &rarr;
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {overviewLoading ? 'Loading live space news...' : 'Space news temporarily unavailable.'}
              </p>
            )}
          </div>
        </section>
      )}

      {/* Earth & ISS Orbit (USGS Earthquakes + WhereTheISS) */}
      {showEarthOrbit && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Compass className="h-5 w-5 text-cyan-500" />
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  ISS Live Orbital Telemetry
                </h2>
              </div>
              {overview?.iss && (
                <button
                  type="button"
                  onClick={() =>
                    onAskVexora(
                      `The International Space Station is currently at latitude ${overview.iss!.latitude}, longitude ${overview.iss!.longitude}. Where on Earth is that above right now?`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/20"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Locate Over Earth</span>
                </button>
              )}
            </div>

            {overview?.iss ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Latitude</p>
                  <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-white">
                    {overview.iss.latitude}°
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Longitude</p>
                  <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-white">
                    {overview.iss.longitude}°
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {overview.iss.velocityKmh !== null ? 'Orbital Velocity' : 'Telemetry Fix'}
                  </p>
                  <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-white">
                    {overview.iss.velocityKmh !== null
                      ? `${overview.iss.velocityKmh.toLocaleString()} km/h`
                      : formatRelativeTime(overview.iss.timestamp)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Ground Map</p>
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${overview.iss.latitude}&mlon=${overview.iss.longitude}#map=4/${overview.iss.latitude}/${overview.iss.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
                  >
                    <span>View Position</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {overviewLoading ? 'Tracking ISS orbit...' : 'ISS feed temporarily unavailable.'}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-cyan-500" />
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Global Earthquakes (USGS M2.5+)
              </h2>
            </div>

            {overview?.earthquakes.length ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {overview.earthquakes.map((q) => (
                  <div key={q.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <a
                        href={q.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-slate-900 dark:text-white hover:text-cyan-600 dark:hover:text-cyan-400 truncate block"
                      >
                        {q.place}
                      </a>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {formatRelativeTime(q.time)}
                        {q.depthKm !== null ? ` · Depth ${q.depthKm} km` : ''}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold text-amber-600 dark:text-amber-400 shrink-0">
                      M {q.magnitude}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {overviewLoading ? 'Loading USGS seismic feed...' : 'USGS seismic feed temporarily unavailable.'}
              </p>
            )}
          </div>
        </section>
      )}

      {/* Wikipedia Live Knowledge Search */}
      {showWiki && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-cyan-500" />
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {wikiData?.query ? `Wikipedia Live: "${wikiData.query}"` : 'Trending Today on Wikipedia'}
              </h2>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadWiki(wikiInput, true);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={wikiInput}
                onChange={(e) => setWikiInput(e.target.value)}
                placeholder="Search Wikipedia live (leave empty for today's top articles)"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={wikiLoading}
              className="rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
            >
              {wikiLoading ? 'Searching...' : 'Search Wikipedia'}
            </button>
          </form>

          {wikiError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-300">
              {wikiError}
            </div>
          )}

          {wikiData?.items.length ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {wikiData.items.map((item) => (
                <div
                  key={item.url}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 font-display text-base font-semibold text-slate-900 dark:text-white hover:text-cyan-600 dark:hover:text-cyan-400"
                    >
                      <span>{item.title}</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    </a>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{item.description}</p>
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {item.extract}
                    </p>
                  </div>
                  <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => onSpeak(`${item.title}. ${item.extract}`, `wiki-${item.title}`)}
                      className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white"
                    >
                      Read Aloud
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onAskVexora(
                          `Give me a clear, structured deep dive on "${item.title}" based on current knowledge (${item.url}).`
                        )
                      }
                      className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
                    >
                      Ask VEXORA &rarr;
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            !wikiLoading && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No Wikipedia summaries matched that query.
              </p>
            )
          )}
        </section>
      )}
    </div>
  );
};
