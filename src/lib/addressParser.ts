export interface ParsedIndianAddress {
  raw: string;
  unitFloorTower: string;
  houseNumber: string;
  buildingName: string;
  street: string;
  sectorLocality: string;
  subLocality: string;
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
  /^(?:unit|suite|office|shop|flat|apt|apartment|cabin|room|floor|flr|level|wing|tower|phase(?:\s+[a-z0-9]+)?\s+tower|gf|ff|sf|tf|ground\s*floor|\d+\s*(?:gf|ff|sf|tf)|\d+(?:st|nd|rd|th)\s*floor|block[\s-]?[a-z0-9]+|[a-z][\s-]?block)\b/i;
const HOUSE_NO_RE =
  /^(?:h\.?\s*no\.?|house\s*(?:no\.?|number)?|plot\s*(?:no\.?|number)?|flat\s*(?:no\.?|number)?|villa\s*(?:no\.?|number)?|kothi\s*(?:no\.?|number)?|building\s*(?:no\.?|number)?|bldg\.?\s*(?:no\.?)?|gali\s*(?:no\.?)?|ward\s*(?:no\.?)?|gate\s*(?:no\.?)?|street\s*(?:no\.?)?|#|door\s*no\.?)\s*[a-z0-9/-]*/i;
const FLAT_CODE_RE = /^[a-z]{1,2}\d?\s*[-/]\s*\d{1,4}[a-z]?$/i;
const SECTOR_RE = /^(?:sector|sec\.?|phase|pocket|ward|layout|stage|cross|main)\b/i;
const BUILDING_HINT_RE =
  /\b(?:tower|towers|plaza|mall|park|complex|residency|heights|enclave|apartments|apartment|villas|estate|greens|colony|gardens|homes|meadows|society|soc\.?|center|centre|arcade|square|bhavan|bhawan|chambers|mansion|court|hub|campus|hospital|college|university|school|metro|station|cyber|tech|business|it\s*park|it\s*city|aerocity|tdi\s*city|posh\s*city|ansal|api|sez|jtpl|shivalik|savitry|bollywood|kendriya\s*vihar|wave|sunny|amtica|nobel\s*crest|apna\s*ghar|om\s*sai|bestech|pancham|imperial|darpan|jalvayu|paradise|guru\s*homez|mannat|sawal|krishna|raman|riverdale|aerovista|svaanta|sivanta|toronto|gold\s*city|green\s*valley|gulmohar|chb)\b/i;
const STREET_HINT_RE = /\b(?:road|rd\.?|street|st\.?|marg|lane|avenue|highway|nh[-\s]?\d+|chowk|circle|path|bazaar|market|bypass)\b/i;
const PIN_RE = /\b([1-9]\d{5})\b/;

// Known Tricity & regional sub-localities that are reliably mapped in OpenStreetMap
const KNOWN_SUBLOCALITIES: Array<{ re: RegExp; label: string; city: string; state: string }> = [
  { re: /\bsunny\s*enclave\b/i, label: 'Sunny Enclave', city: 'Kharar', state: 'Punjab' },
  { re: /\bmundi\s*kharar\b/i, label: 'Mundi Kharar', city: 'Kharar', state: 'Punjab' },
  { re: /\bshivalik\s*city\b/i, label: 'Shivalik City', city: 'Kharar', state: 'Punjab' },
  { re: /\bjtpl\s*city\b/i, label: 'JTPL City', city: 'Kharar', state: 'Punjab' },
  { re: /\bkhanpur\b/i, label: 'Khanpur', city: 'Kharar', state: 'Punjab' },
  { re: /\bdarpan\s*city\b/i, label: 'Darpan City', city: 'Kharar', state: 'Punjab' },
  { re: /\bmodel\s*town\b/i, label: 'Model Town', city: 'Kharar', state: 'Punjab' },
  { re: /\baerocity|aero\s*city\b/i, label: 'Aerocity', city: 'Mohali', state: 'Punjab' },
  { re: /\bit\s*city\b/i, label: 'IT City', city: 'Mohali', state: 'Punjab' },
  { re: /\bwave\s*estate\b/i, label: 'Wave Estate', city: 'Mohali', state: 'Punjab' },
  { re: /\bsohana\b/i, label: 'Sohana', city: 'Mohali', state: 'Punjab' },
  { re: /\bshahi\s*majra\b/i, label: 'Shahi Majra', city: 'Mohali', state: 'Punjab' },
  { re: /\b3b2\b/i, label: 'Phase 3B2', city: 'Mohali', state: 'Punjab' },
  { re: /\bkumbra\b/i, label: 'Kumbra', city: 'Mohali', state: 'Punjab' },
  { re: /\blakhnaur\b/i, label: 'Lakhnaur', city: 'Mohali', state: 'Punjab' },
  { re: /\bbad(?:h)?majra|barmajra\b/i, label: 'Balongi', city: 'Mohali', state: 'Punjab' },
  { re: /\bbalongi|balogi\b/i, label: 'Balongi', city: 'Mohali', state: 'Punjab' },
  { re: /\blandran\b/i, label: 'Landran', city: 'Mohali', state: 'Punjab' },
  { re: /\btdi\s*city\b/i, label: 'TDI City', city: 'Mohali', state: 'Punjab' },
  { re: /\bpeer\s*muchalla|peermuchalla\b/i, label: 'Peer Muchalla', city: 'Zirakpur', state: 'Punjab' },
  { re: /\bdhakou?li\b/i, label: 'Dhakoli', city: 'Zirakpur', state: 'Punjab' },
  { re: /\bbhabat\b/i, label: 'Bhabat', city: 'Zirakpur', state: 'Punjab' },
  { re: /\bbaltana\b/i, label: 'Baltana', city: 'Zirakpur', state: 'Punjab' },
  { re: /\bvip\s*road\b/i, label: 'VIP Road', city: 'Zirakpur', state: 'Punjab' },
  { re: /\bburail\b/i, label: 'Burail', city: 'Chandigarh', state: 'Chandigarh' },
  { re: /\bbehlana\b/i, label: 'Behlana', city: 'Chandigarh', state: 'Chandigarh' },
  { re: /\btribune\s*chowk\b/i, label: 'Tribune Chowk', city: 'Chandigarh', state: 'Chandigarh' },
  { re: /\bmanimajra|mani\s*majra\b/i, label: 'Manimajra', city: 'Chandigarh', state: 'Chandigarh' },
  { re: /\bdhanas\b/i, label: 'Dhanas', city: 'Chandigarh', state: 'Chandigarh' },
  { re: /\bmauli\s*jagran\b/i, label: 'Mauli Jagran', city: 'Chandigarh', state: 'Chandigarh' },
];

const CITY_STATE_INFERENCE: Array<{ re: RegExp; city: string; state: string }> = [
  { re: /\b(?:zirakpur|dhakouli|dhakoli|peermuchalla|peer\s*muchalla|bhabat|baltana|vip\s*road|gazipur|chandigarh\s*ambala\s*highway)\b/i, city: 'Zirakpur', state: 'Punjab' },
  { re: /\b(?:kharar|mundi\s*kharar|sunny\s*enclave|jtpl|shivalik\s*city|shivalik\s*homes|shivalik\s*green|darpan\s*city|khanpur)\b/i, city: 'Kharar', state: 'Punjab' },
  { re: /\b(?:mohali|sas\s*nagar|s\.?a\.?s\.?\s*nagar|sahibzada\s+ajit\s+singh\s+nagar|sahibzada|balongi|balogi|badmajra|barmajra|landran|sohana|shahi\s*majra|kumbra|lakhnaur|airport\s*road|aerocity|aero\s*city|it\s*city|wave\s*estate|tdi\s*city|3b2)\b/i, city: 'Mohali', state: 'Punjab' },
  { re: /\b(?:derabassi|dera\s*bassi|banur|lalru)\b/i, city: 'Derabassi', state: 'Punjab' },
  { re: /\b(?:chandigarh|burail|behlana|manimajra|mani\s*majra|dhanas|mauli\s*jagran|tribune\s*chowk)\b/i, city: 'Chandigarh', state: 'Chandigarh' },
  { re: /\b(?:panchkula|pinjore|kalka|mansa\s*devi)\b/i, city: 'Panchkula', state: 'Haryana' },
];

export function normalizeIndianPin(value?: string | null): string {
  if (!value) return '';
  const m = String(value).match(PIN_RE);
  return m ? m[1] : '';
}

function normalizeSectorsAndNoise(raw: string): string {
  return (raw || '')
    .replace(/\bpick\s*(?:and|&)\s*drop\b/gi, '')
    .replace(/\b(?:s\.?a\.?s\.?\s*nagar|sahibzada\s+ajit\s+singh\s+nagar)\s*\(?\s*mohali\s*\)?/gi, 'Mohali')
    .replace(/\b(?:s\.?a\.?s\.?\s*nagar|sahibzada\s+ajit\s+singh\s+nagar)\b/gi, 'Mohali')
    .replace(/\(\s*punjab\s*\)/gi, ', Punjab')
    .replace(/\(\s*near\b[^)]*\)/gi, '')
    .replace(/\bPB\b$/i, 'Punjab')
    .replace(/\b(?:sec\.?|sector)\s*[-–—]?\s*(\d{1,3}[a-z]?)\s*(?:new|old)\b/gi, 'Sector $1')
    .replace(/\b(?:sec\.?|sector)\s*[-–—]?\s*(\d{1,3}[a-z]?)\b/gi, 'Sector $1')
    .replace(/\b(?:ph\.?|phase)\s*[-–—]?\s*(\d{1,2})\b/gi, 'Phase $1')
    .replace(/\bpeermuchalla\b/gi, 'Peer Muchalla')
    .replace(/\bdhakouli\b/gi, 'Dhakoli')
    .replace(/\bshahimajra\b/gi, 'Shahi Majra')
    .replace(/\bbad(?:h)?majra|barmajra|balogi\b/gi, 'Balongi')
    // Strip landmark hints ("Near GMSS School", "Near White Towers", "Behind Gillco Market", "Opp ...")
    // while keeping known Tricity localities if immediately following in the same phrase
    .replace(/\bbehind\s+[^,]+/gi, '')
    .replace(/\b(?:near|nearby|opp\.?|opposite|next\s+to)\s+(?:gmss|govt|government|school|park|market|chowk|mandir|temple|gurudwara|hospital|clinic|dispensary|fly\s*over|flyover|gym|salon|sweets|white\s*towers?|eden\s*city|paradise\s*apartments?|happy\s*homes?|krishna\s*sweets?|future\s*heights?|neem\s*nata|khurana\s*chowk|3b2\s*market)\b[^,]*/gi, (m) => {
      const keepLoc = m.match(/\b(behlana|burail|kharar|mohali|balongi|zirakpur|dhakoli|bhabat|sohana|kumbra|3b2|sector\s+\d{1,3}[a-z]?)\b/i);
      return keepLoc ? `, ${keepLoc[1]}` : '';
    })
    .replace(/\b(?:near(?:by)?|opp\.?|opposite)\s+/gi, '')
    .replace(/\b(?:ats\s*cas[ae]|force\s*gym|chb\s*flats|om\s*sai\s*pg|pg|gill\s*house)\b/gi, '')
    .replace(/\b[a-z]+['’]s\s+house\b/gi, '')
    .replace(/\b\d+\s*(?:gf|ff|sf|tf)\b/gi, '')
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
  return m ? m[0].replace(/\s+/g, ' ').replace(/\bsector\b/i, 'Sector').replace(/([0-9])([a-z])$/i, (_, d, l) => `${d}${l.toUpperCase()}`) : '';
}

function extractInlinePhase(text: string): string {
  const m = text.match(/\bPhase\s+\d{1,2}\b/i);
  return m ? m[0].replace(/\s+/g, ' ').replace(/\bphase\b/i, 'Phase') : '';
}

function stripLeadingHouseUnit(text: string): string {
  return text
    .replace(/\b(?:h\.?\s*no\.?|house\s*(?:no\.?|number)?|flat\s*(?:no\.?|number)?|plot\s*(?:no\.?|number)?|villa\s*(?:no\.?)?|building\s*(?:no\.?|number)?|bldg\.?\s*(?:no\.?)?|gali\s*(?:no\.?)?|ward\s*(?:no\.?)?|gate\s*(?:no\.?)?|street\s*(?:no\.?)?|#)\s*[-–—]?\s*[a-z0-9/-]*\s*,?\s*/gi, '')
    .replace(/^[a-z]?\d{1,4}\s*[-/]\s*\d{1,4}[a-z]?\s*,?\s*/i, '')
    .replace(/^\d{1,4}[a-z]?\s+(?=[a-z])/i, '')
    .replace(/\b\d+(?:st|nd|rd|th)\s*floor\b/gi, '')
    .replace(/\b(?:unit|tower)\s*[-]?\s*[a-z0-9]+\b/gi, '')
    .replace(/\b(?:block\s*[-]?\s*[a-z0-9]+|[a-z]\s*[-]?\s*block)\b/gi, '')
    .replace(/\b\d{3,5}\b/g, (m) => (Number(m) >= 110000 ? m : ''))
    .replace(/\b(?:gf|ff|sf|tf|pg)\b/gi, '')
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
  const inlinePhase = extractInlinePhase(normalizedRaw);
  let city = '';
  let district = '';
  let state = '';
  let country = 'India';
  let subLocality = '';

  for (const sl of KNOWN_SUBLOCALITIES) {
    if (sl.re.test(normalizedRaw)) {
      subLocality = sl.label;
      if (!city) city = sl.city;
      if (!state) state = sl.state;
      break;
    }
  }

  const remaining: string[] = [];

  for (const part of parts) {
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

    if (UNIT_FLOOR_TOWER_RE.test(withoutPin) && !/\bsector\s+\d/i.test(withoutPin)) {
      unitParts.push(withoutPin);
      continue;
    }

    if (!houseNumber && (HOUSE_NO_RE.test(withoutPin) || FLAT_CODE_RE.test(withoutPin))) {
      const stripped = stripLeadingHouseUnit(withoutPin);
      if (stripped.length >= 4 && !/^\d+$/.test(stripped)) {
        houseNumber = withoutPin.slice(0, Math.max(0, withoutPin.length - stripped.length)).replace(/[,\s]+$/, '').trim() || withoutPin;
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
      const cleaned = stripLeadingHouseUnit(withoutPin);
      if (cleaned.length >= 4) buildingName = cleaned;
      continue;
    }

    if (!street && STREET_HINT_RE.test(withoutPin)) {
      const cleaned = stripLeadingHouseUnit(withoutPin);
      if (cleaned.length >= 4) street = cleaned;
      continue;
    }

    const cleaned = stripLeadingHouseUnit(withoutPin);
    if (cleaned.length >= 3 && !/^\d+$/.test(cleaned)) {
      remaining.push(cleaned);
    }
  }

  if (remaining.length >= 1 && !city) {
    const last = remaining[remaining.length - 1];
    if (last.length >= 3 && !/^\d+$/.test(last)) {
      city = last;
    }
  }
  if (!sectorLocality && inlinePhase) {
    sectorLocality = inlinePhase;
  }
  if (remaining.length >= 2 && !sectorLocality) {
    sectorLocality = remaining[remaining.length - 2];
  } else if (remaining.length >= 2 && !buildingName) {
    buildingName = remaining[0];
  }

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
  const parentSector = compactSector.replace(/^Sector\s+(\d+)[A-Z]$/i, 'Sector $1');

  const uniq = (arr: string[]) =>
    Array.from(
      new Set(
        arr
          .map((s) => s.replace(/,\s*,+/g, ',').replace(/^[\s,]+|[\s,]+$/g, '').replace(/\s+/g, ' ').trim())
          .filter((s) => s.length >= 4)
      )
    );

  // Map common Mohali Phase labels to OSM Sector tags so fallbacks resolve cleanly
  const phaseToSector: Record<string, string> = {
    'Phase 1': 'Sector 55',
    'Phase 2': 'Sector 54',
    'Phase 3': 'Sector 53',
    'Phase 3B2': 'Sector 60',
    'Phase 4': 'Sector 59',
    'Phase 5': 'Sector 59',
    'Phase 6': 'Sector 56',
    'Phase 7': 'Sector 61',
    'Phase 8': 'Sector 62',
    'Phase 9': 'Sector 63',
    'Phase 10': 'Sector 64',
    'Phase 11': 'Sector 65',
  };
  const mappedPhaseSector = inlinePhase && phaseToSector[inlinePhase] ? phaseToSector[inlinePhase] : '';
  const isBorderSector = Boolean(compactSector && /\bSector\s+1(?:1[3-9]|2[0-7])[A-Z]?\b/i.test(compactSector));

  // Order queries from most-specific real society/sector to reliable OSM locality fallbacks
  const candidates = uniq([
    // 1. Exact society/building + sector/sub-locality + city + state + India
    cleanBldg && (compactSector || subLocality) && city
      ? [cleanBldg, compactSector || subLocality, city, state, country].filter(Boolean).join(', ')
      : '',
    // 2. Society/building + city + state + India
    cleanBldg && city && cleanBldg.toLowerCase() !== subLocality.toLowerCase()
      ? [cleanBldg, city, state, country].filter(Boolean).join(', ')
      : '',
    // 3. Sector + sub-locality + city + state + India (e.g. "Sector 125, Sunny Enclave, Kharar, Punjab, India")
    compactSector && subLocality && city
      ? [compactSector, subLocality, city, state, country].filter(Boolean).join(', ')
      : '',
    // 4. Sector + city + state + India (e.g. "Sector 78, Mohali, Punjab, India")
    compactSector && city ? [compactSector, city, state, country].filter(Boolean).join(', ') : '',
    // 4b. Border sectors (113–127) may be tagged under either Mohali or Kharar in OSM
    isBorderSector && compactSector
      ? [compactSector, /kharar/i.test(city) ? 'Mohali' : 'Kharar', state || 'Punjab', country].filter(Boolean).join(', ')
      : '',
    // 5. Parent sector (Sector 45D -> Sector 45, Sector 29A -> Sector 29, Sector 66B -> Sector 66)
    parentSector && parentSector !== compactSector && city
      ? [parentSector, city, state, country].filter(Boolean).join(', ')
      : '',
    // 6. Known sub-locality + city + state + India (e.g. "Bhabat, Zirakpur, Punjab, India", "Behlana, Chandigarh, India")
    subLocality && city ? [subLocality, city, state, country].filter(Boolean).join(', ') : '',
    // 7. Inline phase (+ mapped OSM sector) + city + state + India
    inlinePhase && city ? [inlinePhase, city, state, country].filter(Boolean).join(', ') : '',
    mappedPhaseSector && city ? [mappedPhaseSector, city, state, country].filter(Boolean).join(', ') : '',
    // 8. Sector + city + PIN + India
    compactSector && city && pinCode ? [compactSector, city, pinCode, country].filter(Boolean).join(', ') : '',
    // 9. Locality / street + city + state + India
    cleanLocality && city ? [cleanLocality, city, state, country].filter(Boolean).join(', ') : '',
    cleanStreet && city ? [cleanStreet, city, state, country].filter(Boolean).join(', ') : '',
  ]);

  return {
    raw: rawOriginal,
    unitFloorTower: unitParts.join(', '),
    houseNumber,
    buildingName: cleanBldg || buildingName,
    street: cleanStreet || street,
    sectorLocality: compactSector || cleanLocality || subLocality || sectorLocality,
    subLocality,
    city,
    district,
    state,
    pinCode,
    country,
    searchQuery: candidates[0] || rawOriginal,
    fallbackQueries: candidates.slice(1),
  };
}
