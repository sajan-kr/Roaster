import { normalizeIndianPin, parseIndianAddress, type ParsedIndianAddress } from '../src/lib/addressParser.ts';
import type { EmployeeVerificationStatus, GeocodePrecision } from '../src/lib/types.ts';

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
  precision: GeocodePrecision;
  /** Legacy 3-state status for Office & backwards compatibility */
  verificationStatus: LocationVerificationStatus;
  /** Strict 5-state employee verification status */
  strictStatus: EmployeeVerificationStatus;
  verificationReason: string;
  distanceFromOfficeKm?: number;
  matches: {
    cityMatch: boolean;
    stateMatch: boolean;
    pinMatch: boolean;
    localityMatch: boolean;
    withinIndia: boolean;
  };
}

export interface VerifyAddressOptions {
  expectedCity?: string;
  expectedState?: string;
  expectedPinCode?: string;
  expectedLocality?: string;
  referenceLat?: number;
  referenceLng?: number;
  maxDistanceFromOfficeKm?: number;
}

export interface VerifyAddressResponse {
  status: LocationVerificationStatus;
  strictStatus: EmployeeVerificationStatus;
  verificationReason: string;
  provider: string;
  parsed: ParsedIndianAddress;
  primary: GeocodedCandidate | null;
  candidates: GeocodedCandidate[];
  error?: string;
}

const PIN_CACHE = new Map<
  string,
  { valid: boolean; offices: { name: string; district: string; block: string; state: string; pincode: string }[] }
>();
const PO_SEARCH_CACHE = new Map<
  string,
  { name: string; district: string; block: string; state: string; pincode: string }[]
>();
const SUGGEST_CACHE = new Map<string, GeocodedCandidate[]>();

