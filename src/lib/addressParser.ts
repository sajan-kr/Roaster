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
  /^(?:unit|suite|office|shop|flat|apt|apartment|cabin|room|floor|flr|level|wing|tower|phase(?:\s+[a-z0-9]+)?\s+tower|gf|ff|sf|tf|ground\s*floor|\d+(?:st|nd|rd|th)\s*floor)\b/i;
const HOUSE_NO_RE =
  /^(?:h\.?\s*no\.?|house\s*(?:no\.?|number)?|plot\s*(?:no\.?|number)?|flat\s*(?:no\.?|number)?|villa\s*(?:no\.?|number)?|kothi\s*(?:no\.?|number)?|bldg\s*(?:no\.?)?|gali\s*(?:no\.?)?|ward\s*(?:no\.?)?|#|door\s*no\.?)\s*[a-z0-9/-]*/i;
const FLAT_CODE_RE = /^[a-z]{1,2}\d?\s*[-/]\s*\d{1,4}[a-z]?$/i;
const SECTOR_RE = /^(?:sector|sec\.?|phase|pocket|ward|layout|stage|cross|main|[a-z]-?block|block[-\s]?[a-z0-9]+)\b/i;
const BUILDING_HINT_RE =
  /\b(?:tower|towers|plaza|mall|park|complex|residency|heights|enclave|apartments|villas|estate|greens|colony|gardens|homes|meadows|society|soc\.?|center|centre|arcade|square|bhavan|bhawan|chambers|mansion|court|hub|campus|hospital|college|university|school|metro|station|cyber|tech|business|it\s*park|it\s*city|aerocity|tdi\s*city|posh\s*city|ansal|api|sez|jtpl|shivalik|savitry|bollywood|kendriya\s*vihar|wave|sunny|amtica|nobel\s*crest|apna\s*ghar|om\s*sai|bestech)\b/i;
const STREET_HINT_RE = /\b(?:road|rd\.?|street|st\.?|marg|lane|avenue|highway|nh[-\s]?\d+|chowk|circle|path|bazaar|market|bypass)\b/i;
const PIN_RE = /\b([1-9]\d{5})\b/;

const CITY_STATE_INFERENCE: Array<{ re: RegExp; city: string; state: string }> = [
  { re: /\b(?:mohali|sas\s*nagar|s\.?a\.?s\.?\s*nagar|sahibzada\s+ajit\s+singh\s+nagar|balongi|landran|sohana|airport\s*road|aerocity)\b/i, city: 'Mohali', state: 'Punjab' },
  { re: /\b(?:kharar|mundi\s*kharar|sunny\s*enclave|jtpl|shivalik\s*city|shivalik\s*homes)\b/i, city: 'Kharar', state: 'Punjab' },
  { re: /\b(?:zirakpur|dhakouli|dhakoli|peermuchalla|peer\s*muchalla|baltana|vip\s*road|gazipur)\b/i, city: 'Zirakpur', state: 'Punjab' },
  { re: /\b(?:derabassi|dera\s*bassi|banur|lalru)\b/i, city: 'Derabassi', state: 'Punjab' },
  { re: /\b(?:chandigarh|burail|behlana|manimajra|mani\s*majra|dhanas|mauli\s*jagran|tribune\s*chowk)\b/i, city: 'Chandigarh', state: 'Chandigarh' },
  { re: /\b(?:panchkula|pinjore|kalka|mdcpanchkula|mansa\s*devi)\b/i, city: 'Panchkula', state: 'Haryana' },
];

export function normalizeIndianPin(value?: string | null): string {
  if (!value) return '';
  const m = String(value).match(PIN_RE);
  return m ? m[1] : '';
}

function normalizeSectorsAndNoise(raw: string): string {
  return (raw || '')
    .replace(/\bpick\s*(?:and|&)\s*drop\b/gi, '')
    .replace(/\b(?:sec\.?|sector)\s*[-–—]?\s*(\d{1,3}[a-z]?)\b/gi, 'Sector $1')
    .replace(/\b(?:ph\.?|phase)\s*[-–—]?\s*(\d{1,2})\b/gi, 'Phase $1')
    .replace(/\bpeermuchalla\b/gi, 'Peer Muchalla')
    .replace(/\bdhakouli\b/gi, 'Dhakoli')
    .replace(/\bnear\s+[^,]+/gi, (m) => m.length < 40 ? m.replace(/^near\s+/i, '') : '')
    .replace(/\b(?:opp\.?|opposite)\s+/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/[;,]+/g, ',')
    .replace(/\.+$/g, '')
    .trim();
}

function cleanPart(p: string): string {
  return p
    .replace(/^[.\-\s]+|[.\-\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractInlineSector(text: string): string {
  const m = text.match(/\bSector\s+\d{1,3}[A-Z]?\b/i);
  return m ? m[0].replace(/\s+/g, ' ').replace(/\bsector\b/i, 'Sector') : '';
}

function stripLeadingHouseUnit(text: string): string {
  return text
    .replace(/\b(?:h\.?\s*no\.?|house\s*(?:no\.?|number)?|flat\s*(?:no\.?|number)?|plot\s*(?:no\.?|number)?|villa\s*(?:no\.?)?|gali\s*no\.?|ward\s*no\.?)\s*[a-z0-9/-]+\s*,?\s*/gi, '')
    .replace(/^[a-z]?\d{1,4}\s*[-/]\s*\d{1,4}[a-z]?\s*,?\s*/i, '')
    .replace(/^\d{1,4}[a-z]?\s+(?=[a-z])/i, '')
    .replace(/\b\d+(?:st|nd|rd|th)\s*floor\b/gi, '')
    .replace(/\b(?:unit|tower)\s+[a-z0-9]+\b/gi, '')
    .replace(/\bpg\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.-]+|[\s,.-]+$/g, '')
    .trim();
}

export function parseIndianAddress(rawAddress: string): ParsedIndianAddress {
  const rawOriginal = (rawAddress || '').replace(/\s+/g, ' ').trim();
  const pinMatch = rawOriginal.match(PIN_RE);
  const pinCode = pinMatch ? pinMatch[1] : '';

  const normalizedRaw = normalizeSectorsAndNoise(rawOriginal);
  const parts = normalizedRaw
    .split(',')
    .map(cleanPart)
    .filter(Boolean);

  const unitParts: string[] = [];
  let houseNumber = '';
  let buildingName = '';
  let street = '';
  let sectorLocality = extractInlineSector(normalizedRaw);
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
      unitParts.push(withoutPin);
      continue;
    }

    if (!houseNumber && (HOUSE_NO_RE.test(withoutPin) || FLAT_CODE_RE.test(withoutPin))) {
      // If token contains BOTH house number and society/sector (e.g. "House no 209 Posh City Sector 91"), extract the remainder!
      const stripped = stripLeadingHouseUnit(withoutPin);
      if (stripped.length >= 4 && !/^\d+$/.test(stripped)) {
        houseNumber = withoutPin.slice(0, withoutPin.length - stripped.length).replace(/[,\s]+$/, '').trim() || withoutPin;
        if (!sectorLocality) {
          const sec = extractInlineSector(stripped);
          if (sec) sectorLocality = sec;
        }
        const strippedNoSec = stripped.replace(/\bSector\s+\d{1,3}[A-Z]?\b/gi, '').replace(/\s+/g, ' ').trim();
        if (strippedNoSec.length >= 4) {
          if (!buildingName && BUILDING_HINT_RE.test(strippedNoSec)) {
            buildingName = strippedNoSec;
          } else if (!street && STREET_HINT_RE.test(strippedNoSec)) {
            street = strippedNoSec;
          } else {
            remaining.push(strippedNoSec);
          }
        }
      } else {
        houseNumber = withoutPin;
      }
      continue;
    }

    if (SECTOR_RE.test(withoutPin)) {
      if (!sectorLocality) {
        sectorLocality = withoutPin;
      } else if (withoutPin.length > sectorLocality.length && withoutPin.toLowerCase().includes(sectorLocality.toLowerCase())) {
        sectorLocality = withoutPin;
      }
      const leftover = withoutPin.replace(/\bSector\s+\d{1,3}[A-Z]?\b/gi, '').replace(/^[-,\s]+|[-,\s]+$/g, '').trim();
      if (leftover.length >= 4 && !buildingName && BUILDING_HINT_RE.test(leftover)) {
        buildingName = leftover;
      }
      continue;
    }

    if (!buildingName && BUILDING_HINT_RE.test(withoutPin)) {
      buildingName = stripLeadingHouseUnit(withoutPin) || withoutPin;
      continue;
    }

    if (!street && STREET_HINT_RE.test(withoutPin)) {
      street = stripLeadingHouseUnit(withoutPin) || withoutPin;
      continue;
    }

    const cleaned = stripLeadingHouseUnit(withoutPin);
    remaining.push(cleaned || withoutPin);
  }

  // Assign trailing remaining tokens to city / district / locality
  if (remaining.length >= 1 && !city) {
    const last = remaining[remaining.length - 1];
    if (last.length >= 3 && !/^\d+$/.test(last)) {
      city = last;
    }
  }
  if (remaining.length >= 2 && !sectorLocality) {
    sectorLocality = remaining[remaining.length - 2];
  } else if (remaining.length >= 2 && !buildingName) {
    buildingName = remaining[0];
  }

  // Infer known regional city/state when omitted (e.g. "Wave Estate, Sector 85" -> Mohali, Punjab)
  for (const hint of CITY_STATE_INFERENCE) {
    if (hint.re.test(normalizedRaw)) {
      if (!state) state = hint.state;
      if (!city) city = hint.city;
      break;
    }
  }

  if (!district && city) {
    district = city;
  }

  // Build normalized multi-strategy geocoder queries WITHOUT house/unit/floor/tower clutter
  const cleanBldg = stripLeadingHouseUnit(buildingName)
    .replace(/\bSector\s+\d{1,3}[A-Z]?\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanStreet = stripLeadingHouseUnit(street)
    .replace(/\bSector\s+\d{1,3}[A-Z]?\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanLocality = stripLeadingHouseUnit(sectorLocality).trim();
  const compactSector = extractInlineSector(sectorLocality || normalizedRaw);

  // Also extract trailing city-aware phrase for single-line unpunctuated Indian addresses
  const strippedFull = stripLeadingHouseUnit(normalizedRaw)
    .replace(PIN_RE, '')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

  const uniq = (arr: string[]) =>
    Array.from(
      new Set(
        arr
          .map((s) => s.replace(/,\s*,+/g, ',').replace(/^[\s,]+|[\s,]+$/g, '').replace(/\s+/g, ' ').trim())
          .filter((s) => s.length >= 4)
      )
    );

  const candidates = uniq([
    // 1. Complete normalized address (building/society + sector + city + state + country)
    [cleanBldg, compactSector || cleanLocality, city, state, country].filter(Boolean).join(', '),
    // 2. Society / Building + City + State + India
    cleanBldg && city ? [cleanBldg, city, state, country].filter(Boolean).join(', ') : '',
    // 3. Society / Building singular ("Towers" -> "Tower")
    cleanBldg && /towers\b/i.test(cleanBldg)
      ? [cleanBldg.replace(/towers\b/i, 'Tower'), compactSector || cleanLocality, city, state, country].filter(Boolean).join(', ')
      : '',
    // 4. Sector + City + PIN + India
    compactSector && city && pinCode ? [compactSector, city, pinCode, country].filter(Boolean).join(', ') : '',
    // 5. Sector + City + State + India
    compactSector && city ? [compactSector, city, state, country].filter(Boolean).join(', ') : '',
    // 6. Locality / Colony + City + State + India
    cleanLocality && city ? [cleanLocality, city, state, country].filter(Boolean).join(', ') : '',
    // 7. Street / Landmark + City + State + India
    cleanStreet && city ? [cleanStreet, city, state, country].filter(Boolean).join(', ') : '',
    // 8. Full stripped phrase
    strippedFull && city && !strippedFull.toLowerCase().includes(city.toLowerCase())
      ? `${strippedFull}, ${city}, ${state || country}`
      : strippedFull,
  ]);

  return {
    raw: rawOriginal,
    unitFloorTower: unitParts.join(', '),
    houseNumber,
    buildingName: cleanBldg || buildingName,
    street: cleanStreet || street,
    sectorLocality: cleanLocality || sectorLocality,
    city,
    district,
    state,
    pinCode,
    country,
    searchQuery: candidates[0] || rawOriginal,
    fallbackQueries: candidates.slice(1),
  };
}
