export interface ParsedIndianAddress {
  raw: string;
  unitFloorTower: string;
  houseNumber: string;
  buildingName: string;
  street: string;
  sectorLocality: string;
  city: string;
  district: string;
  state: string;
  pinCode: string;
  country: string;
  searchQuery: string;
  fallbackQueries: string[];
}

const INDIAN_STATES = [
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  'Delhi',
  'New Delhi',
  'Chandigarh',
  'Puducherry',
  'Jammu and Kashmir',
  'Ladakh',
];

const UNIT_FLOOR_TOWER_RE =
  /^(?:unit|suite|office|shop|flat|apt|apartment|cabin|room|floor|flr|level|block|wing|tower|phase(?:\s+[a-z0-9]+)?\s+tower)\b/i;
const HOUSE_NO_RE = /^(?:h\.?\s*no\.?|house\s*(?:no\.?|number)?|plot\s*(?:no\.?|number)?|flat\s*(?:no\.?|number)?|#)\s*[a-z0-9/-]+/i;
const SECTOR_RE = /^(?:sector|sec\.?|phase|block|pocket|ward|layout|stage|cross|main)\s*[a-z0-9/-]+/i;
const BUILDING_HINT_RE =
  /\b(?:tower|towers|plaza|mall|park|complex|residency|heights|enclave|apartments|villas|estate|center|centre|arcade|square|bhavan|bhawan|house|chambers|mansion|court|hub|campus|hospital|college|university|school|metro|station|cyber|tech|business|it\s*park|sez)\b/i;
const STREET_HINT_RE = /\b(?:road|rd\.?|street|st\.?|marg|lane|avenue|highway|nh[-\s]?\d+|chowk|circle|path|bazaar|market)\b/i;
const PIN_RE = /\b([1-9]\d{5})\b/;

export function normalizeIndianPin(value?: string | null): string {
  if (!value) return '';
  const m = String(value).match(PIN_RE);
  return m ? m[1] : '';
}

function cleanPart(p: string): string {
  return p.replace(/\.+$/, '').replace(/\s+/g, ' ').trim();
}

export function parseIndianAddress(rawAddress: string): ParsedIndianAddress {
  const raw = (rawAddress || '').replace(/\s+/g, ' ').trim();
  const pinMatch = raw.match(PIN_RE);
  const pinCode = pinMatch ? pinMatch[1] : '';

  const parts = raw
    .split(',')
    .map(cleanPart)
    .filter(Boolean);

  const unitParts: string[] = [];
  let houseNumber = '';
  let buildingName = '';
  let street = '';
  let sectorLocality = '';
  let city = '';
  let district = '';
  let state = '';
  let country = 'India';

  const remaining: string[] = [];

  for (const part of parts) {
    // Strip embedded PIN from token if present alongside state/city
    const withoutPin = part.replace(PIN_RE, '').replace(/[-\s]+$/, '').trim();
    if (!withoutPin) continue;

    if (/^india$/i.test(withoutPin)) {
      country = 'India';
      continue;
    }

    const matchedState = INDIAN_STATES.find((s) => s.toLowerCase() === withoutPin.toLowerCase());
    if (matchedState && !state) {
      state = matchedState === 'New Delhi' ? 'Delhi' : matchedState;
      continue;
    }

    if (UNIT_FLOOR_TOWER_RE.test(withoutPin)) {
      // e.g. "Unit 203", "2nd Floor", "Tower A"
      unitParts.push(withoutPin);
      continue;
    }
    if (/^\d+(?:st|nd|rd|th)\s*floor$/i.test(withoutPin) || /^ground\s*floor$/i.test(withoutPin)) {
      unitParts.push(withoutPin);
      continue;
    }

    if (!houseNumber && HOUSE_NO_RE.test(withoutPin)) {
      houseNumber = withoutPin;
      continue;
    }

    if (!sectorLocality && SECTOR_RE.test(withoutPin)) {
      sectorLocality = withoutPin;
      continue;
    }

    if (!buildingName && BUILDING_HINT_RE.test(withoutPin)) {
      buildingName = withoutPin;
      continue;
    }

    if (!street && STREET_HINT_RE.test(withoutPin)) {
      street = withoutPin;
      continue;
    }

    remaining.push(withoutPin);
  }

  // Assign trailing remaining tokens to city / district / locality
  if (remaining.length >= 1 && !city) {
    city = remaining[remaining.length - 1];
  }
  if (remaining.length >= 2 && !sectorLocality) {
    sectorLocality = remaining[remaining.length - 2];
  } else if (remaining.length >= 2 && !buildingName) {
    buildingName = remaining[0];
  }

  if (!district && city) {
    district = city;
  }

  // Build normalized geocoder queries WITHOUT unit/floor/tower clutter
  const queryPartsPrimary = [buildingName || street || '', sectorLocality, city, state, country].filter(Boolean);
  const queryPartsAlt1 = [buildingName, city, state, country].filter(Boolean);
  const queryPartsAlt2 = [buildingName, sectorLocality, city].filter(Boolean);
  const queryPartsAlt3 = [street, sectorLocality, city, state, country].filter(Boolean);
  const queryPartsAlt4 = [sectorLocality, city, state, country].filter(Boolean);
  const queryPartsAlt5 = [buildingName.replace(/towers\b/i, 'Tower'), sectorLocality, city].filter(Boolean);

  const uniq = (arr: string[]) => Array.from(new Set(arr.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s.length >= 3)));
  const candidates = uniq([
    queryPartsPrimary.join(', '),
    queryPartsAlt5.join(', '),
    queryPartsAlt2.join(', '),
    queryPartsAlt1.join(', '),
    queryPartsAlt3.join(', '),
    queryPartsAlt4.join(', '),
    pinCode ? `${pinCode}, ${country}` : '',
    raw,
  ]);

  return {
    raw,
    unitFloorTower: unitParts.join(', '),
    houseNumber,
    buildingName,
    street,
    sectorLocality,
    city,
    district,
    state,
    pinCode,
    country,
    searchQuery: candidates[0] || raw,
    fallbackQueries: candidates.slice(1),
  };
}