function boundedSet<K, V>(map: Map<K, V>, key: K, val: V, max = 400) {
  if (map.size >= max) {
    const first = map.keys().next().value;
    if (first !== undefined) map.delete(first);
  }
  map.set(key, val);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithTimeout(url: string, init?: RequestInit, timeoutMs = 6500, retries = 2): Promise<any> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        clearTimeout(timer);
        await sleep(350 * (attempt + 1) + Math.floor(Math.random() * 150));
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      clearTimeout(timer);
      if (attempt < retries) {
        await sleep(300 * (attempt + 1));
        continue;
      }
      throw lastErr;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

function norm(s?: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isWithinIndia(lat: number, lng: number): boolean {
  return lat >= 6 && lat <= 38.5 && lng >= 68 && lng <= 98;
}

// Known twin-city / metro alias equivalence for strict city checking (not hardcoded coords!)
function citiesEquivalent(a: string, b: string): boolean {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const aliasGroups = [
    ['mohali', 'sas nagar', 's a s nagar', 'sahibzada ajit singh nagar', 'ajitsingh nagar'],
    ['gurugram', 'gurgaon'],
    ['bengaluru', 'bangalore'],
    ['mumbai', 'bombay'],
    ['kolkata', 'calcutta'],
    ['chennai', 'madras'],
    ['prayagraj', 'allahabad'],
    ['vadodara', 'baroda'],
    ['pune', 'poona'],
    ['new delhi', 'delhi'],
  ];
  return aliasGroups.some((grp) => grp.some((g) => na.includes(g)) && grp.some((g) => nb.includes(g)));
}

function sameRegion(
  office: { state: string; district: string; block: string },
  city: string,
  district: string,
  state: string
): boolean {
  if (state && norm(office.state) && norm(office.state) !== norm(state)) {
    return false;
  }
  const regionHay = `${norm(office.district)} ${norm(office.block)}`;
  const needles = [norm(city), norm(district)].filter((x) => x.length >= 3);
  if (needles.length === 0) return true;
  return needles.some(
    (n) =>
      regionHay.includes(n) ||
      citiesEquivalent(n, office.district) ||
      citiesEquivalent(n, office.block)
  );
}

function evaluateCandidateStrictness(
  candidate: Omit<GeocodedCandidate, 'strictStatus' | 'verificationReason' | 'verificationStatus' | 'matches' | 'distanceFromOfficeKm'>,
  parsed: ParsedIndianAddress,
  opts: VerifyAddressOptions = {}
): {
  strictStatus: EmployeeVerificationStatus;
  verificationStatus: LocationVerificationStatus;
  verificationReason: string;
  matches: GeocodedCandidate['matches'];
  distanceFromOfficeKm?: number;
} {
  const withinIndia = isWithinIndia(candidate.lat, candidate.lng);
  const expectedCity = opts.expectedCity || parsed.city;
  const expectedState = opts.expectedState || parsed.state;
  const expectedPin = normalizeIndianPin(opts.expectedPinCode || parsed.pinCode);
  const expectedLocality = opts.expectedLocality || parsed.sectorLocality || parsed.buildingName;

  const candCityHay = [candidate.city, candidate.district, candidate.displayName].join(' ');
  // When the geocoder returned a specific city/town/municipality, compare strictly against candidate.city
  // so distinct cities sharing a district (e.g. Zirakpur vs Mohali inside SAS Nagar district) NEVER match!
  const cityMatch = !expectedCity
    ? Boolean(candidate.city)
    : candidate.city
    ? citiesEquivalent(expectedCity, candidate.city)
    : Boolean(candidate.district && citiesEquivalent(expectedCity, candidate.district));

  const stateMatch = !expectedState
    ? Boolean(candidate.state)
    : candidate.state
    ? norm(candidate.state) === norm(expectedState)
    : norm(candidate.displayName).includes(norm(expectedState));

  const pinMatch = !expectedPin
    ? candidate.pinCodeStatus === 'verified'
    : Boolean(candidate.pinCode && candidate.pinCode === expectedPin);

  // Validate strictly against ONLY what the geocoder actually returned (never input parsed.* fields!)
  const normDisplay = norm([candidate.buildingName, candidate.street, candidate.sectorLocality, candidate.displayName].join(' '));
  const rawLocHay = [candidate.buildingName, candidate.street, candidate.sectorLocality, candidate.displayName].join(' ');

  // 1) Explicit Sector number & suffix check (prevents Sector 70 matching Sector 69, Sector 71 vs 82, Sector 66B vs 66A)
  const expSectorMatch = (parsed.raw || expectedLocality || '').match(/\b(?:sector|sec\.?)\s*[-–—]?\s*(\d{1,3}[a-z]?)\b/i);
  const candSectorMatches = Array.from(rawLocHay.matchAll(/\b(?:sector|sec\.?)\s*[-–—]?\s*(\d{1,3}[a-z]?)\b/gi));
  const expSectorFull = expSectorMatch ? expSectorMatch[1].toLowerCase() : '';
  const expSectorNum = expSectorFull.replace(/[^0-9]/g, '');
  const candSectorList = candSectorMatches.map((m) => ({
    full: m[1].toLowerCase(),
    num: m[1].toLowerCase().replace(/[^0-9]/g, ''),
  }));
  const exactSectorHit = expSectorNum
    ? candSectorList.find((c) => c.num === expSectorNum && (expSectorFull.length === expSectorNum.length || c.full === expSectorFull || c.full.length === c.num.length))
    : undefined;
  const candSectorMatch = candSectorMatches[0];
  const sectorMismatch = Boolean(
    expSectorFull && candSectorList.length > 0 && !candSectorList.some((c) => c.num === expSectorNum)
  );
  const sectorSuffixMismatch = Boolean(
    expSectorFull &&
      expSectorFull.length > expSectorNum.length &&
      candSectorList.some((c) => c.num === expSectorNum && c.full.length > c.num.length && c.full !== expSectorFull)
  );

  // 1b) Explicit Block-letter check (prevents I-Block matching C-Block in Aerocity, etc.)
  const expBlockMatch = (parsed.raw || expectedLocality || '').match(/\b(?:([a-z])[\s-]?block|block[\s-]?([a-z0-9]+))\b/i);
  const candBlockMatch = rawLocHay.match(/\b(?:([a-z])[\s-]?block|block[\s-]?([a-z0-9]+))\b/i);
  const expBlock = (expBlockMatch?.[1] || expBlockMatch?.[2] || '').toLowerCase();
  const candBlock = (candBlockMatch?.[1] || candBlockMatch?.[2] || '').toLowerCase();
  const blockMismatch = Boolean(expBlock && candBlock && expBlock !== candBlock);

  // 2) Distinguishing locality / society / building tokens (exclude generic words)
  const GENERIC_TOKENS = new Set([
    'sector', 'sec', 'phase', 'block', 'pocket', 'ward', 'city', 'town', 'village',
    'road', 'rd', 'street', 'st', 'gali', 'marg', 'lane', 'avenue', 'highway', 'chowk',
    'near', 'nearby', 'opp', 'opposite', 'behind', 'next', 'the', 'and', 'for', 'india',
    'unit', 'floor', 'tower', 'towers', 'flat', 'house', 'plot', 'no', 'api', 'new', 'old',
    'estate', 'colony', 'society', 'soc', 'enclave', 'greens', 'gardens', 'villas',
    'heights', 'residency', 'apartments', 'apartment', 'complex', 'plaza', 'business',
    'park', 'campus', 'center', 'centre', 'homes', 'home', 'mahali', 'mohali', 'chandigarh',
    'zirakpur', 'kharar', 'panchkula', 'punjab', 'haryana', 'delhi', 'himachal', 'pradesh',
    'sahibzada', 'ajit', 'singh', 'nagar', 'sas',
  ]);
  const rawExpectedTokens = norm([parsed.buildingName, parsed.sectorLocality, opts.expectedLocality].filter(Boolean).join(' '))
    .split(' ')
    .filter((t) => t.length >= 3 && !GENERIC_TOKENS.has(t) && !/^\d+$/.test(t));
  const uniqueDistTokens = Array.from(new Set(rawExpectedTokens));
  const matchedDistTokens = uniqueDistTokens.filter((t) => normDisplay.includes(t));
  const sectorMatches = !expSectorNum || (!sectorMismatch && !sectorSuffixMismatch && Boolean(exactSectorHit));
  const localityMatch =
    !sectorMismatch &&
    !sectorSuffixMismatch &&
    !blockMismatch &&
    (uniqueDistTokens.length > 0
      ? matchedDistTokens.length > 0 && (expSectorNum ? sectorMatches : true)
      : expSectorNum
      ? sectorMatches
      : candidate.precision !== 'city' && candidate.precision !== 'unknown');

  let distanceFromOfficeKm: number | undefined;
  const maxDist = opts.maxDistanceFromOfficeKm ?? 80;
  if (
    typeof opts.referenceLat === 'number' &&
    typeof opts.referenceLng === 'number' &&
    Number.isFinite(opts.referenceLat) &&
    Number.isFinite(opts.referenceLng) &&
    !(opts.referenceLat === 0 && opts.referenceLng === 0)
  ) {
    distanceFromOfficeKm = Number(haversineKm(opts.referenceLat, opts.referenceLng, candidate.lat, candidate.lng).toFixed(2));
  }

  const matches = { cityMatch, stateMatch, pinMatch, localityMatch, withinIndia };

  if (!withinIndia && /india/i.test(candidate.country || parsed.country || 'India')) {
    return {
      strictStatus: 'failed',
      verificationStatus: 'failed',
      verificationReason: `Coordinates (${candidate.lat.toFixed(4)}, ${candidate.lng.toFixed(4)}) fall outside India.`,
      matches,
      distanceFromOfficeKm,
    };
  }

  if (distanceFromOfficeKm !== undefined && distanceFromOfficeKm > maxDist) {
    return {
      strictStatus: 'failed',
      verificationStatus: 'failed',
      verificationReason: `Rejected: returned location is ${distanceFromOfficeKm} km from the selected office (outside ${maxDist} km service area).`,
      matches,
      distanceFromOfficeKm,
    };
  }

  // Reject explicit state mismatch immediately (e.g. Himachal Pradesh or Haryana for a Punjab address!)
  if (expectedState && candidate.state && !stateMatch) {
    return {
      strictStatus: 'failed',
      verificationStatus: 'failed',
      verificationReason: `Rejected: state mismatch (expected "${expectedState}", geocoder returned "${candidate.state}").`,
      matches,
      distanceFromOfficeKm,
    };
  }

  // NEVER auto-verify city-only coordinates!
  if (candidate.precision === 'city' || candidate.precision === 'unknown') {
    return {
      strictStatus: 'needs_review',
      verificationStatus: 'needs_review',
      verificationReason: 'Matched city/area center only — insufficient street or locality precision.',
      matches,
      distanceFromOfficeKm,
    };
  }

  if (sectorMismatch || sectorSuffixMismatch) {
    return {
      strictStatus: 'needs_review',
      verificationStatus: 'needs_review',
      verificationReason: `Sector mismatch: address mentions Sector ${expSectorMatch![1]}, geocoder matched Sector ${candSectorMatch?.[1] || 'unknown'}.`,
      matches,
      distanceFromOfficeKm,
    };
  }

  if (blockMismatch) {
    return {
      strictStatus: 'needs_review',
      verificationStatus: 'needs_review',
      verificationReason: `Block mismatch: address mentions Block ${expBlock.toUpperCase()}, geocoder matched Block ${candBlock.toUpperCase()}.`,
      matches,
      distanceFromOfficeKm,
    };
  }

  if (expectedCity && !cityMatch) {
    return {
      strictStatus: 'needs_review',
      verificationStatus: 'needs_review',
      verificationReason: `City mismatch: expected "${expectedCity}", found "${candidate.city || candidate.district || 'unknown'}".`,
      matches,
      distanceFromOfficeKm,
    };
  }

  if (expectedPin && candidate.pinCode && candidate.pinCode !== expectedPin) {
    return {
      strictStatus: 'needs_review',
      verificationStatus: 'needs_review',
      verificationReason: `PIN code mismatch: expected ${expectedPin}, geocoder matched ${candidate.pinCode}.`,
      matches,
      distanceFromOfficeKm,
    };
  }

  // Strict check: if distinguishing building/society name was provided but NOT matched, do NOT auto-verify!
  if (uniqueDistTokens.length > 0 && matchedDistTokens.length === 0) {
    return {
      strictStatus: 'needs_review',
      verificationStatus: 'needs_review',
      verificationReason: `Could not confirm "${uniqueDistTokens.join(' / ')}" in returned location (${candidate.displayName}). Verify or pin on map.`,
      matches,
      distanceFromOfficeKm,
    };
  }

  // Strict Automatically Verified criteria:
  // Exact building/rooftop/street match + city match + state match + locality & sector match + verified PIN
  if (
    (candidate.precision === 'rooftop' || candidate.precision === 'street') &&
    cityMatch &&
    (!expectedState || stateMatch) &&
    localityMatch &&
    (!expectedPin || pinMatch) &&
    candidate.pinCodeStatus === 'verified'
  ) {
    return {
      strictStatus: 'auto_verified',
      verificationStatus: 'verified',
      verificationReason: `Matched ${candidate.precision === 'rooftop' ? 'building/pin' : 'street'} level in ${candidate.city || expectedCity}${candidate.pinCode ? ` (PIN ${candidate.pinCode} verified)` : ''}.`,
      matches,
      distanceFromOfficeKm,
    };
  }

  // Exact building/rooftop match with verified city/state/locality even if India Post couldn't confirm a PIN
  if (candidate.precision === 'rooftop' && cityMatch && localityMatch && (!expectedPin || pinMatch)) {
    return {
      strictStatus: 'approximate',
      verificationStatus: 'needs_review',
      verificationReason:
        candidate.pinCodeStatus === 'verified'
          ? 'Building matched; confirm exact pickup gate on map.'
          : candidate.pinCodeMessage || 'Building matched, but PIN code verification is required.',
      matches,
      distanceFromOfficeKm,
    };
  }

  // Locality/sector/sub-locality level match inside expected city/state
  if (candidate.precision === 'locality' && cityMatch && (!expectedState || stateMatch)) {
    return {
      strictStatus: localityMatch ? 'approximate' : 'needs_review',
      verificationStatus: 'needs_review',
      verificationReason: localityMatch
        ? `Matched locality/sector (${candidate.sectorLocality || candidate.street || candidate.city})${candidate.pinCode ? `, PIN ${candidate.pinCode}` : ''}. Confirm exact pickup pin on map.`
        : `Matched a different locality in ${candidate.city || expectedCity}; review pin location.`,
      matches,
      distanceFromOfficeKm,
    };
  }

  void candCityHay;

  return {
    strictStatus: 'needs_review',
    verificationStatus: 'needs_review',
    verificationReason: candidate.pinCodeMessage || 'Match requires manual verification on the map.',
    matches,
    distanceFromOfficeKm,
  };
}

interface PostOfficeRecord {
  name: string;
  district: string;
  block: string;
  state: string;
  pincode: string;
}

/**
 * Validates a 6-digit Indian PIN code against the official India Post API.
 */
export async function validatePinWithIndiaPost(pinCode: string): Promise<{ valid: boolean; offices: PostOfficeRecord[] }> {
  const pin = normalizeIndianPin(pinCode);
  if (!pin) return { valid: false, offices: [] };
  const hit = PIN_CACHE.get(pin);
  if (hit) return hit;
  try {
    const data = await fetchJsonWithTimeout(`https://api.postalpincode.in/pincode/${encodeURIComponent(pin)}`, undefined, 5000, 1);
    const first = Array.isArray(data) ? data[0] : null;
    if (first?.Status === 'Success' && Array.isArray(first.PostOffice) && first.PostOffice.length > 0) {
      const offices: PostOfficeRecord[] = first.PostOffice.map((p: any) => ({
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

async function searchIndiaPostByName(query: string): Promise<PostOfficeRecord[]> {
  const key = norm(query);
  if (!key || key.length < 3) return [];
  const hit = PO_SEARCH_CACHE.get(key);
  if (hit) return hit;
  try {
    const data = await fetchJsonWithTimeout(
      `https://api.postalpincode.in/postoffice/${encodeURIComponent(query.trim())}`,
      undefined,
      5000,
      1
    );
    const first = Array.isArray(data) ? data[0] : null;
    if (first?.Status === 'Success' && Array.isArray(first.PostOffice)) {
      const offices: PostOfficeRecord[] = first.PostOffice.map((p: any) => ({
        name: String(p.Name || ''),
        district: String(p.District || ''),
        block: String(p.Block || ''),
        state: String(p.State || ''),
        pincode: String(p.Pincode || ''),
      })).filter((p: PostOfficeRecord) => normalizeIndianPin(p.pincode));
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

  const searchTerms: string[] = [];
  if (params.sectorLocality) {
    const cleanSector = params.sectorLocality.replace(/\s+[A-Za-z]$/, '').trim();
    searchTerms.push(params.sectorLocality);
    if (cleanSector !== params.sectorLocality) searchTerms.push(cleanSector);
  }
  if (params.street) {
    const cleanStreet = params.street.replace(/\s+[A-Za-z]$/, '').trim();
    searchTerms.push(params.street);
    if (cleanStreet !== params.street) searchTerms.push(cleanStreet);
  }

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
        pinCodeMessage: 'PIN code verification required — select the matching post office',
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

// --- Provider 1: Google Maps Geocoding API ---
async function queryGoogleGeocoding(
  query: string,
  parsed: ParsedIndianAddress,
  opts: VerifyAddressOptions = {}
): Promise<GeocodedCandidate[]> {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return [];
  const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&region=in&key=${encodeURIComponent(key)}`;
  const data = await fetchJsonWithTimeout(url, undefined, 7000, 1);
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
    const types: string[] = Array.isArray(hit.types) ? hit.types : [];

    const precision: GeocodePrecision =
      locationType === 'ROOFTOP'
        ? 'rooftop'
        : locationType === 'RANGE_INTERPOLATED' || types.includes('route')
        ? 'street'
        : types.includes('sublocality') || types.includes('neighborhood')
        ? 'locality'
        : types.includes('postal_code')
        ? 'pin'
        : types.includes('locality') || types.includes('administrative_area_level_2')
        ? 'city'
        : 'unknown';

    const confidence: 'high' | 'medium' | 'low' =
      precision === 'rooftop' ? 'high' : precision === 'street' || precision === 'locality' ? 'medium' : 'low';

    const pinInfo = await resolveAndVerifyPin({
      candidatePin: pinCodeRaw,
      sectorLocality,
      street,
      city,
      district,
      state,
      providerIsAuthoritative: true,
    });

    const base = {
      displayName: hit.formatted_address,
      addressLine: parsed.raw || hit.formatted_address,
      buildingName: buildingName || '',
      unitFloorTower: parsed.unitFloorTower,
      houseNumber: houseNumber || '',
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
      precision,
    };
    const verdict = evaluateCandidateStrictness(base, parsed, opts);
    results.push({ ...base, ...verdict });
  }
  return results;
}

// --- Provider 2: Mapbox Geocoding API ---
async function queryMapboxGeocoding(
  query: string,
  parsed: ParsedIndianAddress,
  opts: VerifyAddressOptions = {}
): Promise<GeocodedCandidate[]> {
  const token = process.env.MAPBOX_ACCESS_TOKEN;
  if (!token) return [];
  const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?country=in&limit=6&access_token=${encodeURIComponent(token)}`;
  const data = await fetchJsonWithTimeout(url, undefined, 7000, 1);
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

    const placeTypes: string[] = Array.isArray(f.place_type) ? f.place_type : [];
    const precision: GeocodePrecision =
      placeTypes.includes('address') || placeTypes.includes('poi')
        ? 'rooftop'
        : placeTypes.includes('neighborhood') || placeTypes.includes('locality')
        ? 'locality'
        : placeTypes.includes('postcode')
        ? 'pin'
        : placeTypes.includes('place') || placeTypes.includes('district')
        ? 'city'
        : 'unknown';

    const pinInfo = await resolveAndVerifyPin({
      candidatePin: rawPin,
      sectorLocality,
      street: '',
      city,
      district,
      state,
      providerIsAuthoritative: true,
    });

    const isExact = (f.relevance ?? 0) >= 0.85 && precision === 'rooftop';
    const base = {
      displayName: String(f.place_name || query),
      addressLine: parsed.raw || String(f.place_name || query),
      buildingName: String(f.text || ''),
      unitFloorTower: parsed.unitFloorTower,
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
      confidence: (isExact ? 'high' : precision === 'city' ? 'low' : 'medium') as 'high' | 'medium' | 'low',
      precision,
    };
    const verdict = evaluateCandidateStrictness(base, parsed, opts);
    results.push({ ...base, ...verdict });
  }
  return results;
}

// --- Provider 3A: OpenStreetMap Nominatim (primary free real geocoder) ---
const NOMINATIM_BASE = (process.env.NOMINATIM_BASE_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
const NOMINATIM_UA = process.env.NOMINATIM_USER_AGENT || 'SmartCab-Employee-Roster/1.0 (ops@smartcab.app)';
let lastNominatimCallMs = 0;

async function nominatimThrottle() {
  const minGapMs = 1050;
  const elapsed = Date.now() - lastNominatimCallMs;
  if (elapsed < minGapMs) {
    await sleep(minGapMs - elapsed);
  }
  lastNominatimCallMs = Date.now();
}

async function queryNominatimRaw(
  query: string,
  bias?: { lat: number; lng: number }
): Promise<any[]> {
  await nominatimThrottle();
  let viewboxParams = '';
  if (bias && Number.isFinite(bias.lat) && Number.isFinite(bias.lng) && !(bias.lat === 0 && bias.lng === 0)) {
    const dLat = 0.45;
    const dLng = 0.55;
    const left = (bias.lng - dLng).toFixed(4);
    const right = (bias.lng + dLng).toFixed(4);
    const top = (bias.lat + dLat).toFixed(4);
    const bottom = (bias.lat - dLat).toFixed(4);
    viewboxParams = `&viewbox=${left},${top},${right},${bottom}&bounded=0`;
  }
  const url = `${NOMINATIM_BASE}/search?q=${encodeURIComponent(query)}&format=jsonv2&addressdetails=1&limit=6&countrycodes=in&accept-language=en${viewboxParams}`;
  const data = await fetchJsonWithTimeout(
    url,
    { headers: { 'User-Agent': NOMINATIM_UA, Accept: 'application/json' } },
    8500,
    1
  );
  return Array.isArray(data) ? data : [];
}

function classifyNominatimPrecision(r: Record<string, any>): GeocodePrecision {
  const cls = String(r.category || r.class || '').toLowerCase();
  const type = String(r.type || '').toLowerCase();
  const addr = r.address || {};

  if (
    addr.house_number ||
    ['building', 'office', 'amenity', 'shop', 'tourism', 'leisure', 'healthcare'].includes(cls) ||
    ['house', 'apartments', 'residential', 'building', 'commercial', 'retail', 'school', 'hospital', 'college'].includes(type)
  ) {
    return type === 'residential' && !r.name && !addr.building ? 'locality' : 'rooftop';
  }
  if (cls === 'highway' || ['road', 'residential', 'primary', 'secondary', 'tertiary', 'unclassified', 'service'].includes(type)) {
    return 'street';
  }
  if (
    ['suburb', 'neighbourhood', 'neighborhood', 'quarter', 'hamlet', 'village', 'locality', 'allotments', 'isolated_dwelling', 'residential'].includes(type) ||
    addr.suburb ||
    addr.neighbourhood ||
    addr.quarter ||
    addr.village
  ) {
    if (['city', 'town', 'administrative', 'county', 'state'].includes(type) && !addr.suburb && !addr.neighbourhood && !addr.quarter) {
      return 'city';
    }
    return 'locality';
  }
  if (type === 'postcode') return 'pin';
  if (['city', 'town', 'administrative', 'county', 'state'].includes(type)) return 'city';
  return 'unknown';
}

async function mapNominatimResult(
  r: any,
  parsed: ParsedIndianAddress,
  opts: VerifyAddressOptions = {}
): Promise<GeocodedCandidate | null> {
  const lat = Number(r?.lat);
  const lng = Number(r?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const a = r.address || {};
  const precision = classifyNominatimPrecision(r);
  // Keep strictly what Nominatim actually returned — NEVER fall back to parsed input fields
  // (doing so previously caused false self-matches like Zirakpur->Mohali and Manav Enclave->Sunny Enclave!).
  const buildingName = String(a.building || a.office || a.amenity || a.shop || r.name || '');
  const street = String(a.road || '');
  const city = String(
    a.city || a.town || a.municipality || a.city_district || a.village || ''
  );
  const district = String(a.state_district || a.county || a.district || '')
    .replace(/\s*(?:Tahsil|Tehsil|District)$/i, '')
    .trim();
  const state = String(a.state || '');
  const country = String(a.country || 'India');
  const sectorLocality = String(
    a.neighbourhood || a.suburb || a.quarter || a.residential || a.hamlet || ''
  );

  // Only verify PIN returned by Nominatim (never silently inject the input PIN into a wrong match!)
  const rawPin = String(a.postcode || '');
  const shouldVerifyPin = Boolean(rawPin) || precision === 'rooftop' || precision === 'street';
  const pinInfo = shouldVerifyPin
    ? await resolveAndVerifyPin({
        candidatePin: rawPin,
        sectorLocality,
        street,
        city,
        district,
        state,
        providerIsAuthoritative: false,
      })
    : {
        pinCode: normalizeIndianPin(rawPin),
        pinCodeStatus: 'missing' as PinCodeStatus,
        pinCodeMessage: 'PIN code not returned by map provider.',
        pinCodeCandidates: [],
      };

  const confidence: 'high' | 'medium' | 'low' =
    precision === 'rooftop'
      ? 'high'
      : precision === 'street' || precision === 'locality'
      ? 'medium'
      : 'low';

  const base = {
    displayName: String(r.display_name || ''),
    addressLine: parsed.raw || String(r.display_name || ''),
    buildingName,
    unitFloorTower: parsed.unitFloorTower,
    houseNumber: parsed.houseNumber || String(a.house_number || ''),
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
    provider: 'nominatim_osm_indiapost',
    confidence,
    precision,
  };
  const verdict = evaluateCandidateStrictness(base, parsed, opts);
  return { ...base, ...verdict };
}

// --- Provider 3B: Photon OpenStreetMap API (fallback if reachable) ---
async function queryPhotonFeatures(query: string, bias?: { lat: number; lng: number }): Promise<any[]> {
  const biasParams =
    bias && Number.isFinite(bias.lat) && Number.isFinite(bias.lng) && !(bias.lat === 0 && bias.lng === 0)
      ? `&lat=${bias.lat.toFixed(4)}&lon=${bias.lng.toFixed(4)}`
      : '';
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6&lang=en${biasParams}`;
  const data = await fetchJsonWithTimeout(url, { headers: { 'User-Agent': NOMINATIM_UA } }, 3500, 0);
  if (!Array.isArray(data?.features)) return [];
  return data.features.sort((a: any, b: any) => {
    const aIn = a?.properties?.countrycode === 'IN' ? 1 : 0;
    const bIn = b?.properties?.countrycode === 'IN' ? 1 : 0;
    return bIn - aIn;
  });
}

function classifyPhotonPrecision(p: Record<string, any>): GeocodePrecision {
  const osmKey = String(p.osm_key || '').toLowerCase();
  const osmVal = String(p.osm_value || '').toLowerCase();
  const type = String(p.type || '').toLowerCase();

  if (
    type === 'house' ||
    osmKey === 'building' ||
    osmKey === 'office' ||
    osmKey === 'amenity' ||
    osmKey === 'shop' ||
    osmKey === 'tourism'
  ) {
    return 'rooftop';
  }
  if (type === 'street' || osmKey === 'highway') {
    return 'street';
  }
  if (
    type === 'district' ||
    type === 'locality' ||
    ['suburb', 'neighbourhood', 'neighborhood', 'quarter', 'residential', 'allotments', 'hamlet', 'village'].includes(osmVal) ||
    p.district ||
    p.locality
  ) {
    if (type === 'city' || osmVal === 'city' || osmVal === 'town' || osmVal === 'administrative') {
      return 'city';
    }
    return 'locality';
  }
  if (type === 'city' || osmVal === 'city' || osmVal === 'town' || osmVal === 'state') {
    return 'city';
  }
  if (osmKey === 'place') {
    return osmVal === 'city' || osmVal === 'town' ? 'city' : 'locality';
  }
  return 'unknown';
}

async function mapPhotonFeature(
  f: any,
  parsed: ParsedIndianAddress,
  opts: VerifyAddressOptions = {}
): Promise<GeocodedCandidate | null> {
  const p = f?.properties || {};
  const coords = f?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const precision = classifyPhotonPrecision(p);
  const buildingName = String(p.name || '');
  const street = String(p.street || '');
  const city = String(p.city || p.town || p.village || '');
  const district = String(p.county || p.state_district || p.district || '')
    .replace(/\s*Tahsil$/i, '')
    .trim();
  const state = String(p.state || '');
  const country = String(p.country || 'India');
  const sectorFromStreet = /\b(?:sector|phase|block)\b/i.test(street) ? street : '';
  const sectorLocality = String(
    p.locality || p.district || sectorFromStreet || ''
  );

  const pinInfo = await resolveAndVerifyPin({
    candidatePin: String(p.postcode || ''),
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
    p.district && p.district !== p.name && p.district !== city ? p.district : '',
    city,
    state,
    pinInfo.pinCode || '',
    country,
  ].filter(Boolean);
  const displayName = Array.from(new Set(displayParts)).join(', ');

  const confidence: 'high' | 'medium' | 'low' =
    precision === 'rooftop'
      ? 'high'
      : precision === 'street' || precision === 'locality'
      ? 'medium'
      : 'low';

  const base = {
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
    precision,
  };
  const verdict = evaluateCandidateStrictness(base, parsed, opts);
  return { ...base, ...verdict };
}

function buildSearchStrategies(rawQuery: string, parsed: ParsedIndianAddress, opts: VerifyAddressOptions): string[] {
  const city = opts.expectedCity || parsed.city;
  const state = opts.expectedState || parsed.state || '';
  const pin = normalizeIndianPin(opts.expectedPinCode || parsed.pinCode);
  const locality = opts.expectedLocality || parsed.sectorLocality;
  const secMatch = (rawQuery || '').match(/\b(?:sector|sec\.?)\s*[-–—]?\s*(\d{1,3})([a-z]?)\b/i);
  const sectorClean = secMatch ? `Sector ${secMatch[1]}${secMatch[2] || ''}` : '';
  const sectorParent = secMatch && secMatch[2] ? `Sector ${secMatch[1]}` : '';

  const commaParts = (rawQuery || '')
    .split(',')
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 3);
  // Drop a very specific colony/house prefix (e.g. "LIC Colony, Mundi Kharar, Mohali, Punjab" -> "Mundi Kharar, Punjab, India")
  const strategySecondSegment =
    commaParts.length >= 2 &&
    !/^(india|punjab|haryana|chandigarh|\d{6})$/i.test(commaParts[1]) &&
    commaParts[1].toLowerCase() !== (city || '').toLowerCase()
      ? `${commaParts[1]}${state ? `, ${state}` : ''}, India`
      : '';

  const strategyFull = parsed.searchQuery;
  const strategyBldgCity = parsed.buildingName && city ? `${parsed.buildingName}, ${city}${state ? `, ${state}` : ''}, India` : '';
  const strategySectorPin = sectorClean && city && pin ? `${sectorClean}, ${city}, ${pin}, India` : '';
  const strategySectorCity = sectorClean && city ? `${sectorClean}, ${city}${state ? `, ${state}` : ''}, India` : '';
  const strategySectorParentCity = sectorParent && city ? `${sectorParent}, ${city}${state ? `, ${state}` : ''}, India` : '';
  const strategyLocalityCity = locality && city ? `${locality}, ${city}${state ? `, ${state}` : ''}, India` : '';
  const strategyStreetCity = parsed.street && city ? `${parsed.street}, ${city}, India` : '';

  return Array.from(
    new Set(
      [
        strategyFull,
        strategyBldgCity,
        strategySectorCity,
        strategySectorParentCity,
        strategySectorPin,
        strategyLocalityCity,
        strategySecondSegment,
        strategyStreetCity,
        ...parsed.fallbackQueries,
      ]
        .map((q) => (q || '').replace(/\s+/g, ' ').replace(/,\s*,+/g, ',').replace(/^[\s,]+|[\s,]+$/g, '').trim())
        .filter((q) => q.length >= 4)
    )
  ).slice(0, 6);
}

function scoreCandidateRank(c: GeocodedCandidate, maxDist: number): number {
  const isSectorMismatch = /sector mismatch/i.test(c.verificationReason || '');
  return (
    (c.strictStatus === 'auto_verified'
      ? 150
      : c.strictStatus === 'approximate'
      ? 95
      : c.strictStatus === 'needs_review'
      ? 30
      : -50) +
    (c.matches.withinIndia ? 30 : -120) +
    (c.matches.cityMatch ? 40 : -45) +
    (c.matches.stateMatch ? 25 : -35) +
    (c.matches.localityMatch ? 35 : -20) +
    (c.matches.pinMatch ? 15 : 0) +
    (isSectorMismatch ? -90 : 0) +
    (c.distanceFromOfficeKm !== undefined && c.distanceFromOfficeKm > maxDist ? -80 : 0) +
    (c.precision === 'rooftop' ? 20 : c.precision === 'street' ? 14 : c.precision === 'locality' ? 8 : 0)
  );
}

export async function suggestAddresses(
  rawQuery: string,
  opts: VerifyAddressOptions = {}
): Promise<{ provider: string; parsed: ParsedIndianAddress; suggestions: GeocodedCandidate[] }> {
  const parsed = parseIndianAddress(rawQuery);
  const cacheKey = `${norm(parsed.searchQuery)}|${parsed.pinCode}|${norm(opts.expectedCity)}|${norm(opts.expectedPinCode)}`;
  const cached = SUGGEST_CACHE.get(cacheKey);
  if (cached && cached.length > 0) {
    return { provider: cached[0].provider, parsed, suggestions: cached };
  }

  // 1) Google Geocoding API (if configured)
  if (process.env.GOOGLE_MAPS_API_KEY) {
    try {
      const hits = await queryGoogleGeocoding(parsed.searchQuery, parsed, opts);
      if (hits.length > 0) {
        boundedSet(SUGGEST_CACHE, cacheKey, hits);
        return { provider: 'google_geocoding', parsed, suggestions: hits };
      }
    } catch (err) {
      console.warn('Google geocoding suggest failed, falling back:', err instanceof Error ? err.message : String(err));
    }
  }

  // 2) Mapbox Geocoding API (if configured)
  if (process.env.MAPBOX_ACCESS_TOKEN) {
    try {
      const hits = await queryMapboxGeocoding(parsed.searchQuery, parsed, opts);
      if (hits.length > 0) {
        boundedSet(SUGGEST_CACHE, cacheKey, hits);
        return { provider: 'mapbox_geocoding', parsed, suggestions: hits };
      }
    } catch (err) {
      console.warn('Mapbox geocoding suggest failed, falling back:', err instanceof Error ? err.message : String(err));
    }
  }

  const queriesToTry = buildSearchStrategies(rawQuery, parsed, opts);
  const bias =
    typeof opts.referenceLat === 'number' && typeof opts.referenceLng === 'number'
      ? { lat: opts.referenceLat, lng: opts.referenceLng }
      : undefined;
  const maxDist = opts.maxDistanceFromOfficeKm ?? 80;

  // 3A) OpenStreetMap Nominatim (primary free geocoder)
  const nomMapped: GeocodedCandidate[] = [];
  const seenNom = new Set<string>();
  let nominatimReachable = true;

  for (const q of queriesToTry) {
    if (!nominatimReachable) break;
    try {
      const hits = await queryNominatimRaw(q, bias);
      for (const h of hits) {
        const key = `${h.osm_type || ''}:${h.osm_id || `${h.lat},${h.lon}`}`;
        if (seenNom.has(key)) continue;
        seenNom.add(key);
        const mapped = await mapNominatimResult(h, parsed, opts);
        if (mapped) nomMapped.push(mapped);
      }
      // Stop early once we have a high-confidence regional match (saves API quota & latency!)
      if (
        nomMapped.some(
          (c) =>
            (c.strictStatus === 'auto_verified' ||
              (c.strictStatus === 'approximate' && c.matches.cityMatch && c.matches.localityMatch)) &&
            (c.distanceFromOfficeKm === undefined || c.distanceFromOfficeKm <= maxDist)
        )
      ) {
        break;
      }
      if (nomMapped.length >= 8) break;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('Nominatim query error:', q, msg);
      if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT/i.test(msg)) {
        nominatimReachable = false;
      }
    }
  }

  if (nomMapped.length > 0) {
    nomMapped.sort((a, b) => scoreCandidateRank(b, maxDist) - scoreCandidateRank(a, maxDist));
    boundedSet(SUGGEST_CACHE, cacheKey, nomMapped);
    return {
      provider: nomMapped[0].provider,
      parsed,
      suggestions: nomMapped,
    };
  }

  // 3B) Photon OSM fallback (only if Nominatim returned nothing or was unreachable)
  const rawFeatures: any[] = [];
  const seenOsm = new Set<string>();
  for (const q of queriesToTry.slice(0, 3)) {
    try {
      const features = await queryPhotonFeatures(q, bias);
      for (const f of features) {
        const osmKey = `${f?.properties?.osm_type || ''}:${f?.properties?.osm_id || f?.geometry?.coordinates?.join(',')}`;
        if (!seenOsm.has(osmKey)) {
          seenOsm.add(osmKey);
          rawFeatures.push(f);
        }
      }
      if (rawFeatures.length >= 8) break;
    } catch {
      // Photon may be unreachable in restricted networks; stop after first connection failure
      break;
    }
  }

  const mapped: GeocodedCandidate[] = [];
  for (const f of rawFeatures.slice(0, 8)) {
    const item = await mapPhotonFeature(f, parsed, opts);
    if (item) mapped.push(item);
  }

  mapped.sort((a, b) => scoreCandidateRank(b, maxDist) - scoreCandidateRank(a, maxDist));

  if (mapped.length > 0) {
    boundedSet(SUGGEST_CACHE, cacheKey, mapped);
  }

  return {
    provider: mapped[0]?.provider || 'nominatim_osm_indiapost',
    parsed,
    suggestions: mapped,
  };
}

export async function verifyAddress(
  rawQuery: string,
  opts: VerifyAddressOptions = {}
): Promise<VerifyAddressResponse> {
  const { provider, parsed, suggestions } = await suggestAddresses(rawQuery, opts);
  if (suggestions.length === 0) {
    return {
      status: 'failed',
      strictStatus: 'failed',
      verificationReason:
        'Could not locate this address automatically. Try a shorter society/sector + city name, or click the map to pin the exact pickup spot.',
      provider,
      parsed,
      primary: null,
      candidates: [],
      error:
        'No matching location found. Shorten to society/sector + city, or drop a manual pin on the map.',
    };
  }

  const primary = suggestions[0];
  return {
    status: primary.verificationStatus,
    strictStatus: primary.strictStatus,
    verificationReason: primary.verificationReason,
    provider: primary.provider,
    parsed,
    primary,
    candidates: suggestions,
  };
}

export interface CoordinateAuditIssue {
  id: string;
  severity: 'error' | 'warning';
  code: 'missing_coords' | 'outside_india' | 'far_from_office' | 'duplicate_generic_coords' | 'city_only_precision';
  message: string;
}

/**
 * Audits a set of employee records for suspicious/incorrect coordinates without mutating data.
 */
export function auditEmployeeCoordinates(
  records: Array<{
    id: string;
    name: string;
    addressLine: string;
    city: string;
    lat?: number;
    lng?: number;
    verificationStatus?: EmployeeVerificationStatus;
    geocodePrecision?: GeocodePrecision;
  }>,
  office?: { lat: number; lng: number }
): Map<string, CoordinateAuditIssue[]> {
  const issuesMap = new Map<string, CoordinateAuditIssue[]>();
  const addIssue = (id: string, issue: CoordinateAuditIssue) => {
    const arr = issuesMap.get(id) || [];
    arr.push(issue);
    issuesMap.set(id, arr);
  };

  const coordGroups = new Map<string, typeof records>();
  for (const r of records) {
    if (
      typeof r.lat !== 'number' ||
      typeof r.lng !== 'number' ||
      !Number.isFinite(r.lat) ||
      !Number.isFinite(r.lng) ||
      (r.lat === 0 && r.lng === 0)
    ) {
      addIssue(r.id, {
        id: r.id,
        severity: 'error',
        code: 'missing_coords',
        message: 'GPS coordinates are missing or (0, 0).',
      });
      continue;
    }

    if (!isWithinIndia(r.lat, r.lng)) {
      addIssue(r.id, {
        id: r.id,
        severity: 'error',
        code: 'outside_india',
        message: `Coordinates (${r.lat.toFixed(4)}, ${r.lng.toFixed(4)}) fall outside India.`,
      });
    }

    if (
      office &&
      Number.isFinite(office.lat) &&
      Number.isFinite(office.lng) &&
      !(office.lat === 0 && office.lng === 0)
    ) {
      const dist = haversineKm(office.lat, office.lng, r.lat, r.lng);
      if (dist > 80) {
        addIssue(r.id, {
          id: r.id,
          severity: 'warning',
          code: 'far_from_office',
          message: `Pin is ${dist.toFixed(1)} km from the office — verify it matches the employee's city.`,
        });
      }
    }

    if (r.geocodePrecision === 'city') {
      addIssue(r.id, {
        id: r.id,
        severity: 'warning',
        code: 'city_only_precision',
        message: 'Saved coordinate appears to be a city-level center rather than a locality/building pin.',
      });
    }

    const key = `${r.lat.toFixed(4)},${r.lng.toFixed(4)}`;
    const grp = coordGroups.get(key) || [];
    grp.push(r);
    coordGroups.set(key, grp);
  }

  for (const [, grp] of coordGroups.entries()) {
    if (grp.length < 2) continue;
    const distinctAddresses = new Set(grp.map((g) => norm(g.addressLine)).filter(Boolean));
    if (distinctAddresses.size >= 2) {
      for (const r of grp) {
        if (r.verificationStatus === 'manually_verified') continue;
        addIssue(r.id, {
          id: r.id,
          severity: 'warning',
          code: 'duplicate_generic_coords',
          message: `Identical coordinates shared by ${grp.length} employees with different addresses — likely a generic fallback pin.`,
        });
      }
    }
  }

  return issuesMap;
}

export async function reverseGeocode(lat: number, lng: number): Promise<GeocodedCandidate | null> {
  if (process.env.GOOGLE_MAPS_API_KEY) {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${encodeURIComponent(process.env.GOOGLE_MAPS_API_KEY)}`;
      const data = await fetchJsonWithTimeout(url, undefined, 6000, 1);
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
        const base = {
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
          confidence: 'high' as const,
          precision: 'rooftop' as const,
        };
        return {
          ...base,
          verificationStatus: pinInfo.pinCodeStatus === 'verified' ? 'verified' : 'needs_review',
          strictStatus: 'manually_verified',
          verificationReason: 'Selected manually on map.',
          matches: {
            cityMatch: true,
            stateMatch: true,
            pinMatch: pinInfo.pinCodeStatus === 'verified',
            localityMatch: true,
            withinIndia: isWithinIndia(lat, lng),
          },
        };
      }
    } catch {
      // fall through to Nominatim reverse
    }
  }

  // Nominatim reverse geocoding (primary free provider)
  try {
    await nominatimThrottle();
    const url = `${NOMINATIM_BASE}/reverse?lat=${lat}&lon=${lng}&format=jsonv2&addressdetails=1&accept-language=en`;
    const data = await fetchJsonWithTimeout(
      url,
      { headers: { 'User-Agent': NOMINATIM_UA, Accept: 'application/json' } },
      8000,
      1
    );
    if (data && data.display_name) {
      const candidate = await mapNominatimResult(data, parseIndianAddress(''));
      if (candidate) {
        return {
          ...candidate,
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          strictStatus: 'manually_verified',
          verificationReason: 'Selected manually on map.',
        };
      }
    }
  } catch {
    // fall through to Photon reverse
  }

  try {
    const url = `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&lang=en`;
    const data = await fetchJsonWithTimeout(url, { headers: { 'User-Agent': NOMINATIM_UA } }, 3500, 0);
    const f = data?.features?.[0];
    if (!f) return null;
    const candidate = await mapPhotonFeature(f, parseIndianAddress(''));
    if (!candidate) return null;
    return {
      ...candidate,
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
    };
  } catch {
    return null;
  }
}

export function getActiveGeocodingProviderLabel(): string {
  if (process.env.GOOGLE_MAPS_API_KEY) return 'Google Maps Geocoding API + India Post PIN Verification';
  if (process.env.MAPBOX_ACCESS_TOKEN) return 'Mapbox Geocoding API + India Post PIN Verification';
  return 'OpenStreetMap Nominatim + India Post PIN Verification (Photon Fallback)';
}
