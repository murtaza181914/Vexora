import type { Express, Request, Response } from 'express';
import type { GroundingSource } from './src/types/vexora.ts';
import {
  detectRealTimeChatIntent,
  type FxConversionQuery,
} from './src/utils/vexoraLogic.ts';

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const OVERVIEW_CACHE_TTL_MS = 30_000;
const WEATHER_CACHE_TTL_MS = 60_000;
const WIKI_CACHE_TTL_MS = 60_000;
const FX_ALL_CACHE_TTL_MS = 60_000;
const NEWS_CACHE_TTL_MS = 45_000;

let overviewCache: CacheEntry<LiveWebOverview> | null = null;
let fxAllCache: CacheEntry<{ date: string; rates: Record<string, number> }> | null = null;
const weatherCache = new Map<string, CacheEntry<LiveWeatherPayload>>();
const wikiCache = new Map<string, CacheEntry<LiveWikiPayload>>();
const newsCache = new Map<string, CacheEntry<LiveNewsItem[]>>();

export interface LiveCryptoAsset {
  id: string;
  symbol: string;
  name: string;
  priceUsd: number;
  change24h: number | null;
}

export interface LiveFxRate {
  currency: string;
  rateFromUsd: number;
}

export interface LiveNewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  publishedAt: string;
  score?: number;
  summary?: string;
}

export interface LiveEarthquakeItem {
  id: string;
  magnitude: number;
  place: string;
  time: string;
  depthKm: number | null;
  url: string;
}

export interface LiveIssTelemetry {
  latitude: number;
  longitude: number;
  altitudeKm: number | null;
  velocityKmh: number | null;
  visibility: string | null;
  timestamp: string;
}

