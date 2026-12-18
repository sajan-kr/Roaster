import { normalizeIndianPin, parseIndianAddress, type ParsedIndianAddress } from '../src/lib/addressParser.ts';

export type PinCodeStatus = 'verified' | 'verification_required' | 'missing';
export type LocationVerificationStatus = 'verified' | 'needs_review' | 'failed';

export interface GeocodedCandidate {
  displayName: string;
  addressLine: string;
  buildingName: string;
  unitFloorTower: string;
  houseNumber: string;
  street: string;
  sectorLocality: string;
  city: string;
  district: string;
  state: string;
  country: string;
  pinCode: string;
  pinCodeStatus: PinCodeStatus;
  pinCodeMessage: string;
  pinCodeCandidates: { pinCode: string; postOffice: string; district: string; state: string }[];
  lat: number;
  lng: number;
  provider: string;
  confidence: 'high' | 'medium' | 'low';
  verificationStatus: LocationVerificationStatus;
}

export interface VerifyAddressResponse {
  status: LocationVerificationStatus;
  provider: string;
  parsed: ParsedIndianAddress;
  primary: GeocodedCandidate | null;
  candidates: GeocodedCandidate[];
  error?: string;
}

const PIN_CACHE = new Map<string, { valid: boolean; offices: { name: string; district: string; block: string; state: string; pincode: string }[] }>();
const PO_SEARCH_CACHE = new Map<string, { name: string; district: string; block: string; state: string; pincode: string }[]>();
const SUGGEST_CACHE = new Map<string, GeocodedCandidate[]>();

function boundedSet<K, V>(map: Map<K, V>, key: K, val: V, max = 300) {
  if (map.size >= max) {
    const first = map.keys().next().value;
    if (first !== undefined) map.delete(first);
  }
  map.set(key, val);
}

