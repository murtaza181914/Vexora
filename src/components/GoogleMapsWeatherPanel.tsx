import React, { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  CloudSun,
  Compass,
  ExternalLink,
  MapPin,
  Navigation,
  Search,
  Star,
  Wind,
  Droplets,
  AlertCircle,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export interface PlaceResult {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  category?: string;
}

export interface RouteStepSummary {
  instruction: string;
  maneuver: string;
  distanceMeters: number;
}

export interface WeatherResponsePayload {
  source: 'google_weather_api' | 'google_search_weather_fallback';
  weatherApiStatus?: string;
  locationName: string;
  lat?: number;
  lng?: number;
  current?: {
    temperature?: { degrees?: number; unit?: string };
    feelsLikeTemperature?: { degrees?: number; unit?: string };
    relativeHumidity?: number;
    uvIndex?: number;
    weatherCondition?: { description?: { text?: string }; iconBaseUri?: string };
    wind?: { speed?: { value?: number; unit?: string }; direction?: { cardinal?: string } };
    precipitation?: { probability?: { percent?: number; type?: string } };
  };
  forecastDays?: Array<{
    displayDate?: { year?: number; month?: number; day?: number };
    maxTemperature?: { degrees?: number; unit?: string };
    minTemperature?: { degrees?: number; unit?: string };
    daytimeForecast?: {
      weatherCondition?: { description?: { text?: string } };
      precipitation?: { probability?: { percent?: number } };
    };
  }>;
  summaryMarkdown?: string;
  sources?: Array<{ title: string; uri: string }>;
}

interface RouteOverlayProps {
  origin: string;
  destination: string;
  travelMode: 'DRIVING' | 'WALKING' | 'BICYCLING' | 'TRANSIT';
  requestTrigger: number;
  onRouteComputed?: (summary: {
    distanceMeters: number;
    durationMillis: number;
    steps: RouteStepSummary[];
  }) => void;
  onQuotaExceeded: () => void;
}

const RouteOverlay: React.FC<RouteOverlayProps> = ({
  origin,
  destination,
  travelMode,
  requestTrigger,
  onRouteComputed,
  onQuotaExceeded,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastKeyRef = useRef<string | null>(null);
  const onRouteComputedRef = useRef(onRouteComputed);
  const onQuotaExceededRef = useRef(onQuotaExceeded);
  onRouteComputedRef.current = onRouteComputed;
  onQuotaExceededRef.current = onQuotaExceeded;

  const originKey = origin.trim();
  const destKey = destination.trim();

  useEffect(() => {
    if (!originKey || !destKey || requestTrigger === 0 || !routesLib || !map) {
      return;
    }

    const reqKey = `${originKey}->${destKey}:${travelMode}:${requestTrigger}`;
    if (lastKeyRef.current === reqKey) return;

    let cancelled = false;
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    const request: google.maps.routes.ComputeRoutesRequest = {
      origin: originKey,
      destination: destKey,
      travelMode: travelMode as google.maps.TravelModeString,
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
    };

    void routesLib.Route.computeRoutes(request)
      .then(({ routes }) => {
        if (cancelled) return;
        lastKeyRef.current = reqKey;
        const primary = routes?.[0];
        if (!primary) return;

        const newPolylines = primary.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({ strokeColor: '#22D3EE', strokeWeight: 6 });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;
        if (primary.viewport) {
          map.fitBounds(primary.viewport);
        }

        const firstLegSteps: RouteStepSummary[] = (primary.legs?.[0]?.steps || []).map((st) => ({
          instruction: st.instructions || '',
          maneuver: String(st.maneuver || ''),
          distanceMeters: st.distanceMeters ?? 0,
        }));

        onRouteComputedRef.current?.({
          distanceMeters: primary.distanceMeters ?? 0,
          durationMillis: primary.durationMillis ?? 0,
          steps: firstLegSteps,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        lastKeyRef.current = reqKey;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429') || msg.includes('OVER_QUERY_LIMIT')) {
          onQuotaExceededRef.current();
        }
      });

    return () => {
      cancelled = true;
    };
  }, [destKey, map, originKey, requestTrigger, routesLib, travelMode]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

interface GoogleMapsWeatherPanelProps {
  mapsApiKey: string;
  initialPlaceQuery?: string;
  initialWeatherLocation?: string;
  initialRouteOrigin?: string;
  initialRouteDestination?: string;
  onQuotaExceeded: () => void;
}

export const GoogleMapsWeatherPanel: React.FC<GoogleMapsWeatherPanelProps> = ({
  mapsApiKey,
  initialPlaceQuery = '',
  initialWeatherLocation = 'San Francisco',
  initialRouteOrigin = '',
  initialRouteDestination = '',
  onQuotaExceeded,
}) => {
  const [center, setCenter] = useState<{ lat: number; lng: number }>({
    lat: 37.7749,
    lng: -122.4194,
  });
  const [zoom, setZoom] = useState(12);

  // Places Search state
  const [placeQuery, setPlaceQuery] = useState(initialPlaceQuery || 'Specialty coffee shops');
  const [places, setPlaces] = useState<PlaceResult[]>([]);
  const [placesFallback, setPlacesFallback] = useState<{
    notice?: string;
    markdown: string;
    sources?: Array<{ title: string; uri: string }>;
  } | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [placesLoading, setPlacesLoading] = useState(false);
  const [placesError, setPlacesError] = useState<string | null>(null);

  // Route Planner state
  const [origin, setOrigin] = useState(initialRouteOrigin || 'San Francisco Ferry Building');
  const [destination, setDestination] = useState(initialRouteDestination || 'Golden Gate Bridge');
  const [travelMode, setTravelMode] = useState<'DRIVE' | 'WALK' | 'BICYCLE' | 'TRANSIT'>('DRIVE');
  const [routeTrigger, setRouteTrigger] = useState(0);
  const [routeSummary, setRouteSummary] = useState<{
    distanceMeters: number;
    durationText: string;
    steps: RouteStepSummary[];
  } | null>(null);
  const [routeFallback, setRouteFallback] = useState<{
    notice?: string;
    markdown: string;
    sources?: Array<{ title: string; uri: string }>;
  } | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Weather state
  const [weatherLocation, setWeatherLocation] = useState(initialWeatherLocation);
  const [weatherUnits, setWeatherUnits] = useState<'METRIC' | 'IMPERIAL'>('METRIC');
  const [weatherData, setWeatherData] = useState<WeatherResponsePayload | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  useEffect(() => {
    if (initialPlaceQuery) setPlaceQuery(initialPlaceQuery);
  }, [initialPlaceQuery]);

  useEffect(() => {
    if (initialWeatherLocation) setWeatherLocation(initialWeatherLocation);
  }, [initialWeatherLocation]);

  useEffect(() => {
    if (initialRouteOrigin) setOrigin(initialRouteOrigin);
    if (initialRouteDestination) setDestination(initialRouteDestination);
  }, [initialRouteDestination, initialRouteOrigin]);

  const handleSearchPlaces = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!placeQuery.trim()) return;
    setPlacesLoading(true);
    setPlacesError(null);
    setPlacesFallback(null);
    try {
      const res = await fetch('/api/google/places', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: placeQuery.trim(),
          lat: center.lat,
          lng: center.lng,
        }),
      });
      const data = (await res.json()) as {
        places?: PlaceResult[];
        fallbackNotice?: string;
        fallbackMarkdown?: string;
        sources?: Array<{ title: string; uri: string }>;
        error?: string;
        quotaExceeded?: boolean;
      };
      if (res.status === 429 || data.quotaExceeded) {
        onQuotaExceeded();
      }
      if (!res.ok && !data.fallbackMarkdown) {
        throw new Error(data.error || 'Places search failed');
      }
      const list = data.places || [];
      setPlaces(list);
      if (list[0]) {
        setSelectedPlaceId(list[0].id);
        setCenter({ lat: list[0].lat, lng: list[0].lng });
        setZoom(13);
      } else if (data.fallbackMarkdown) {
        setPlacesFallback({
          notice: data.fallbackNotice,
          markdown: data.fallbackMarkdown,
          sources: data.sources,
        });
      }
    } catch (err) {
      setPlacesError(err instanceof Error ? err.message : 'Unable to search places.');
    } finally {
      setPlacesLoading(false);
    }
  };

  const handleComputeRoute = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!origin.trim() || !destination.trim()) return;
    setRouteLoading(true);
    setRouteError(null);
    setRouteFallback(null);
    try {
      const res = await fetch('/api/google/routes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: origin.trim(),
          destination: destination.trim(),
          travelMode,
        }),
      });
      const data = (await res.json()) as {
        distanceMeters?: number;
        duration?: string;
        steps?: RouteStepSummary[];
        fallbackNotice?: string;
        fallbackMarkdown?: string;
        sources?: Array<{ title: string; uri: string }>;
        error?: string;
        quotaExceeded?: boolean;
      };
      if (res.status === 429 || data.quotaExceeded) {
        onQuotaExceeded();
      }
      if (!res.ok && !data.fallbackMarkdown) {
        throw new Error(data.error || 'Unable to compute route.');
      }
      if (data.fallbackMarkdown && typeof data.distanceMeters !== 'number') {
        setRouteSummary(null);
        setRouteFallback({
          notice: data.fallbackNotice,
          markdown: data.fallbackMarkdown,
          sources: data.sources,
        });
        return;
      }
      const secs = parseInt(String(data.duration || '0').replace('s', ''), 10) || 0;
      const mins = Math.max(1, Math.round(secs / 60));
      setRouteSummary({
        distanceMeters: data.distanceMeters ?? 0,
        durationText: mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins} min`,
        steps: data.steps || [],
      });
      setRouteTrigger((n) => n + 1);
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : 'Route lookup failed.');
    } finally {
      setRouteLoading(false);
    }
  };

  const handleFetchWeather = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!weatherLocation.trim()) return;
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const res = await fetch(
        `/api/google/weather?location=${encodeURIComponent(
          weatherLocation.trim()
        )}&unitsSystem=${weatherUnits}`
      );
      const data = (await res.json()) as WeatherResponsePayload & {
        error?: string;
        quotaExceeded?: boolean;
      };
      if (res.status === 429 || data.quotaExceeded) {
        onQuotaExceeded();
      }
      if (!res.ok) {
        throw new Error(data.error || 'Unable to load weather.');
      }
      setWeatherData(data);
      if (typeof data.lat === 'number' && typeof data.lng === 'number') {
        setCenter({ lat: data.lat, lng: data.lng });
      }
    } catch (err) {
      setWeatherError(err instanceof Error ? err.message : 'Weather lookup failed.');
    } finally {
      setWeatherLoading(false);
    }
  };

  const sdkTravelMode: 'DRIVING' | 'WALKING' | 'BICYCLING' | 'TRANSIT' =
    travelMode === 'DRIVE'
      ? 'DRIVING'
      : travelMode === 'WALK'
        ? 'WALKING'
        : travelMode === 'BICYCLE'
          ? 'BICYCLING'
          : 'TRANSIT';

  return (
    <div className="space-y-6">
      {/* Interactive Google Map + Places & Route Split */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
        <div className="xl:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] overflow-hidden shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-cyan-500" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Interactive Google Map
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!navigator.geolocation) return;
                navigator.geolocation.getCurrentPosition((pos) => {
                  setCenter({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                  setZoom(14);
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-xs font-semibold text-cyan-600 dark:text-cyan-300 hover:bg-cyan-500/20"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Use My Location</span>
            </button>
          </div>

          {mapsApiKey ? (
            <div className="h-[340px] sm:h-[400px] w-full">
              <APIProvider apiKey={mapsApiKey} language="en" region="US">
                <GoogleMap
                  center={center}
                  zoom={zoom}
                  onCameraChanged={(ev) => {
                    setCenter(ev.detail.center);
                    setZoom(ev.detail.zoom);
                  }}
                  mapId="DEMO_MAP_ID"
                  gestureHandling="greedy"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  className="h-full w-full"
                >
                  {places.map((pl) => (
                    <AdvancedMarker
                      key={pl.id}
                      position={{ lat: pl.lat, lng: pl.lng }}
                      title={pl.name}
                      onClick={() => setSelectedPlaceId(pl.id)}
                    >
                      <Pin
                        background={selectedPlaceId === pl.id ? '#22D3EE' : '#8B5CF6'}
                        glyphColor="#FFFFFF"
                        borderColor="#0F172A"
                      />
                    </AdvancedMarker>
                  ))}

                  <RouteOverlay
                    origin={origin}
                    destination={destination}
                    travelMode={sdkTravelMode}
                    requestTrigger={routeTrigger}
                    onQuotaExceeded={onQuotaExceeded}
                  />
                </GoogleMap>
              </APIProvider>
            </div>
          ) : (
            <div className="flex h-[340px] flex-col items-center justify-center p-6 text-center text-sm text-slate-500 dark:text-slate-400">
              <AlertCircle className="h-8 w-8 text-amber-500 mb-2" />
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                Google Maps API Key Not Active
              </p>
              <p className="mt-1 max-w-sm text-xs">
                Provision or add <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> in AI Studio Secrets to render live maps, places, and routes.
              </p>
            </div>
          )}
        </div>

        {/* Places & Route Controls */}
        <div className="xl:col-span-2 space-y-4">
          {/* Places Search Card */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Search className="h-4 w-4 text-cyan-500" />
              <span>Nearby &amp; Places Search (Places New)</span>
            </h3>
            <form onSubmit={(e) => void handleSearchPlaces(e)} className="flex gap-2">
              <input
                type="text"
                value={placeQuery}
                onChange={(e) => setPlaceQuery(e.target.value)}
                placeholder="Search restaurants, EV chargers, hotels..."
                aria-label="Places search query"
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={placesLoading}
                className="rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                {placesLoading ? 'Searching...' : 'Search'}
              </button>
            </form>

            {placesError && (
              <p className="text-xs text-rose-500 dark:text-rose-400">{placesError}</p>
            )}

            {places.length > 0 && (
              <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                {places.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      setSelectedPlaceId(pl.id);
                      setCenter({ lat: pl.lat, lng: pl.lng });
                      setZoom(15);
                    }}
                    className={`w-full text-left rounded-xl border p-2.5 text-xs transition-colors ${
                      selectedPlaceId === pl.id
                        ? 'border-cyan-500 bg-cyan-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-cyan-500/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white truncate">
                        {pl.name}
                      </span>
                      {typeof pl.rating === 'number' && (
                        <span className="inline-flex items-center gap-0.5 text-amber-500 shrink-0">
                          <Star className="h-3 w-3 fill-current" />
                          {pl.rating.toFixed(1)}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {pl.address}
                    </p>
                    {pl.googleMapsUri && (
                      <a
                        href={pl.googleMapsUri}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(ev) => ev.stopPropagation()}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-cyan-600 dark:text-cyan-400 hover:underline"
                      >
                        <span>Open in Google Maps</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    )}
                  </button>
                ))}
              </div>
            )}

            {placesFallback && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2 text-xs max-h-48 overflow-y-auto">
                <p className="text-[11px] font-medium text-amber-600 dark:text-amber-300">
                  VEXORA AI Search Places Fallback{placesFallback.notice ? ` (${placesFallback.notice})` : ''}:
                </p>
                <div className="prose prose-sm dark:prose-invert max-w-none text-xs">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{placesFallback.markdown}</ReactMarkdown>
                </div>
              </div>
            )}
          </div>

          {/* Routes Planner Card */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Navigation className="h-4 w-4 text-violet-500" />
              <span>Routes &amp; Navigation (Routes API)</span>
            </h3>
            <form onSubmit={(e) => void handleComputeRoute(e)} className="space-y-2">
              <input
                type="text"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="Origin address or landmark"
                aria-label="Route origin"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:border-violet-500 focus:outline-none"
              />
              <input
                type="text"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="Destination address or landmark"
                aria-label="Route destination"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:border-violet-500 focus:outline-none"
              />
              <div className="flex gap-2">
                <select
                  value={travelMode}
                  onChange={(e) =>
                    setTravelMode(e.target.value as 'DRIVE' | 'WALK' | 'BICYCLE' | 'TRANSIT')
                  }
                  aria-label="Travel mode"
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                >
                  <option value="DRIVE">Drive</option>
                  <option value="TRANSIT">Transit</option>
                  <option value="WALK">Walk</option>
                  <option value="BICYCLE">Bicycle</option>
                </select>
                <button
                  type="submit"
                  disabled={routeLoading}
                  className="flex-1 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
                >
                  {routeLoading ? 'Calculating...' : 'Compute Route'}
                </button>
              </div>
            </form>

            {routeError && (
              <p className="text-xs text-rose-500 dark:text-rose-400">{routeError}</p>
            )}

            {routeSummary && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                  <span>{(routeSummary.distanceMeters / 1000).toFixed(1)} km</span>
                  <span className="text-cyan-600 dark:text-cyan-400">{routeSummary.durationText}</span>
                </div>
                {routeSummary.steps.length > 0 && (
                  <ol className="max-h-28 overflow-y-auto space-y-1 text-[11px] text-slate-600 dark:text-slate-300 list-decimal pl-4">
                    {routeSummary.steps.slice(0, 8).map((s, idx) => (
                      <li key={idx}>{s.instruction || s.maneuver}</li>
                    ))}
                  </ol>
                )}
              </div>
            )}

            {routeFallback && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2 text-xs max-h-48 overflow-y-auto">
                <p className="text-[11px] font-medium text-amber-600 dark:text-amber-300">
                  VEXORA AI Route Briefing Fallback{routeFallback.notice ? ` (${routeFallback.notice})` : ''}:
                </p>
                <div className="prose prose-sm dark:prose-invert max-w-none text-xs">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{routeFallback.markdown}</ReactMarkdown>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Google Weather Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1224] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CloudSun className="h-5 w-5 text-cyan-500" />
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Google Weather &amp; Forecast
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Uses Google Maps Platform Weather API (with transparent live Search weather fallback if Weather API is not enabled on key)
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleFetchWeather(e)} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={weatherLocation}
              onChange={(e) => setWeatherLocation(e.target.value)}
              placeholder="City or location (e.g., Tokyo)"
              aria-label="Weather location"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
            />
            <select
              value={weatherUnits}
              onChange={(e) => setWeatherUnits(e.target.value as 'METRIC' | 'IMPERIAL')}
              aria-label="Weather units"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            >
              <option value="METRIC">°C · Metric</option>
              <option value="IMPERIAL">°F · Imperial</option>
            </select>
            <button
              type="submit"
              disabled={weatherLoading}
              className="rounded-xl bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              {weatherLoading ? 'Loading...' : 'Get Weather'}
            </button>
          </form>
        </div>

        {weatherError && (
          <p className="text-xs text-rose-500 dark:text-rose-400">{weatherError}</p>
        )}

        {weatherData && weatherData.source === 'google_weather_api' && weatherData.current && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <p className="text-[11px] text-slate-500">{weatherData.locationName}</p>
                <p className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
                  {weatherData.current.temperature?.degrees ?? '--'}°
                  {weatherData.current.temperature?.unit === 'FAHRENHEIT' ? 'F' : 'C'}
                </p>
                <p className="text-xs text-cyan-600 dark:text-cyan-400">
                  {weatherData.current.weatherCondition?.description?.text || 'Current'}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <p className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Droplets className="h-3 w-3 text-cyan-500" />
                  Humidity &amp; Precip
                </p>
                <p className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">
                  {weatherData.current.relativeHumidity ?? '--'}%
                </p>
                <p className="text-xs text-slate-500">
                  Rain chance: {weatherData.current.precipitation?.probability?.percent ?? 0}%
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <p className="text-[11px] text-slate-500 flex items-center gap-1">
                  <Wind className="h-3 w-3 text-violet-500" />
                  Wind
                </p>
                <p className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">
                  {weatherData.current.wind?.speed?.value ?? '--'}{' '}
                  {weatherData.current.wind?.speed?.unit === 'MILES_PER_HOUR' ? 'mph' : 'km/h'}
                </p>
                <p className="text-xs text-slate-500">
                  {weatherData.current.wind?.direction?.cardinal || ''}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3">
                <p className="text-[11px] text-slate-500">Feels Like &amp; UV</p>
                <p className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">
                  {weatherData.current.feelsLikeTemperature?.degrees ?? '--'}°
                </p>
                <p className="text-xs text-slate-500">
                  UV Index: {weatherData.current.uvIndex ?? '--'}
                </p>
              </div>
            </div>

            {weatherData.forecastDays && weatherData.forecastDays.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {weatherData.forecastDays.map((day, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-2.5 text-xs"
                  >
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      {day.displayDate
                        ? `${day.displayDate.month}/${day.displayDate.day}`
                        : `Day ${idx + 1}`}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 truncate">
                      {day.daytimeForecast?.weatherCondition?.description?.text || 'Forecast'}
                    </p>
                    <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-white">
                      {day.maxTemperature?.degrees ?? '--'}° / {day.minTemperature?.degrees ?? '--'}°
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {weatherData && weatherData.source === 'google_search_weather_fallback' && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2">
            {weatherData.weatherApiStatus && (
              <p className="text-xs font-medium text-amber-600 dark:text-amber-300">
                Weather API Note: {weatherData.weatherApiStatus} — showing live Google Search weather briefing for{' '}
                <strong>{weatherData.locationName}</strong>:
              </p>
            )}
            <div className="prose prose-sm dark:prose-invert max-w-none text-xs">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {weatherData.summaryMarkdown || ''}
              </ReactMarkdown>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