export interface LiveWebOverview {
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

export interface LiveWeatherDailyOutlook {
  date: string;
  condition: string;
  tempMaxC: number;
  tempMinC: number;
  precipProbPercent: number | null;
}

export interface LiveWeatherPayload {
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
  dailyOutlook: LiveWeatherDailyOutlook[];
}

export interface LiveWikiItem {
  title: string;
  description: string;
  extract: string;
  structuredFacts?: string;
  url: string;
  thumbnailUrl?: string;
}

export interface LiveWikiPayload {
  query: string;
  fetchedAt: string;
  items: LiveWikiItem[];
}

const REQUEST_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'VEXORA-AI/1.0 (Live-Web-Pulse)',
};

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6500): Promise<T> {
  const res = await fetch(url, {
    headers: REQUEST_HEADERS,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
  }
  return (await res.json()) as T;
}

async function fetchTextWithTimeout(url: string, timeoutMs = 6500): Promise<string> {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/rss+xml, application/xml, text/xml, text/plain',
      'User-Agent': 'Mozilla/5.0 VEXORA-AI/1.0 (Live-Chat-Grounding)',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
  }
  return res.text();
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRssFeedItems(xml: string, fallbackSource: string, maxItems = 6): LiveNewsItem[] {
  const items: Array<LiveNewsItem & { parsedMs: number }> = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  const scanLimit = Math.min(itemMatches.length, 20);
  for (let i = 0; i < scanLimit; i++) {
    const block = itemMatches[i];
    const titleRaw = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(block)?.[1] || '';
    const linkRaw = /<link\b[^>]*>([\s\S]*?)<\/link>/i.exec(block)?.[1] || '';
    const pubDateRaw = /<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i.exec(block)?.[1] || '';
    const sourceRaw = /<source\b[^>]*>([\s\S]*?)<\/source>/i.exec(block)?.[1] || '';

    const title = decodeXmlEntities(titleRaw);
    const link = decodeXmlEntities(linkRaw);
    const source = decodeXmlEntities(sourceRaw) || fallbackSource;
    const parsedTime = pubDateRaw ? Date.parse(decodeXmlEntities(pubDateRaw)) : NaN;
    const publishedAt = Number.isFinite(parsedTime)
      ? new Date(parsedTime).toISOString()
      : new Date().toISOString();

    if (!title || !/^https?:\/\//i.test(link)) continue;
    items.push({
      id: `rss_${i}_${title.slice(0, 16)}`,
      title,
      url: link,
      source,
      publishedAt,
      parsedMs: Number.isFinite(parsedTime) ? parsedTime : 0,
    });
  }
  return items
    .sort((a, b) => b.parsedMs - a.parsedMs)
    .slice(0, maxItems)
    .map(({ parsedMs: _parsedMs, ...rest }) => rest);
}

async function fetchLiveGeneralNews(
  query?: string,
  recency?: '7d' | '30d',
  region: 'US' | 'IN' = 'US'
): Promise<LiveNewsItem[]> {
  const cleanQuery = (query || '').trim();
  const effectiveQuery =
    cleanQuery && recency && !/\bwhen:\d+[hdmy]\b/i.test(cleanQuery)
      ? `${cleanQuery} when:${recency}`
      : cleanQuery;
  const localeParams =
    region === 'IN' ? 'hl=en-IN&gl=IN&ceid=IN:en' : 'hl=en-US&gl=US&ceid=US:en';
  const cacheKey = `${region}:${(effectiveQuery || '__top_world__').toLowerCase()}`;
  const now = Date.now();
  const cached = newsCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.data;
  }

  let items: LiveNewsItem[] = [];
  try {
    const rssUrl = effectiveQuery
      ? `https://news.google.com/rss/search?q=${encodeURIComponent(effectiveQuery)}&${localeParams}`
      : `https://news.google.com/rss?${localeParams}`;
    const xml = await fetchTextWithTimeout(rssUrl, 6000);
    items = parseRssFeedItems(xml, region === 'IN' ? 'Google News India' : 'Google News', 6);
  } catch {
    // Fall back below
  }

  if (items.length === 0 && cleanQuery && effectiveQuery !== cleanQuery) {
    try {
      const xml = await fetchTextWithTimeout(
        `https://news.google.com/rss/search?q=${encodeURIComponent(cleanQuery)}&${localeParams}`,
        5500
      );
      items = parseRssFeedItems(xml, region === 'IN' ? 'Google News India' : 'Google News', 6);
    } catch {
      // Fall back to BBC World RSS below
    }
  }

  if (items.length === 0) {
    try {
      const bbcXml = await fetchTextWithTimeout('https://feeds.bbci.co.uk/news/world/rss.xml', 5500);
      items = parseRssFeedItems(bbcXml, 'BBC World News', 6);
    } catch {
      // ignore if both RSS endpoints fail
    }
  }

  newsCache.set(cacheKey, { data: items, expiresAt: now + NEWS_CACHE_TTL_MS });
  return items;
}

async function fetchLiveFxAll(): Promise<{ date: string; rates: Record<string, number> }> {
  const now = Date.now();
  if (fxAllCache && now < fxAllCache.expiresAt) {
    return fxAllCache.data;
  }
  try {
    const er = await fetchJsonWithTimeout<{
      result?: string;
      time_last_update_utc?: string;
      rates?: Record<string, number>;
    }>('https://open.er-api.com/v6/latest/USD', 5500);
    if (er.rates && Object.keys(er.rates).length > 10) {
      const data = {
        date: er.time_last_update_utc || new Date().toISOString(),
        rates: er.rates,
      };
      fxAllCache = { data, expiresAt: now + FX_ALL_CACHE_TTL_MS };
      return data;
    }
  } catch {
    // Fallback to Frankfurter ECB rates
  }
  const ecb = await fetchLiveFxRates();
  const rates: Record<string, number> = { USD: 1 };
  for (const r of ecb.rates) {
    rates[r.currency] = r.rateFromUsd;
  }
  const data = { date: ecb.date || new Date().toISOString(), rates };
  fxAllCache = { data, expiresAt: now + FX_ALL_CACHE_TTL_MS };
  return data;
}

async function fetchDynamicCryptoQuote(
  query?: string,
  targetFiat = 'usd',
  amount?: number
): Promise<{ lines: string[]; sourceUrl: string; sourceTitle: string }> {
  const fiatLower = targetFiat.toLowerCase();
  const vs = Array.from(new Set(['usd', 'eur', 'gbp', 'inr', fiatLower])).join(',');
  let coinIds = ['bitcoin', 'ethereum', 'solana', 'binancecoin', 'ripple'];
  let requestedCoinId: string | undefined;

  if (query) {
    const quickAlias: Record<string, string> = {
      btc: 'bitcoin',
      bitcoin: 'bitcoin',
      eth: 'ethereum',
      ethereum: 'ethereum',
      sol: 'solana',
      solana: 'solana',
      bnb: 'binancecoin',
      'binance coin': 'binancecoin',
      xrp: 'ripple',
      ripple: 'ripple',
      doge: 'dogecoin',
      dogecoin: 'dogecoin',
      ada: 'cardano',
      cardano: 'cardano',
      avax: 'avalanche-2',
      avalanche: 'avalanche-2',
      dot: 'polkadot',
      polkadot: 'polkadot',
      link: 'chainlink',
      chainlink: 'chainlink',
      matic: 'matic-network',
      polygon: 'matic-network',
      toncoin: 'the-open-network',
      sui: 'sui',
      ltc: 'litecoin',
      litecoin: 'litecoin',
      trx: 'tron',
      tron: 'tron',
      pepe: 'pepe',
      shiba: 'shiba-inu',
      apt: 'aptos',
      aptos: 'aptos',
      arbitrum: 'arbitrum',
    };
    const mapped = quickAlias[query.toLowerCase()];
    if (mapped) {
      requestedCoinId = mapped;
      coinIds = Array.from(new Set([mapped, ...coinIds]));
    } else {
      try {
        const search = await fetchJsonWithTimeout<{
          coins?: Array<{ id: string; name: string; symbol: string }>;
        }>(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(query)}`, 4500);
        const topId = search.coins?.[0]?.id;
        if (topId) {
          requestedCoinId = topId;
          coinIds = Array.from(new Set([topId, ...coinIds]));
        }
      } catch {
        // continue with default ids
      }
    }
  }

  let prices: Record<string, Record<string, number>> = {};
  try {
    prices = await fetchJsonWithTimeout<Record<string, Record<string, number>>>(
      `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(
        coinIds.slice(0, 6).join(',')
      )}&vs_currencies=${encodeURIComponent(vs)}&include_24hr_change=true`,
      5500
    );
  } catch {
    // Fallback to CoinCap + FX rates if CoinGecko is temporarily unavailable
    const [capList, fx] = await Promise.allSettled([fetchLiveCrypto(), fetchLiveFxAll()]);
    const capItems = capList.status === 'fulfilled' ? capList.value : [];
    const fxRates = fx.status === 'fulfilled' ? fx.value.rates : {};
    const fiatRate =
      fiatLower !== 'usd' && typeof fxRates[fiatLower.toUpperCase()] === 'number'
        ? fxRates[fiatLower.toUpperCase()]
        : undefined;
    for (const item of capItems) {
      const normalizedId = item.id === 'binance-coin' ? 'binancecoin' : item.id === 'xrp' ? 'ripple' : item.id;
      const entry: Record<string, number> = { usd: item.priceUsd };
      if (item.change24h !== null) entry.usd_24h_change = item.change24h;
      if (fiatRate) entry[fiatLower] = Number((item.priceUsd * fiatRate).toFixed(4));
      prices[normalizedId] = entry;
    }
  }

  const targetUpper = targetFiat.toUpperCase();
  const lines: string[] = [];

  if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0) {
    const primaryId = requestedCoinId || coinIds[0];
    const primaryRow = prices[primaryId];
    if (primaryRow && typeof primaryRow.usd === 'number') {
      const usdTotal = primaryRow.usd * amount;
      const targetUnit = typeof primaryRow[fiatLower] === 'number' ? primaryRow[fiatLower] : undefined;
      const targetStr =
        fiatLower !== 'usd' && typeof targetUnit === 'number'
          ? ` | ${(targetUnit * amount).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${targetUpper}`
          : '';
      lines.push(
        `- EXACT COMPUTED VALUE: ${amount} ${primaryId.toUpperCase()} = $${usdTotal.toLocaleString(
          undefined,
          { maximumFractionDigits: 2 }
        )} USD${targetStr}`
      );
    }
  }

  for (const id of coinIds.slice(0, 6)) {
    const row = prices[id];
    if (!row || typeof row.usd !== 'number') continue;
    const chg =
      typeof row.usd_24h_change === 'number'
        ? `${row.usd_24h_change >= 0 ? '+' : ''}${row.usd_24h_change.toFixed(2)}%`
        : 'n/a';
    const targetVal =
      fiatLower !== 'usd' && typeof row[fiatLower] === 'number'
        ? ` | ${row[fiatLower].toLocaleString()} ${targetUpper}`
        : '';
    lines.push(
      `- ${id.toUpperCase()}: $${row.usd.toLocaleString()} USD${targetVal} (24h: ${chg})`
    );
  }

  return {
    lines,
    sourceUrl: `https://www.coingecko.com/${query ? `en/coins/${coinIds[0]}` : ''}`,
    sourceTitle: 'CoinGecko Live Crypto Prices',
  };
}

async function fetchLiveMarketQuote(query: string): Promise<{
  symbol: string;
  name: string;
  currency: string;
  exchange: string;
  price: number;
  previousClose: number | null;
  change: number | null;
  changePercent: number | null;
  marketTime: string;
  url: string;
} | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;

  let resolvedSymbol = trimmed;
  let resolvedName = trimmed;
  const looksLikeTicker = /^(\^[A-Z0-9]+|[A-Z]{1,6}(?:\.[A-Z]{1,3})?|[A-Z]{2}=F)$/.test(trimmed);

  if (!looksLikeTicker) {
    const search = await fetchJsonWithTimeout<{
      quotes?: Array<{
        symbol?: string;
        shortname?: string;
        longname?: string;
        quoteType?: string;
      }>;
    }>(
      `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
        trimmed
      )}&quotesCount=6&newsCount=0`,
      5000
    );
    const preferred =
      search.quotes?.find(
        (q) =>
          q.symbol &&
          (q.quoteType === 'EQUITY' || q.quoteType === 'ETF' || q.quoteType === 'INDEX' || q.quoteType === 'FUTURE')
      ) || search.quotes?.find((q) => q.symbol);
    if (!preferred?.symbol) return null;
    resolvedSymbol = preferred.symbol;
    resolvedName = preferred.longname || preferred.shortname || resolvedSymbol;
  }

  const chart = await fetchJsonWithTimeout<{
    chart?: {
      result?: Array<{
        meta?: {
          symbol?: string;
          shortName?: string;
          longName?: string;
          currency?: string;
          fullExchangeName?: string;
          exchangeName?: string;
          regularMarketPrice?: number;
          chartPreviousClose?: number;
          regularMarketTime?: number;
        };
      }>;
    };
  }>(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      resolvedSymbol
    )}?interval=1d&range=1d`,
    5500
  );

  const meta = chart.chart?.result?.[0]?.meta;
  if (!meta || typeof meta.regularMarketPrice !== 'number') return null;

  const price = meta.regularMarketPrice;
  const prev = typeof meta.chartPreviousClose === 'number' ? meta.chartPreviousClose : null;
  const change = prev !== null ? Number((price - prev).toFixed(2)) : null;
  const changePercent =
    prev !== null && prev !== 0 ? Number((((price - prev) / prev) * 100).toFixed(2)) : null;

  return {
    symbol: meta.symbol || resolvedSymbol,
    name: meta.longName || meta.shortName || resolvedName,
    currency: meta.currency || 'USD',
    exchange: meta.fullExchangeName || meta.exchangeName || 'Market',
    price,
    previousClose: prev,
    change,
    changePercent,
    marketTime: meta.regularMarketTime
      ? new Date(meta.regularMarketTime * 1000).toISOString()
      : new Date().toISOString(),
    url: `https://finance.yahoo.com/quote/${encodeURIComponent(meta.symbol || resolvedSymbol)}`,
  };
}