async function fetchJsonWithTimeout(url: string, init?: RequestInit, timeoutMs = 6500): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function norm(s?: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function sameRegion(office: { state: string; district: string; block: string }, city: string, district: string, state: string): boolean {
  if (state && norm(office.state) && norm(office.state) !== norm(state)) {
    return false;
  }
  const regionHay = `${norm(office.district)} ${norm(office.block)}`;
  const needles = [norm(city), norm(district)].filter((x) => x.length >= 3);
  if (needles.length === 0) return true;
  return needles.some((n) => regionHay.includes(n) || n.includes(norm(office.district)) || n.includes(norm(office.block)));
}

/**
 * Validates a 6-digit Indian PIN code against the official India Post API.
 */
export async function validatePinWithIndiaPost(pinCode: string) {
  const pin = normalizeIndianPin(pinCode);
  if (!pin) return { valid: false, offices: [] };
  const hit = PIN_CACHE.get(pin);
  if (hit) return hit;
  try {
    const data = await fetchJsonWithTimeout(`https://api.postalpincode.in/pincode/${encodeURIComponent(pin)}`, undefined, 5000);
    const first = Array.isArray(data) ? data[0] : null;
    if (first?.Status === 'Success' && Array.isArray(first.PostOffice) && first.PostOffice.length > 0) {
      const offices = first.PostOffice.map((p: any) => ({
        name: String(p.Name || ''),
        district: String(p.District || ''),
        block: String(p.Block || ''),
        state: String(p.State || ''),
        pincode: String(p.Pincode || pin),
      }));
      const out = { valid: true, offices };
      boundedSet(PIN_CACHE, pin, out);
      return out;
    }
    const out = { valid: false, offices: [] };
    boundedSet(PIN_CACHE, pin, out);
    return out;
  } catch {
    return { valid: false, offices: [] };
  }
}

async function searchIndiaPostByName(query: string) {
  const key = norm(query);
  if (!key || key.length < 3) return [];
  const hit = PO_SEARCH_CACHE.get(key);
  if (hit) return hit;
  try {
    const data = await fetchJsonWithTimeout(`https://api.postalpincode.in/postoffice/${encodeURIComponent(query.trim())}`, undefined, 5000);
    const first = Array.isArray(data) ? data[0] : null;
    if (first?.Status === 'Success' && Array.isArray(first.PostOffice)) {
      const offices = first.PostOffice.map((p: any) => ({
        name: String(p.Name || ''),
        district: String(p.District || ''),
        block: String(p.Block || ''),
        state: String(p.State || ''),
        pincode: String(p.Pincode || ''),
      })).filter((p: any) => normalizeIndianPin(p.pincode));
      boundedSet(PO_SEARCH_CACHE, key, offices);
      return offices;
    }
    boundedSet(PO_SEARCH_CACHE, key, []);
    return [];
  } catch {
    return [];
  }
}

/**
 * Resolves & cross-verifies Indian PIN code using official India Post records.
 * NEVER invents a PIN code — returns '' with 'verification_required' when uncertain.
 */
async function resolveAndVerifyPin(params: {
  candidatePin: string;
  sectorLocality: string;
  street: string;
  city: string;
  district: string;
  state: string;
  providerIsAuthoritative: boolean;
}): Promise<{
  pinCode: string;
  pinCodeStatus: PinCodeStatus;
  pinCodeMessage: string;
  pinCodeCandidates: { pinCode: string; postOffice: string; district: string; state: string }[];
}> {
  const cleanCandidate = normalizeIndianPin(params.candidatePin);

  // 1) Cross-verify provider-supplied PIN directly with India Post
  if (cleanCandidate) {
    const check = await validatePinWithIndiaPost(cleanCandidate);
    if (check.valid) {
      const matchedRegion = check.offices.some((o) => sameRegion(o, params.city, params.district, params.state));
      if (matchedRegion || params.providerIsAuthoritative) {
        return {
          pinCode: cleanCandidate,
          pinCodeStatus: 'verified',
          pinCodeMessage: `Verified via India Post (${check.offices[0]?.name || cleanCandidate})`,
          pinCodeCandidates: check.offices.slice(0, 4).map((o) => ({
            pinCode: o.pincode,
            postOffice: o.name,
            district: o.district || o.block,
            state: o.state,
          })),
        };
      }
    }
  }

  // 2) Provider returned missing OR invalid PIN (e.g., OSM typo 160063) -> search India Post by locality / sector
  const searchTerms: string[] = [];
  if (params.sectorLocality) {
    // Clean suffix like "Sector 66 A" -> "Sector 66"
    const cleanSector = params.sectorLocality.replace(/\s+[A-Za-z]$/, '').trim();
    searchTerms.push(params.sectorLocality);
    if (cleanSector !== params.sectorLocality) searchTerms.push(cleanSector);
  }
  if (params.street) {
    const cleanStreet = params.street.replace(/\s+[A-Za-z]$/, '').trim();
    searchTerms.push(params.street);
    if (cleanStreet !== params.street) searchTerms.push(cleanStreet);
  }

  // Check exact sector/locality match in India Post first
  for (const term of Array.from(new Set(searchTerms))) {
    const found = await searchIndiaPostByName(term);
    const regional = found.filter((o) => sameRegion(o, params.city, params.district, params.state));
    if (regional.length > 0) {
      const uniquePins = Array.from(new Set(regional.map((o) => o.pincode)));
      if (uniquePins.length === 1) {
        return {
          pinCode: uniquePins[0],
          pinCodeStatus: 'verified',
          pinCodeMessage: `Verified via India Post (${regional[0].name})`,
          pinCodeCandidates: regional.slice(0, 4).map((o) => ({
            pinCode: o.pincode,
            postOffice: o.name,
            district: o.district || o.block,
            state: o.state,
          })),
        };
      }
      return {
        pinCode: '',
        pinCodeStatus: 'verification_required',
        pinCodeMessage: 'PIN code verification required (multiple post offices matched)',
        pinCodeCandidates: regional.slice(0, 5).map((o) => ({
          pinCode: o.pincode,
          postOffice: o.name,
          district: o.district || o.block,
          state: o.state,
        })),
      };
    }
  }

  // 3) If sector number (e.g., "Sector 66") has no standalone PO in India Post, probe adjacent sectors in the exact same state & city/block
  const sectorMatch = `${params.sectorLocality} ${params.street}`.match(/\bSector\s*(\d{1,3})\b/i);
  if (sectorMatch && params.city && params.state) {
    const secNum = Number(sectorMatch[1]);
    const adjacent = [secNum - 1, secNum + 1, secNum - 2, secNum + 2].filter((n) => n > 0 && n <= 150);
    const hits: { name: string; district: string; block: string; state: string; pincode: string }[] = [];
    for (const adj of adjacent) {
      const found = await searchIndiaPostByName(`Sector ${adj}`);
      const regional = found.filter((o) => sameRegion(o, params.city, params.district, params.state));
      hits.push(...regional);
    }
    const uniquePins = Array.from(new Set(hits.map((h) => h.pincode)));
    if (uniquePins.length === 1) {
      // Confirm the single postal code returned covers that exact city/block
      return {
        pinCode: uniquePins[0],
        pinCodeStatus: 'verified',
        pinCodeMessage: `Matched postal zone via India Post (${hits[0].name})`,
        pinCodeCandidates: hits.slice(0, 4).map((o) => ({
          pinCode: o.pincode,
          postOffice: o.name,
          district: o.district || o.block,
          state: o.state,
        })),
      };
    }
    if (uniquePins.length > 1) {
      return {
        pinCode: '',
        pinCodeStatus: 'verification_required',
        pinCodeMessage: 'PIN code verification required — please select the matching post office',
        pinCodeCandidates: hits.slice(0, 5).map((o) => ({
          pinCode: o.pincode,
          postOffice: o.name,
          district: o.district || o.block,
          state: o.state,
        })),
      };
    }
  }

  return {
    pinCode: '',
    pinCodeStatus: 'verification_required',
    pinCodeMessage: cleanCandidate
      ? `PIN code verification required (provider tag ${cleanCandidate} could not be confirmed in India Post)`
      : 'PIN code verification required',
    pinCodeCandidates: [],
  };
}

// --- Provider 1: Google Maps Geocoding API (when GOOGLE_MAPS_API_KEY is configured) ---
async function queryGoogleGeocoding(query: string): Promise<GeocodedCandidate[]> {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return [];
  const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&region=in&key=${encodeURIComponent(key)}`;
  const data = await fetchJsonWithTimeout(url, undefined, 7000);
  if (data.status !== 'OK' || !Array.isArray(data.results)) return [];

  const results: GeocodedCandidate[] = [];
  for (const hit of data.results.slice(0, 6)) {
    const get = (t: string) => hit.address_components?.find((c: any) => c.types?.includes(t))?.long_name || '';
    const country = get('country') || 'India';
    const state = get('administrative_area_level_1');
    const district = get('administrative_area_level_2') || get('administrative_area_level_3');
    const city = get('locality') || district;
    const sectorLocality = get('sublocality_level_1') || get('sublocality') || get('neighborhood');
    const street = get('route');
    const buildingName = get('premise') || get('point_of_interest') || '';
    const houseNumber = get('street_number');
    const pinCodeRaw = get('postal_code');
    const locationType = hit.geometry?.location_type || '';
    const confidence = locationType === 'ROOFTOP' ? 'high' : locationType === 'RANGE_INTERPOLATED' ? 'medium' : 'low';

    const pinInfo = await resolveAndVerifyPin({
      candidatePin: pinCodeRaw,
      sectorLocality,
      street,
      city,
      district,
      state,
      providerIsAuthoritative: true,
    });

    results.push({
      displayName: hit.formatted_address,
      addressLine: hit.formatted_address,
      buildingName,
      unitFloorTower: '',
      houseNumber,
      street,
      sectorLocality,
      city,
      district,
      state,
      country,
      pinCode: pinInfo.pinCode,
      pinCodeStatus: pinInfo.pinCodeStatus,
      pinCodeMessage: pinInfo.pinCodeMessage,
      pinCodeCandidates: pinInfo.pinCodeCandidates,
      lat: Number(Number(hit.geometry.location.lat).toFixed(6)),
      lng: Number(Number(hit.geometry.location.lng).toFixed(6)),
      provider: 'google_geocoding',
      confidence,
      verificationStatus: confidence === 'high' && pinInfo.pinCodeStatus === 'verified' ? 'verified' : 'needs_review',
    });
  }
  return results;
}

// --- Provider 2: Mapbox Geocoding API (when MAPBOX_ACCESS_TOKEN is configured) ---
async function queryMapboxGeocoding(query: string): Promise<GeocodedCandidate[]> {
  const token = process.env.MAPBOX_ACCESS_TOKEN;
  if (!token) return [];
  const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?country=in&limit=6&access_token=${encodeURIComponent(token)}`;
  const data = await fetchJsonWithTimeout(url, undefined, 7000);
  if (!Array.isArray(data.features)) return [];

  const results: GeocodedCandidate[] = [];
  for (const f of data.features.slice(0, 6)) {
    const ctx: any[] = Array.isArray(f.context) ? f.context : [];
    const byPrefix = (prefix: string) => ctx.find((c) => String(c.id || '').startsWith(prefix))?.text || '';
    const city = byPrefix('place.') || byPrefix('locality.');
    const district = byPrefix('district.') || city;
    const state = byPrefix('region.');
    const sectorLocality = byPrefix('neighborhood.') || byPrefix('locality.');
    const rawPin = byPrefix('postcode.');
    const [lng, lat] = f.center || [];
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;

    const pinInfo = await resolveAndVerifyPin({
      candidatePin: rawPin,
      sectorLocality,
      street: '',
      city,
      district,
      state,
      providerIsAuthoritative: true,
    });

    const isExact = (f.relevance ?? 0) >= 0.85;
    results.push({
      displayName: String(f.place_name || query),
      addressLine: String(f.place_name || query),
      buildingName: String(f.text || ''),
      unitFloorTower: '',
      houseNumber: String(f.address || ''),
      street: '',
      sectorLocality,
      city,
      district,
      state,
      country: 'India',
      pinCode: pinInfo.pinCode,
      pinCodeStatus: pinInfo.pinCodeStatus,
      pinCodeMessage: pinInfo.pinCodeMessage,
      pinCodeCandidates: pinInfo.pinCodeCandidates,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      provider: 'mapbox_geocoding',
      confidence: isExact ? 'high' : 'medium',
      verificationStatus: isExact && pinInfo.pinCodeStatus === 'verified' ? 'verified' : 'needs_review',
    });
  }
  return results;
}

// --- Provider 3: Photon OpenStreetMap API (works live globally & across all Indian cities) ---
async function queryPhotonFeatures(query: string): Promise<any[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6&lang=en`;
  const data = await fetchJsonWithTimeout(url, { headers: { 'User-Agent': 'SmartCab-SaaS/1.0' } }, 7000);
  if (!Array.isArray(data?.features)) return [];
  // Prefer Indian results first when searching Indian addresses
  return data.features.sort((a: any, b: any) => {
    const aIn = a?.properties?.countrycode === 'IN' ? 1 : 0;
    const bIn = b?.properties?.countrycode === 'IN' ? 1 : 0;
    return bIn - aIn;
  });
}

async function mapPhotonFeature(f: any, parsed: ParsedIndianAddress): Promise<GeocodedCandidate | null> {
  const p = f?.properties || {};
  const coords = f?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const isBuilding = p.osm_key === 'building' || p.type === 'house' || p.osm_key === 'office' || p.osm_key === 'amenity';
  const buildingName = String(p.name || parsed.buildingName || '');
  const street = String(p.street || parsed.street || '');
  const city = String(p.city || p.town || p.village || parsed.city || '');
  const district = String(p.county || p.state_district || p.district || parsed.district || city).replace(/\s*Tahsil$/i, '').trim();
  const state = String(p.state || parsed.state || '');
  const country = String(p.country || 'India');
  const sectorFromStreet = /\b(?:sector|phase|block)\b/i.test(street) ? street : '';
  const sectorLocality = String(parsed.sectorLocality || sectorFromStreet || p.locality || p.district || '');

  const pinInfo = await resolveAndVerifyPin({
    candidatePin: String(p.postcode || parsed.pinCode || ''),
    sectorLocality,
    street,
    city,
    district,
    state,
    providerIsAuthoritative: false,
  });

  const displayParts = [
    p.name,
    p.street,
    p.locality && p.locality !== p.district ? p.locality : '',
    city,
    state,
    pinInfo.pinCode || '',
    country,
  ].filter(Boolean);
  const displayName = Array.from(new Set(displayParts)).join(', ');

  const confidence: 'high' | 'medium' | 'low' = isBuilding ? 'high' : street || sectorLocality ? 'medium' : 'low';
  const verificationStatus: LocationVerificationStatus =
    confidence === 'high' && pinInfo.pinCodeStatus === 'verified'
      ? 'verified'
      : 'needs_review';

  return {
    displayName,
    addressLine: parsed.raw || displayName,
    buildingName,
    unitFloorTower: parsed.unitFloorTower,
    houseNumber: parsed.houseNumber || String(p.housenumber || ''),
    street,
    sectorLocality,
    city,
    district,
    state,
    country,
    pinCode: pinInfo.pinCode,
    pinCodeStatus: pinInfo.pinCodeStatus,
    pinCodeMessage: pinInfo.pinCodeMessage,
    pinCodeCandidates: pinInfo.pinCodeCandidates,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    provider: 'photon_osm_indiapost',
    confidence,
    verificationStatus,
  };
}

export async function suggestAddresses(rawQuery: string): Promise<{ provider: string; parsed: ParsedIndianAddress; suggestions: GeocodedCandidate[] }> {
  const parsed = parseIndianAddress(rawQuery);
  const cacheKey = `${norm(parsed.searchQuery)}|${parsed.pinCode}`;
  const cached = SUGGEST_CACHE.get(cacheKey);
  if (cached && cached.length > 0) {
    return { provider: cached[0].provider, parsed, suggestions: cached };
  }

  // 1) Google Geocoding API (if configured)
  if (process.env.GOOGLE_MAPS_API_KEY) {
    try {
      const hits = await queryGoogleGeocoding(parsed.searchQuery);
      if (hits.length > 0) {
        const enriched = hits.map((h) => ({
          ...h,
          unitFloorTower: h.unitFloorTower || parsed.unitFloorTower,
          houseNumber: h.houseNumber || parsed.houseNumber,
          buildingName: h.buildingName || parsed.buildingName,
        }));
        boundedSet(SUGGEST_CACHE, cacheKey, enriched);
        return { provider: 'google_geocoding', parsed, suggestions: enriched };
      }
    } catch (err) {
      console.warn('Google geocoding suggest failed, falling back:', err instanceof Error ? err.message : String(err));
    }
  }

  // 2) Mapbox Geocoding API (if configured)
  if (process.env.MAPBOX_ACCESS_TOKEN) {
    try {
      const hits = await queryMapboxGeocoding(parsed.searchQuery);
      if (hits.length > 0) {
        const enriched = hits.map((h) => ({
          ...h,
          unitFloorTower: h.unitFloorTower || parsed.unitFloorTower,
          houseNumber: h.houseNumber || parsed.houseNumber,
          buildingName: h.buildingName || parsed.buildingName,
        }));
        boundedSet(SUGGEST_CACHE, cacheKey, enriched);
        return { provider: 'mapbox_geocoding', parsed, suggestions: enriched };
      }
    } catch (err) {
      console.warn('Mapbox geocoding suggest failed, falling back:', err instanceof Error ? err.message : String(err));
    }
  }

  // 3) Photon OSM + India Post PIN verification (tries progressively broader cleaned queries)
  const queriesToTry = [parsed.searchQuery, ...parsed.fallbackQueries];
  const rawFeatures: any[] = [];
  const seenOsm = new Set<string>();

  for (const q of queriesToTry) {
    if (!q || q.length < 3) continue;
    try {
      const features = await queryPhotonFeatures(q);
      for (const f of features) {
        const osmKey = `${f?.properties?.osm_type || ''}:${f?.properties?.osm_id || f?.geometry?.coordinates?.join(',')}`;
        if (!seenOsm.has(osmKey)) {
          seenOsm.add(osmKey);
          rawFeatures.push(f);
        }
      }
      // If we already found a strong building/Indian match, stop querying broader fallbacks
      if (rawFeatures.length >= 1 && (rawFeatures[0]?.properties?.osm_key === 'building' || rawFeatures.length >= 3)) {
        break;
      }
    } catch (err) {
      console.warn('Photon query error:', q, err instanceof Error ? err.message : String(err));
    }
  }

  const mapped: GeocodedCandidate[] = [];
  for (const f of rawFeatures.slice(0, 6)) {
    const item = await mapPhotonFeature(f, parsed);
    if (item) mapped.push(item);
  }

  if (mapped.length > 0) {
    boundedSet(SUGGEST_CACHE, cacheKey, mapped);
  }

  return {
    provider: mapped[0]?.provider || 'photon_osm_indiapost',
    parsed,
    suggestions: mapped,
  };
}

export async function verifyAddress(rawQuery: string): Promise<VerifyAddressResponse> {
  const { provider, parsed, suggestions } = await suggestAddresses(rawQuery);
  if (suggestions.length === 0) {
    return {
      status: 'failed',
      provider,
      parsed,
      primary: null,
      candidates: [],
      error: 'Could not verify this address. Refine the building/sector/city name or pin the exact location on the map.',
    };
  }

  const primary = suggestions[0];
  return {
    status: primary.verificationStatus,
    provider: primary.provider,
    parsed,
    primary,
    candidates: suggestions,
  };
}

export async function reverseGeocode(lat: number, lng: number): Promise<GeocodedCandidate | null> {
  if (process.env.GOOGLE_MAPS_API_KEY) {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(process.env.GOOGLE_MAPS_API_KEY)}`;
      const data = await fetchJsonWithTimeout(url, undefined, 6000);
      const hit = data?.results?.[0];
      if (hit) {
        const get = (t: string) => hit.address_components?.find((c: any) => c.types?.includes(t))?.long_name || '';
        const pinInfo = await resolveAndVerifyPin({
          candidatePin: get('postal_code'),
          sectorLocality: get('sublocality_level_1') || get('sublocality'),
          street: get('route'),
          city: get('locality') || get('administrative_area_level_2'),
          district: get('administrative_area_level_2'),
          state: get('administrative_area_level_1'),
          providerIsAuthoritative: true,
        });
        return {
          displayName: hit.formatted_address,
          addressLine: hit.formatted_address,
          buildingName: get('premise') || '',
          unitFloorTower: '',
          houseNumber: get('street_number') || '',
          street: get('route') || '',
          sectorLocality: get('sublocality_level_1') || get('sublocality') || '',
          city: get('locality') || get('administrative_area_level_2'),
          district: get('administrative_area_level_2'),
          state: get('administrative_area_level_1'),
          country: get('country') || 'India',
          pinCode: pinInfo.pinCode,
          pinCodeStatus: pinInfo.pinCodeStatus,
          pinCodeMessage: pinInfo.pinCodeMessage,
          pinCodeCandidates: pinInfo.pinCodeCandidates,
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          provider: 'google_geocoding',
          confidence: 'high',
          verificationStatus: pinInfo.pinCodeStatus === 'verified' ? 'verified' : 'needs_review',
        };
      }
    } catch {
      // fall through to Photon reverse
    }
  }

  try {
    const url = `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&lang=en`;
    const data = await fetchJsonWithTimeout(url, { headers: { 'User-Agent': 'SmartCab-SaaS/1.0' } }, 6500);
    const f = data?.features?.[0];
    if (!f) return null;
    return await mapPhotonFeature(f, parseIndianAddress(''));
  } catch {
    return null;
  }
}

export function getActiveGeocodingProviderLabel(): string {
  if (process.env.GOOGLE_MAPS_API_KEY) return 'Google Maps Geocoding API + India Post PIN Verification';
  if (process.env.MAPBOX_ACCESS_TOKEN) return 'Mapbox Geocoding API + India Post PIN Verification';
  return 'Photon (OpenStreetMap) + India Post PIN Verification';
}
