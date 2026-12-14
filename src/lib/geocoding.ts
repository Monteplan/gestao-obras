export interface GeocodeAddressInput {
  address?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}

export interface GeocodeResult {
  lat: number;
  lng: number;
  matchedAddress?: string;
  postalCode?: string;
  neighborhood?: string;
  score?: number;
  source: 'arcgis' | 'nominatim';
}

function cleanPart(val?: string | null): string {
  return String(val || '').trim();
}

export function buildAddressQuery(input: GeocodeAddressInput, includeDetails = true): string {
  const parts: string[] = [];
  const addr = cleanPart(input.address);
  const neigh = cleanPart(input.neighborhood);
  const city = cleanPart(input.city);
  const state = cleanPart(input.state);
  const cep = cleanPart(input.postalCode);

  if (addr) parts.push(addr);
  if (includeDetails && neigh) parts.push(neigh);
  if (city) parts.push(city);
  if (state) parts.push(state);
  if (includeDetails && cep) parts.push(cep);
  parts.push('Brasil');

  return parts.join(', ');
}

async function queryArcGis(singleLine: string, signal?: AbortSignal): Promise<GeocodeResult | null> {
  const url =
    'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates' +
    `?f=json&SingleLine=${encodeURIComponent(singleLine)}` +
    '&countryCode=BRA&outFields=Postal,Nbrhd,City,Region&maxLocations=1';

  const res = await fetch(url, { signal });
  if (!res.ok) return null;
  const data = await res.json();
  const best = data?.candidates?.[0];
  if (!best?.location) return null;

  const lat = Number(best.location.y);
  const lng = Number(best.location.x);
  const score = Number(best.score || 0);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || score < 60) return null;

  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    matchedAddress: best.address || undefined,
    postalCode: best.attributes?.Postal || undefined,
    neighborhood: best.attributes?.Nbrhd || undefined,
    score,
    source: 'arcgis',
  };
}

async function queryNominatim(query: string, signal?: AbortSignal): Promise<GeocodeResult | null> {
  const url =
    'https://nominatim.openstreetmap.org/search' +
    `?format=json&addressdetails=1&limit=1&countrycodes=br&q=${encodeURIComponent(query)}`;

  const res = await fetch(url, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const rows = await res.json();
  const best = Array.isArray(rows) ? rows[0] : null;
  if (!best) return null;

  const lat = Number(best.lat);
  const lng = Number(best.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    matchedAddress: best.display_name || undefined,
    postalCode: best.address?.postcode || undefined,
    neighborhood: best.address?.suburb || best.address?.neighbourhood || undefined,
    source: 'nominatim',
  };
}

/**
 * Converte endereço brasileiro em coordenadas geográficas reais (latitude/longitude)
 * usando ArcGIS World GeocodeServer (alta precisão por número de porta) com fallback para OpenStreetMap Nominatim.
 */
export async function geocodeAddress(
  input: GeocodeAddressInput,
  timeoutMs = 7000
): Promise<GeocodeResult | null> {
  const addr = cleanPart(input.address);
  const city = cleanPart(input.city);
  const state = cleanPart(input.state);
  if (!addr && !city) return null;

  const queries: string[] = [];
  const fullQuery = buildAddressQuery(input, true);
  queries.push(fullQuery);

  // Fallback sem bairro/CEP caso o bairro/CEP esteja desatualizado ou divergente da nova rua
  const streetCityQuery = buildAddressQuery({ address: addr, city, state }, false);
  if (streetCityQuery && streetCityQuery !== fullQuery) {
    queries.push(streetCityQuery);
  }

  for (const q of queries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const arcResult = await queryArcGis(q, controller.signal);
      clearTimeout(timer);
      if (arcResult) return arcResult;
    } catch {
      clearTimeout(timer);
    }
  }

  // Fallback secundário: OpenStreetMap Nominatim
  for (const q of queries) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const nomResult = await queryNominatim(q, controller.signal);
      clearTimeout(timer);
      if (nomResult) return nomResult;
    } catch {
      clearTimeout(timer);
    }
  }

  return null;
}

export function normalizeAddressPart(val?: string | null): string {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasAddressChanged(
  prev: { address?: string; neighborhood?: string; city?: string; state?: string; postal_code?: string },
  next: { address?: string; neighborhood?: string; city?: string; state?: string; postal_code?: string }
): boolean {
  return (
    normalizeAddressPart(prev.address) !== normalizeAddressPart(next.address) ||
    normalizeAddressPart(prev.neighborhood) !== normalizeAddressPart(next.neighborhood) ||
    normalizeAddressPart(prev.city) !== normalizeAddressPart(next.city) ||
    normalizeAddressPart(prev.state) !== normalizeAddressPart(next.state) ||
    normalizeAddressPart(prev.postal_code) !== normalizeAddressPart(next.postal_code)
  );
}