function formatZonedTimeLine(date: Date, timeZone: string, label: string): string | null {
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZoneName: 'short',
    }).format(date);
    return `- ${label} (${timeZone}): ${formatted}`;
  } catch {
    return null;
  }
}

async function fetchWorldClockSnapshot(options: {
  city?: string;
  clientTimeZone?: string;
  includeIndiaIst?: boolean;
}): Promise<string[]> {
  const now = new Date();
  const lines: string[] = [];
  const utcLine = formatZonedTimeLine(now, 'UTC', 'UTC Standard Time');
  if (utcLine) lines.push(utcLine);

  if (options.clientTimeZone) {
    const localLine = formatZonedTimeLine(now, options.clientTimeZone, 'User Local Time');
    if (localLine) lines.push(localLine);
  }

  if (options.includeIndiaIst && options.clientTimeZone !== 'Asia/Kolkata') {
    const istLine = formatZonedTimeLine(now, 'Asia/Kolkata', 'India Standard Time (IST, UTC+5:30)');
    if (istLine) lines.push(istLine);
  }

  if (options.city) {
    try {
      const geo = await fetchJsonWithTimeout<{
        results?: Array<{
          name: string;
          country?: string;
          latitude: number;
          longitude: number;
          timezone?: string;
        }>;
      }>(
        `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
          options.city
        )}&count=1&language=en&format=json`,
        4500
      );
      const first = geo.results?.[0];
      if (first) {
        if (first.timezone) {
          const cityLine = formatZonedTimeLine(
            now,
            first.timezone,
            `${first.name}${first.country ? `, ${first.country}` : ''}`
          );
          if (cityLine) lines.push(cityLine);
        } else {
          const tData = await fetchJsonWithTimeout<{
            dateTime?: string;
            timeZone?: string;
            dayOfWeek?: string;
          }>(
            `https://timeapi.io/api/Time/current/coordinate?latitude=${first.latitude}&longitude=${first.longitude}`,
            4500
          );
          if (tData.dateTime && tData.timeZone) {
            lines.push(
              `- ${first.name}${first.country ? `, ${first.country}` : ''} (${tData.timeZone}): ${tData.dayOfWeek}, ${tData.dateTime}`
            );
          }
        }
      } else {
        lines.push(
          `- Requested city "${options.city}": Could not match location timezone automatically.`
        );
      }
    } catch {
      // fallback safely to UTC & client time already added
    }
  }

  return lines;
}

function describeWmoWeatherCode(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Rain showers';
  if (code >= 85 && code <= 86) return 'Snow showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Mixed conditions';
}

async function fetchLiveCrypto(): Promise<LiveCryptoAsset[]> {
  try {
    const cg = await fetchJsonWithTimeout<
      Record<string, { usd?: number; usd_24h_change?: number }>
    >(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,binancecoin,ripple&vs_currencies=usd&include_24hr_change=true'
    );
    const catalog: Array<{ id: string; symbol: string; name: string }> = [
      { id: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
      { id: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
      { id: 'solana', symbol: 'SOL', name: 'Solana' },
      { id: 'binancecoin', symbol: 'BNB', name: 'BNB' },
      { id: 'ripple', symbol: 'XRP', name: 'XRP' },
    ];
    const items = catalog
      .map((asset) => {
        const entry = cg[asset.id];
        if (!entry || typeof entry.usd !== 'number') return null;
        return {
          ...asset,
          priceUsd: entry.usd,
          change24h:
            typeof entry.usd_24h_change === 'number'
              ? Number(entry.usd_24h_change.toFixed(2))
              : null,
        };
      })
      .filter((x): x is LiveCryptoAsset => x !== null);
    if (items.length > 0) return items;
  } catch {
    // Fallback to CoinCap if CoinGecko hits a public rate limit
  }

  const coincap = await fetchJsonWithTimeout<{
    data?: Array<{
      id: string;
      symbol: string;
      name: string;
      priceUsd: string;
      changePercent24Hr: string | null;
    }>;
  }>('https://api.coincap.io/v2/assets?ids=bitcoin,ethereum,solana,binance-coin,xrp');

  return (coincap.data || [])
    .map((item) => ({
      id: item.id,
      symbol: item.symbol,
      name: item.name,
      priceUsd: Number(item.priceUsd),
      change24h: item.changePercent24Hr ? Number(Number(item.changePercent24Hr).toFixed(2)) : null,
    }))
    .filter((item) => Number.isFinite(item.priceUsd));
}

async function fetchLiveFxRates(): Promise<{ date: string | null; rates: LiveFxRate[] }> {
  const fx = await fetchJsonWithTimeout<{
    date?: string;
    rates?: Record<string, number>;
  }>('https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,INR,JPY,AED,CAD,AUD');

  const rates = Object.entries(fx.rates || {}).map(([currency, rateFromUsd]) => ({
    currency,
    rateFromUsd: Number(rateFromUsd),
  }));
  return {
    date: fx.date || null,
    rates,
  };
}

async function fetchLiveTechNews(): Promise<LiveNewsItem[]> {
  const ids = await fetchJsonWithTimeout<number[]>(
    'https://hacker-news.firebaseio.com/v0/topstories.json'
  );
  const topIds = (Array.isArray(ids) ? ids : []).slice(0, 8);
  const stories = await Promise.allSettled(
    topIds.map((id) =>
      fetchJsonWithTimeout<{
        id: number;
        title?: string;
        url?: string;
        by?: string;
        score?: number;
        time?: number;
      }>(`https://hacker-news.firebaseio.com/v0/item/${id}.json`, 4500)
    )
  );

  const items: LiveNewsItem[] = [];
  for (const res of stories) {
    if (res.status !== 'fulfilled') continue;
    const s = res.value;
    if (!s?.title) continue;
    items.push({
      id: `hn_${s.id}`,
      title: s.title,
      url: s.url || `https://news.ycombinator.com/item?id=${s.id}`,
      source: s.by ? `Hacker News · ${s.by}` : 'Hacker News',
      publishedAt: s.time ? new Date(s.time * 1000).toISOString() : new Date().toISOString(),
      score: typeof s.score === 'number' ? s.score : undefined,
    });
    if (items.length >= 6) break;
  }
  return items;
}

async function fetchLiveSpaceNews(): Promise<LiveNewsItem[]> {
  const data = await fetchJsonWithTimeout<{
    results?: Array<{
      id: number;
      title: string;
      url: string;
      news_site: string;
      published_at: string;
      summary?: string;
    }>;
  }>('https://api.spaceflightnewsapi.net/v4/articles/?limit=6');

  return (data.results || []).map((a) => ({
    id: `sf_${a.id}`,
    title: a.title,
    url: a.url,
    source: a.news_site || 'Spaceflight News',
    publishedAt: a.published_at,
    summary: a.summary ? a.summary.slice(0, 180) : undefined,
  }));
}

async function fetchLiveEarthquakes(): Promise<LiveEarthquakeItem[]> {
  const geo = await fetchJsonWithTimeout<{
    features?: Array<{
      id: string;
      properties?: {
        mag?: number;
        place?: string;
        time?: number;
        url?: string;
      };
      geometry?: {
        coordinates?: [number, number, number];
      };
    }>;
  }>('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson');

  return (geo.features || [])
    .slice(0, 6)
    .map((f) => {
      const mag = f.properties?.mag;
      if (typeof mag !== 'number') return null;
      const coords = f.geometry?.coordinates;
      return {
        id: f.id,
        magnitude: Number(mag.toFixed(1)),
        place: f.properties?.place || 'Unknown region',
        time: f.properties?.time
          ? new Date(f.properties.time).toISOString()
          : new Date().toISOString(),
        depthKm:
          Array.isArray(coords) && typeof coords[2] === 'number'
            ? Number(coords[2].toFixed(1))
            : null,
        url: f.properties?.url || 'https://earthquake.usgs.gov/',
      };
    })
    .filter((q): q is LiveEarthquakeItem => q !== null);
}

async function fetchLiveIssTelemetry(): Promise<LiveIssTelemetry> {
  try {
    const openNotify = await fetchJsonWithTimeout<{
      iss_position?: { latitude?: string; longitude?: string };
      timestamp?: number;
      message?: string;
    }>('http://api.open-notify.org/iss-now.json', 4500);

    const lat = Number(openNotify.iss_position?.latitude);
    const lon = Number(openNotify.iss_position?.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      return {
        latitude: Number(lat.toFixed(4)),
        longitude: Number(lon.toFixed(4)),
        altitudeKm: null,
        velocityKmh: null,
        visibility: null,
        timestamp: openNotify.timestamp
          ? new Date(openNotify.timestamp * 1000).toISOString()
          : new Date().toISOString(),
      };
    }
  } catch {
    // Fallback to WhereTheISS if available
  }

  const iss = await fetchJsonWithTimeout<{
    latitude: number;
    longitude: number;
    altitude: number;
    velocity: number;
    visibility: string;
    timestamp: number;
  }>('https://api.wheretheiss.at/v1/satellites/25544', 4500);

  return {
    latitude: Number(iss.latitude.toFixed(4)),
    longitude: Number(iss.longitude.toFixed(4)),
    altitudeKm: Number(iss.altitude.toFixed(1)),
    velocityKmh: Math.round(iss.velocity),
    visibility: iss.visibility || null,
    timestamp: iss.timestamp
      ? new Date(iss.timestamp * 1000).toISOString()
      : new Date().toISOString(),
  };
}

async function buildLiveWebOverview(forceRefresh = false): Promise<LiveWebOverview> {
  const now = Date.now();
  if (!forceRefresh && overviewCache && now < overviewCache.expiresAt) {
    return overviewCache.data;
  }

  const [cryptoRes, fxRes, techRes, spaceRes, quakeRes, issRes] = await Promise.allSettled([
    fetchLiveCrypto(),
    fetchLiveFxRates(),
    fetchLiveTechNews(),
    fetchLiveSpaceNews(),
    fetchLiveEarthquakes(),
    fetchLiveIssTelemetry(),
  ]);

  const feedErrors: string[] = [];
  if (cryptoRes.status === 'rejected') feedErrors.push('Crypto prices temporarily unavailable');
  if (fxRes.status === 'rejected') feedErrors.push('FX rates temporarily unavailable');
  if (techRes.status === 'rejected') feedErrors.push('Tech headlines temporarily unavailable');
  if (spaceRes.status === 'rejected') feedErrors.push('Space news temporarily unavailable');
  if (quakeRes.status === 'rejected') feedErrors.push('Earthquake feed temporarily unavailable');
  if (issRes.status === 'rejected') feedErrors.push('ISS telemetry temporarily unavailable');

  const payload: LiveWebOverview = {
    fetchedAt: new Date().toISOString(),
    crypto: cryptoRes.status === 'fulfilled' ? cryptoRes.value : [],
    fxBase: 'USD',
    fxDate: fxRes.status === 'fulfilled' ? fxRes.value.date : null,
    fxRates: fxRes.status === 'fulfilled' ? fxRes.value.rates : [],
    techNews: techRes.status === 'fulfilled' ? techRes.value : [],
    spaceNews: spaceRes.status === 'fulfilled' ? spaceRes.value : [],
    earthquakes: quakeRes.status === 'fulfilled' ? quakeRes.value : [],
    iss: issRes.status === 'fulfilled' ? issRes.value : null,
    feedErrors,
  };

  overviewCache = {
    data: payload,
    expiresAt: now + OVERVIEW_CACHE_TTL_MS,
  };
  return payload;
}

async function fetchLiveWeather(params: {
  city?: string;
  lat?: number;
  lon?: number;
  forceRefresh?: boolean;
}): Promise<LiveWeatherPayload> {
  const cityQuery = (params.city || '').trim();
  const hasCoords =
    typeof params.lat === 'number' &&
    Number.isFinite(params.lat) &&
    typeof params.lon === 'number' &&
    Number.isFinite(params.lon);

  const cacheKey = hasCoords
    ? `coords:${params.lat!.toFixed(2)},${params.lon!.toFixed(2)}`
    : `city:${(cityQuery || 'New York').toLowerCase()}`;

  const now = Date.now();
  const cached = weatherCache.get(cacheKey);
  if (!params.forceRefresh && cached && now < cached.expiresAt) {
    return cached.data;
  }

  let latitude = hasCoords ? params.lat! : 40.7128;
  let longitude = hasCoords ? params.lon! : -74.006;
  let locationName = hasCoords ? 'Current Coordinates' : 'New York';
  let country = hasCoords ? '' : 'United States';

  if (!hasCoords) {
    const targetCity = cityQuery || 'New York';
    const geo = await fetchJsonWithTimeout<{
      results?: Array<{
        name: string;
        country?: string;
        latitude: number;
        longitude: number;
      }>;
    }>(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        targetCity
      )}&count=1&language=en&format=json`
    );
    const first = geo.results?.[0];
    if (!first) {
      throw new Error(`No matching location found for "${targetCity}".`);
    }
    latitude = first.latitude;
    longitude = first.longitude;
    locationName = first.name;
    country = first.country || '';
  }

  const [forecastRes, aqiRes] = await Promise.allSettled([
    fetchJsonWithTimeout<{
      timezone?: string;
      current?: {
        time?: string;
        temperature_2m?: number;
        relative_humidity_2m?: number;
        apparent_temperature?: number;
        wind_speed_10m?: number;
        weather_code?: number;
      };
      hourly?: {
        time?: string[];
        temperature_2m?: number[];
      };
      daily?: {
        time?: string[];
        weather_code?: number[];
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: number[];
      };
    }>(
      `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code&hourly=temperature_2m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=7&timezone=auto`
    ),
    fetchJsonWithTimeout<{
      current?: {
        us_aqi?: number;
        pm2_5?: number;
        pm10?: number;
      };
    }>(
      `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${latitude}&longitude=${longitude}&current=us_aqi,pm2_5,pm10`
    ),
  ]);

  if (forecastRes.status === 'rejected') {
    throw new Error('Unable to fetch Open-Meteo weather forecast right now.');
  }

  const f = forecastRes.value;
  const current = f.current || {};
  const aqi = aqiRes.status === 'fulfilled' ? aqiRes.value.current : undefined;

  const times = f.hourly?.time || [];
  const temps = f.hourly?.temperature_2m || [];
  const currentHourPrefix = (current.time || '').slice(0, 13);
  const startIdx = Math.max(
    0,
    times.findIndex((t) => t.startsWith(currentHourPrefix))
  );
  const hourlyOutlook = times.slice(startIdx, startIdx + 6).map((t, idx) => ({
    time: t.slice(11, 16) || t,
    tempC: Number((temps[startIdx + idx] ?? current.temperature_2m ?? 0).toFixed(1)),
  }));

  const dailyTimes = f.daily?.time || [];
  const dailyOutlook: LiveWeatherDailyOutlook[] = dailyTimes.slice(0, 7).map((dateStr, idx) => ({
    date: dateStr,
    condition: describeWmoWeatherCode(f.daily?.weather_code?.[idx] ?? 0),
    tempMaxC: Number((f.daily?.temperature_2m_max?.[idx] ?? current.temperature_2m ?? 0).toFixed(1)),
    tempMinC: Number((f.daily?.temperature_2m_min?.[idx] ?? current.temperature_2m ?? 0).toFixed(1)),
    precipProbPercent:
      typeof f.daily?.precipitation_probability_max?.[idx] === 'number'
        ? Math.round(f.daily.precipitation_probability_max[idx])
        : null,
  }));

  const payload: LiveWeatherPayload = {
    locationName,
    country,
    latitude: Number(latitude.toFixed(4)),
    longitude: Number(longitude.toFixed(4)),
    timezone: f.timezone || 'UTC',
    observedAt: current.time || new Date().toISOString(),
    temperatureC: Number((current.temperature_2m ?? 0).toFixed(1)),
    apparentTemperatureC: Number((current.apparent_temperature ?? current.temperature_2m ?? 0).toFixed(1)),
    humidityPercent: Math.round(current.relative_humidity_2m ?? 0),
    windSpeedKmh: Number((current.wind_speed_10m ?? 0).toFixed(1)),
    condition: describeWmoWeatherCode(current.weather_code ?? 0),
    usAqi: typeof aqi?.us_aqi === 'number' ? Math.round(aqi.us_aqi) : null,
    pm25: typeof aqi?.pm2_5 === 'number' ? Number(aqi.pm2_5.toFixed(1)) : null,
    pm10: typeof aqi?.pm10 === 'number' ? Number(aqi.pm10.toFixed(1)) : null,
    hourlyOutlook,
    dailyOutlook,
  };

  weatherCache.set(cacheKey, {
    data: payload,
    expiresAt: now + WEATHER_CACHE_TTL_MS,
  });
  return payload;
}

function formatDateWithWeekday(year: number, month: number, day: number): string | null {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(d.getTime())) return null;
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(d);
  return formatted;
}

function cleanWikiValue(raw: string): string {
  return raw
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/\{\{(?:ubl|plainlist|unbulleted list)\|([^}]+)\}\}/gi, (_m, inner: string) =>
      inner.split('|').join(', ')
    )
    .replace(/\s+/g, ' ')
    .trim();
}

function extractWikiInfoboxFacts(wikitext: string): string | undefined {
  if (!wikitext) return undefined;
  const facts: string[] = [];

  // Film date template: {{Film date|2026|12|14|[[Intuit Dome]]|2026|12|18|United States}}
  for (const m of wikitext.matchAll(/\{\{(?:Film date|Start date(?: and age)?)\|([^}]+)\}\}/gi)) {
    const parts = m[1].split('|').map((s) => cleanWikiValue(s));
    const parsedDates: string[] = [];
    for (let i = 0; i < parts.length; i++) {
      if (/^\d{4}$/.test(parts[i]) && /^\d{1,2}$/.test(parts[i + 1] || '') && /^\d{1,2}$/.test(parts[i + 2] || '')) {
        const dateStr = formatDateWithWeekday(Number(parts[i]), Number(parts[i + 1]), Number(parts[i + 2]));
        const nextToken = parts[i + 3];
        const hasRegion = nextToken && !/^\d{4}$/.test(nextToken) && !/^df=|^mf=/i.test(nextToken);
        if (dateStr) {
          parsedDates.push(hasRegion ? `${dateStr} (${nextToken})` : dateStr);
        }
        i += hasRegion ? 3 : 2;
      }
    }
    if (parsedDates.length > 0) {
      facts.push(`Infobox Release Dates: ${parsedDates.join('; ')}`);
    }
  }

  // Birth date template: {{Birth date and age|1971|6|28}}
  const birthMatch = /\{\{Birth date(?: and age)?\|(\d{4})\|(\d{1,2})\|(\d{1,2})/i.exec(wikitext);
  if (birthMatch) {
    const birthFmt = formatDateWithWeekday(Number(birthMatch[1]), Number(birthMatch[2]), Number(birthMatch[3]));
    if (birthFmt) facts.push(`Birth Date: ${birthFmt}`);
  }

  // Plain released / distributor / studio / network / channel lines
  for (const field of ['released', 'distributor', 'studio', 'network', 'channel', 'first_aired', 'last_aired']) {
    const fieldRegex = new RegExp(`^\\s*\\|\\s*${field}\\s*=\\s*(.+)$`, 'im');
    const match = fieldRegex.exec(wikitext);
    if (match?.[1]) {
      const val = cleanWikiValue(match[1])
        .replace(/\{\{[^}]+\}\}/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (val && val.length >= 2 && val.length <= 180) {
        facts.push(`${field.replace(/_/g, ' ')}: ${val}`);
      }
    }
  }

  return facts.length > 0 ? facts.join(' | ') : undefined;
}

async function fetchLiveWikipedia(queryRaw: string, forceRefresh = false): Promise<LiveWikiPayload> {
  const query = queryRaw.trim();
  const cacheKey = (query || '__featured__').toLowerCase();
  const now = Date.now();
  const cached = wikiCache.get(cacheKey);
  if (!forceRefresh && cached && now < cached.expiresAt) {
    return cached.data;
  }

  let items: LiveWikiItem[] = [];

  if (!query) {
    const d = new Date();
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const featured = await fetchJsonWithTimeout<{
      mostread?: {
        articles?: Array<{
          normalizedtitle?: string;
          title?: string;
          description?: string;
          extract?: string;
          content_urls?: { desktop?: { page?: string } };
          thumbnail?: { source?: string };
        }>;
      };
    }>(`https://en.wikipedia.org/api/rest_v1/feed/featured/${yyyy}/${mm}/${dd}`);

    items = (featured.mostread?.articles || [])
      .slice(0, 5)
      .map((a) => ({
        title: a.normalizedtitle || a.title || 'Wikipedia Article',
        description: a.description || 'Trending on Wikipedia today',
        extract: (a.extract || '').slice(0, 240),
        url:
          a.content_urls?.desktop?.page ||
          `https://en.wikipedia.org/wiki/${encodeURIComponent(a.title || '')}`,
        thumbnailUrl: a.thumbnail?.source,
      }));
  } else {
    const searchData = await fetchJsonWithTimeout<
      [string, string[], string[], string[]]
    >(
      `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(
        query
      )}&limit=4&namespace=0&format=json`
    );
    const titles = Array.isArray(searchData[1]) ? searchData[1] : [];
    const topTitle = titles[0];

    const [summariesRes, topDetailRes] = await Promise.all([
      Promise.allSettled(
        titles.slice(0, 4).map((title) =>
          fetchJsonWithTimeout<{
            title?: string;
            description?: string;
            extract?: string;
            content_urls?: { desktop?: { page?: string } };
            thumbnail?: { source?: string };
          }>(
            `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
            4500
          )
        )
      ),
      topTitle
        ? fetchJsonWithTimeout<{
            query?: {
              pages?: Record<
                string,
                {
                  title?: string;
                  extract?: string;
                  revisions?: Array<{
                    slots?: { main?: { '*'?: string } };
                  }>;
                }
              >;
            };
          }>(
            `https://en.wikipedia.org/w/api.php?action=query&prop=extracts|revisions&exintro=1&explaintext=1&exchars=1200&rvprop=content&rvslots=main&rvsection=0&redirects=1&titles=${encodeURIComponent(
              topTitle
            )}&format=json`,
            4500
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    const topPage = topDetailRes?.query?.pages
      ? Object.values(topDetailRes.query.pages)[0]
      : undefined;
    const topIntroExtract = topPage?.extract?.trim();
    const topWikitext = topPage?.revisions?.[0]?.slots?.main?.['*'] || '';
    const topFacts = extractWikiInfoboxFacts(topWikitext);

    items = summariesRes
      .filter(
        (
          r
        ): r is PromiseFulfilledResult<{
          title?: string;
          description?: string;
          extract?: string;
          content_urls?: { desktop?: { page?: string } };
          thumbnail?: { source?: string };
        }> => r.status === 'fulfilled'
      )
      .map((r, idx) => ({
        title: r.value.title || 'Wikipedia Result',
        description: r.value.description || 'Wikipedia live summary',
        extract:
          idx === 0 && topIntroExtract
            ? topIntroExtract.slice(0, 900)
            : (r.value.extract || '').slice(0, 450),
        ...(idx === 0 && topFacts ? { structuredFacts: topFacts } : {}),
        url:
          r.value.content_urls?.desktop?.page ||
          `https://en.wikipedia.org/wiki/${encodeURIComponent(r.value.title || query)}`,
        thumbnailUrl: r.value.thumbnail?.source,
      }));
  }

  const payload: LiveWikiPayload = {
    query,
    fetchedAt: new Date().toISOString(),
    items,
  };

  wikiCache.set(cacheKey, {
    data: payload,
    expiresAt: now + WIKI_CACHE_TTL_MS,
  });
  return payload;
}

async function fetchLiveMovieReleaseIntel(
  movieQuery: string | undefined,
  fullPrompt: string
): Promise<{
  wiki: LiveWikiPayload | null;
  usNews: LiveNewsItem[];
  indiaNews: LiveNewsItem[];
  tvMazeShows: Array<{
    name: string;
    premiered?: string;
    status?: string;
    networkOrPlatform?: string;
    scheduleTime?: string;
    scheduleDays?: string[];
    timezone?: string;
    url?: string;
  }>;
}> {
  const cleanTitle = (movieQuery || '').trim();
  const usQuery = cleanTitle ? `${cleanTitle} release date OTT` : fullPrompt;
  const inQuery = cleanTitle ? `${cleanTitle} India release date OTT` : `${fullPrompt} India`;

  const [wikiRes, usNewsRes, indiaNewsRes, tvMazeRes] = await Promise.allSettled([
    cleanTitle ? fetchLiveWikipedia(cleanTitle) : Promise.resolve(null),
    fetchLiveGeneralNews(usQuery, undefined, 'US'),
    fetchLiveGeneralNews(inQuery, undefined, 'IN'),
    cleanTitle
      ? fetchJsonWithTimeout<
          Array<{
            show?: {
              name?: string;
              premiered?: string;
              status?: string;
              url?: string;
              network?: { name?: string; country?: { timezone?: string } };
              webChannel?: { name?: string; country?: { timezone?: string } };
              schedule?: { time?: string; days?: string[] };
            };
          }>
        >(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(cleanTitle)}`, 4000)
      : Promise.resolve([]),
  ]);

  const tvMazeShows =
    tvMazeRes.status === 'fulfilled' && Array.isArray(tvMazeRes.value)
      ? tvMazeRes.value
          .slice(0, 2)
          .map((entry) => entry.show)
          .filter((s): s is NonNullable<typeof s> => Boolean(s?.name))
          .map((s) => ({
            name: s.name!,
            premiered: s.premiered,
            status: s.status,
            networkOrPlatform: s.webChannel?.name || s.network?.name,
            scheduleTime: s.schedule?.time || undefined,
            scheduleDays: s.schedule?.days,
            timezone: s.webChannel?.country?.timezone || s.network?.country?.timezone,
            url: s.url,
          }))
      : [];

  return {
    wiki: wikiRes.status === 'fulfilled' ? wikiRes.value : null,
    usNews: usNewsRes.status === 'fulfilled' ? usNewsRes.value : [],
    indiaNews: indiaNewsRes.status === 'fulfilled' ? indiaNewsRes.value : [],
    tvMazeShows,
  };
}

export async function fetchRealTimeChatContext(
  prompt: string,
  options?: {
    userLocation?: { latitude: number; longitude: number } | null;
    clientTimeZone?: string;
    forceLive?: boolean;
  }
): Promise<{ contextText: string; sources: GroundingSource[]; categories: string[] }> {
  const intent = detectRealTimeChatIntent(prompt, Boolean(options?.forceLive));
  if (!intent.hasAnyRealTime) {
    return { contextText: '', sources: [], categories: [] };
  }

  const sections: string[] = [];
  const sources: GroundingSource[] = [];
  const categories: string[] = [];
  const seen = new Set<string>();
  const addSource = (title: string, uri: string) => {
    if (!uri || seen.has(uri)) return;
    seen.add(uri);
    sources.push({ title, uri, kind: 'web' });
  };

  const hasCoords = Boolean(
    options?.userLocation &&
      Number.isFinite(options.userLocation.latitude) &&
      Number.isFinite(options.userLocation.longitude)
  );
  const canResolveWeather = Boolean(intent.weatherCity || hasCoords);

  const needOverview =
    intent.needsTechNews ||
    intent.needsSpaceNews ||
    intent.needsEarthquakes ||
    intent.needsIss;

  const [
    clockLinesRes,
    weatherRes,
    cryptoRes,
    fxAllRes,
    marketsRes,
    generalNewsRes,
    movieReleaseRes,
    overviewRes,
    wikiRes,
  ] = await Promise.allSettled([
    intent.needsClock
      ? fetchWorldClockSnapshot({
          city: intent.clockCity,
          clientTimeZone: options?.clientTimeZone,
          includeIndiaIst:
            intent.needsMovieRelease || /\b(india|indian|ist)\b/i.test(prompt),
        })
      : Promise.resolve([]),
    intent.needsWeather && canResolveWeather
      ? fetchLiveWeather({
          city: intent.weatherCity,
          lat: !intent.weatherCity ? options?.userLocation?.latitude : undefined,
          lon: !intent.weatherCity ? options?.userLocation?.longitude : undefined,
        })
      : Promise.resolve(null),
    intent.needsCrypto
      ? fetchDynamicCryptoQuote(
          intent.cryptoQuery,
          intent.cryptoTargetCurrency,
          intent.cryptoAmount
        )
      : Promise.resolve(null),
    intent.needsFx ? fetchLiveFxAll() : Promise.resolve(null),
    intent.needsMarket && intent.marketQueries.length > 0
      ? Promise.allSettled(intent.marketQueries.map((mq) => fetchLiveMarketQuote(mq)))
      : Promise.resolve([]),
    intent.needsGeneralNews
      ? fetchLiveGeneralNews(intent.newsQuery, intent.newsRecency)
      : Promise.resolve([]),
    intent.needsMovieRelease
      ? fetchLiveMovieReleaseIntel(intent.movieQuery, prompt)
      : Promise.resolve(null),
    needOverview ? buildLiveWebOverview(false) : Promise.resolve(null),
    intent.needsWiki ? fetchLiveWikipedia(intent.wikiQuery || '') : Promise.resolve(null),
  ]);

  if (clockLinesRes.status === 'fulfilled' && clockLinesRes.value.length > 0) {
    if (intent.clockCity || /\b(time|date|day|year)\b/i.test(prompt)) {
      categories.push('Real-Time Clock');
    }
    sections.push(`Live Verified Date & Time:\n${clockLinesRes.value.join('\n')}`);
  }

  if (intent.needsWeather) {
    if (!canResolveWeather) {
      sections.push(
        'Live Weather Note: The user did not specify a city and browser GPS coordinates are unavailable. Politely ask which city they want weather for, and NEVER invent or assume a temperature or default city.'
      );
    } else if (weatherRes.status === 'fulfilled' && weatherRes.value) {
      const w = weatherRes.value;
      const toF = (c: number) => Number(((c * 9) / 5 + 32).toFixed(1));
      const windMph = Number((w.windSpeedKmh * 0.621371).toFixed(1));
      categories.push('Weather & AQI');
      sections.push(
        [
          `Live Weather (${w.locationName}${w.country ? `, ${w.country}` : ''}, timezone ${w.timezone}, observed ${w.observedAt}):`,
          `- Temperature: ${w.temperatureC}°C / ${toF(w.temperatureC)}°F (feels like ${w.apparentTemperatureC}°C / ${toF(w.apparentTemperatureC)}°F), Condition: ${w.condition}`,
          `- Humidity: ${w.humidityPercent}%, Wind: ${w.windSpeedKmh} km/h (${windMph} mph)`,
          `- US AQI: ${w.usAqi ?? 'unavailable'}, PM2.5: ${w.pm25 ?? 'n/a'} µg/m³, PM10: ${w.pm10 ?? 'n/a'} µg/m³`,
          `- Next hours outlook: ${w.hourlyOutlook.map((h) => `${h.time} -> ${h.tempC}°C (${toF(h.tempC)}°F)`).join(', ')}`,
          ...(w.dailyOutlook.length > 0
            ? [
                `- 7-day daily forecast: ${w.dailyOutlook
                  .map(
                    (d, idx) =>
                      `${idx === 0 ? `${d.date} (Today)` : idx === 1 ? `${d.date} (Tomorrow)` : d.date}: ${d.condition}, ${d.tempMinC}–${d.tempMaxC}°C (${toF(d.tempMinC)}–${toF(d.tempMaxC)}°F)${d.precipProbPercent !== null ? `, precip chance ${d.precipProbPercent}%` : ''}`
                  )
                  .join(' | ')}`,
              ]
            : []),
        ].join('\n')
      );
      addSource(
        `Open-Meteo Live Weather (${w.locationName})`,
        'https://open-meteo.com/en/docs'
      );
    } else if (intent.weatherCity) {
      sections.push(
        `Live Weather Note: Could not find or fetch live Open-Meteo telemetry for "${intent.weatherCity}". Inform the user honestly and do NOT invent weather figures.`
      );
    }
  }

  if (cryptoRes.status === 'fulfilled' && cryptoRes.value && cryptoRes.value.lines.length > 0) {
    categories.push('Crypto Prices');
    sections.push(
      `Live Cryptocurrency Prices (${new Date().toISOString()}):\n${cryptoRes.value.lines.join('\n')}`
    );
    addSource(cryptoRes.value.sourceTitle, cryptoRes.value.sourceUrl);
  } else if (intent.needsCrypto) {
    try {
      const ovFallback = await buildLiveWebOverview(false);
      if (ovFallback.crypto.length > 0) {
        categories.push('Crypto Prices');
        sections.push(
          `Live Crypto Prices (USD as of ${ovFallback.fetchedAt}):\n` +
            ovFallback.crypto
              .map(
                (c) =>
                  `- ${c.name} (${c.symbol}): $${c.priceUsd.toLocaleString()} (24h: ${
                    c.change24h !== null ? `${c.change24h >= 0 ? '+' : ''}${c.change24h}%` : 'n/a'
                  })`
              )
              .join('\n')
        );
        addSource('CoinGecko Live Crypto Prices', 'https://www.coingecko.com/');
      }
    } catch {
      // ignore
    }
  }

  if (fxAllRes.status === 'fulfilled' && fxAllRes.value) {
    const fx = fxAllRes.value;
    categories.push('FX Rates');
    const lines: string[] = [`Live Currency Exchange Rates (updated ${fx.date}):`];
    const conv: FxConversionQuery | undefined = intent.fxConversion;
    if (conv && fx.rates[conv.from] && fx.rates[conv.to]) {
      const unitRate = fx.rates[conv.to] / fx.rates[conv.from];
      const converted = conv.amount * unitRate;
      lines.push(
        `- EXACT CONVERTED VALUE: ${conv.amount.toLocaleString()} ${conv.from} = ${converted.toLocaleString(
          undefined,
          { maximumFractionDigits: 4 }
        )} ${conv.to} (1 ${conv.from} = ${unitRate.toFixed(6)} ${conv.to})`
      );
    }
    const spotlight = ['EUR', 'GBP', 'INR', 'JPY', 'AED', 'SAR', 'CAD', 'AUD', 'CHF', 'CNY', 'PKR', 'SGD'];
    for (const code of spotlight) {
      if (typeof fx.rates[code] === 'number') {
        lines.push(`- 1 USD = ${fx.rates[code]} ${code}`);
      }
    }
    sections.push(lines.join('\n'));
    addSource('Open Exchange Rates Live Feed', 'https://www.exchangerate-api.com/');
  }

  if (marketsRes.status === 'fulfilled' && Array.isArray(marketsRes.value) && marketsRes.value.length > 0) {
    const matchedQuotes = marketsRes.value
      .filter(
        (r): r is PromiseFulfilledResult<NonNullable<Awaited<ReturnType<typeof fetchLiveMarketQuote>>>> =>
          r.status === 'fulfilled' && r.value !== null
      )
      .map((r) => r.value);

    if (matchedQuotes.length > 0) {
      categories.push('Live Markets');
      for (const q of matchedQuotes) {
        const changeStr =
          q.change !== null && q.changePercent !== null
            ? ` (${q.change >= 0 ? '+' : ''}${q.change}, ${q.changePercent >= 0 ? '+' : ''}${q.changePercent}%)`
            : '';
        sections.push(
          [
            `Live Market Quote (${q.name} [${q.symbol}], ${q.exchange}, market time ${q.marketTime}):`,
            `- Price: ${q.price.toLocaleString()} ${q.currency}${changeStr}`,
            ...(q.previousClose !== null
              ? [`- Previous Close: ${q.previousClose.toLocaleString()} ${q.currency}`]
              : []),
          ].join('\n')
        );
        addSource(`Yahoo Finance: ${q.symbol}`, q.url);
      }
    } else if (intent.needsMarket && intent.marketQueries.length > 0) {
      sections.push(
        `Live Market Note: No exact market quote was returned for "${intent.marketQueries.join(', ')}". State honestly that live market pricing wasn't matched instead of guessing.`
      );
    }
  } else if (intent.needsMarket && intent.marketQueries.length > 0) {
    sections.push(
      `Live Market Note: No exact market quote was returned for "${intent.marketQueries.join(', ')}". State honestly that live market pricing wasn't matched instead of guessing.`
    );
  }

  if (generalNewsRes.status === 'fulfilled' && generalNewsRes.value.length > 0) {
    categories.push('Live News');
    sections.push(
      `Live Verified News Headlines (${new Date().toISOString()}):\n` +
        generalNewsRes.value
          .slice(0, 6)
          .map((n) => `- ${n.title} [${n.source}, ${n.publishedAt}] — ${n.url}`)
          .join('\n')
    );
    for (const n of generalNewsRes.value.slice(0, 4)) {
      addSource(`${n.title} (${n.source})`, n.url);
    }
  }

  if (overviewRes.status === 'fulfilled' && overviewRes.value) {
    const ov = overviewRes.value;

    if (intent.needsTechNews && ov.techNews.length > 0) {
      categories.push('Tech Headlines');
      sections.push(
        `Live Top Tech Headlines (${ov.fetchedAt}):\n` +
          ov.techNews
            .slice(0, 5)
            .map((n) => `- ${n.title} (${n.source}) — ${n.url}`)
            .join('\n')
      );
      for (const n of ov.techNews.slice(0, 3)) {
        addSource(n.title, n.url);
      }
    }

    if (intent.needsSpaceNews && ov.spaceNews.length > 0) {
      categories.push('Space News');
      sections.push(
        `Live Spaceflight & Science News (${ov.fetchedAt}):\n` +
          ov.spaceNews
            .slice(0, 5)
            .map((n) => `- ${n.title} (${n.source}) — ${n.url}`)
            .join('\n')
      );
      for (const n of ov.spaceNews.slice(0, 3)) {
        addSource(n.title, n.url);
      }
    }

    if (intent.needsEarthquakes && ov.earthquakes.length > 0) {
      categories.push('Earthquakes');
      sections.push(
        `Live Global Earthquakes M2.5+ (USGS feed ${ov.fetchedAt}):\n` +
          ov.earthquakes
            .slice(0, 5)
            .map(
              (q) =>
                `- Magnitude ${q.magnitude} at ${q.place} (${q.time}${
                  q.depthKm !== null ? `, depth ${q.depthKm} km` : ''
                })`
            )
            .join('\n')
      );
      for (const q of ov.earthquakes.slice(0, 2)) {
        addSource(`USGS M${q.magnitude} — ${q.place}`, q.url);
      }
    }

    if (intent.needsIss && ov.iss) {
      categories.push('ISS Telemetry');
      sections.push(
        `Live ISS Orbital Coordinates (${ov.iss.timestamp}): Latitude ${ov.iss.latitude}°, Longitude ${ov.iss.longitude}°`
      );
      addSource(
        'Open Notify ISS Live Position',
        `https://www.openstreetmap.org/?mlat=${ov.iss.latitude}&mlon=${ov.iss.longitude}#map=4/${ov.iss.latitude}/${ov.iss.longitude}`
      );
    }
  }

  if (movieReleaseRes.status === 'fulfilled' && movieReleaseRes.value) {
    const mr = movieReleaseRes.value;
    const movieLines: string[] = [];
    if (mr.wiki && mr.wiki.items.length > 0) {
      const top = mr.wiki.items[0];
      movieLines.push(
        `- Wikipedia Verified Page (${top.title}): ${
          top.structuredFacts ? `[${top.structuredFacts}] ` : ''
        }${top.extract} (${top.url})`
      );
      addSource(`Wikipedia: ${top.title}`, top.url);
    }
    if (mr.tvMazeShows.length > 0) {
      for (const s of mr.tvMazeShows) {
        movieLines.push(
          `- TV/OTT Series Schedule (${s.name}): Platform=${
            s.networkOrPlatform || 'n/a'
          }, Premiered=${s.premiered || 'n/a'}, Status=${s.status || 'n/a'}${
            s.scheduleTime ? `, Release Time=${s.scheduleTime} (${s.timezone || 'local'})` : ''
          }${s.scheduleDays?.length ? ` on ${s.scheduleDays.join('/')}` : ''} (${s.url || ''})`
        );
        if (s.url) addSource(`TVMaze: ${s.name}`, s.url);
      }
    }
    if (mr.usNews.length > 0) {
      movieLines.push('Global / US Entertainment News Verification:');
      for (const n of mr.usNews.slice(0, 4)) {
        movieLines.push(`  * ${n.title} [${n.source}, ${n.publishedAt}] — ${n.url}`);
        addSource(`${n.title} (${n.source})`, n.url);
      }
    }
    if (mr.indiaNews.length > 0) {
      movieLines.push('India Theatrical / OTT Release Verification:');
      for (const n of mr.indiaNews.slice(0, 4)) {
        movieLines.push(`  * ${n.title} [${n.source}, ${n.publishedAt}] — ${n.url}`);
        addSource(`${n.title} (${n.source})`, n.url);
      }
    }
    if (movieLines.length > 0) {
      categories.push('Movie & OTT Releases');
      sections.push(
        `Live Movie / Series / OTT Release Verification (Last Verified ${new Date()
          .toISOString()
          .slice(0, 10)}):\n${movieLines.join('\n')}`
      );
    } else {
      sections.push(
        `Live Search Verification Note: Real-time search returned no confirmed release details for "${
          intent.movieQuery || prompt
        }". Inform the user transparently ("Not officially announced yet." or unavailable) and do NOT invent release dates or times.`
      );
    }
  }

  if (wikiRes.status === 'fulfilled' && wikiRes.value && wikiRes.value.items.length > 0) {
    categories.push('Wikipedia Live');
    sections.push(
      `Live Wikipedia Summaries (${wikiRes.value.fetchedAt}):\n` +
        wikiRes.value.items
          .slice(0, 3)
          .map(
            (item) =>
              `- ${item.title}: ${item.structuredFacts ? `[${item.structuredFacts}] ` : ''}${
                item.extract
              } (${item.url})`
          )
          .join('\n')
    );
    for (const item of wikiRes.value.items.slice(0, 3)) {
      addSource(`Wikipedia: ${item.title}`, item.url);
    }
  }

  if (sections.length === 0) {
    return { contextText: '', sources: [], categories: [] };
  }

  return {
    contextText: `REAL-TIME LIVE PUBLIC API SNAPSHOT:\n${sections.join('\n\n')}`,
    sources,
    categories,
  };
}

export function registerLiveWebRoutes(app: Express): void {
  app.get('/api/live-web/overview', async (req: Request, res: Response) => {
    try {
      const force = req.query.refresh === '1' || req.query.refresh === 'true';
      const data = await buildLiveWebOverview(force);
      res.setHeader('Cache-Control', 'no-store');
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach live public web feeds.',
      });
    }
  });

  app.get('/api/live-web/weather', async (req: Request, res: Response) => {
    try {
      const city = typeof req.query.city === 'string' ? req.query.city : undefined;
      const lat = typeof req.query.lat === 'string' ? Number(req.query.lat) : undefined;
      const lon = typeof req.query.lon === 'string' ? Number(req.query.lon) : undefined;
      const force = req.query.refresh === '1' || req.query.refresh === 'true';
      const data = await fetchLiveWeather({ city, lat, lon, forceRefresh: force });
      res.setHeader('Cache-Control', 'no-store');
      res.json(data);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to fetch weather data.',
      });
    }
  });

  app.get('/api/live-web/wiki', async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const force = req.query.refresh === '1' || req.query.refresh === 'true';
      const data = await fetchLiveWikipedia(q, force);
      res.setHeader('Cache-Control', 'no-store');
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to query Wikipedia live API.',
      });
    }
  });
}
