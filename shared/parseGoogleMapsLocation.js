const NUMBER_PATTERN = '(-?\\d+(?:\\.\\d+)?)';
const COORDINATE_PAIR_RE = new RegExp(`^\\s*${NUMBER_PATTERN}\\s*,\\s*${NUMBER_PATTERN}\\s*$`);
const PLACE_COORDINATES_RE = new RegExp(`!3d${NUMBER_PATTERN}!4d${NUMBER_PATTERN}(?=!|$|&|/)`, 'g');
const AT_COORDINATES_RE = new RegExp(`@${NUMBER_PATTERN},${NUMBER_PATTERN}(?:,|/|$)`);

const GOOGLE_MAPS_HOSTS = new Set([
  'google.com',
  'www.google.com',
  'maps.google.com',
  'google.co.in',
  'www.google.co.in',
  'maps.google.co.in',
]);

const GOOGLE_SHORT_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl']);

export function isValidCoordinates(latitude, longitude) {
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    !(latitude === 0 && longitude === 0)
  );
}

export function isAllowedGoogleMapsUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  try {
    const url = new URL(rawUrl.trim());
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    if (host === 'maps.app.goo.gl') return true;
    if (host === 'goo.gl') return /^\/maps(?:\/|$)/.test(url.pathname);
    if (host === 'maps.google.com' || host === 'maps.google.co.in') return true;
    if (GOOGLE_MAPS_HOSTS.has(host)) return /^\/maps(?:\/|$)/.test(url.pathname);
    return false;
  } catch {
    return false;
  }
}

export function isShortGoogleMapsUrl(rawUrl) {
  try {
    const url = new URL(rawUrl.trim());
    return url.protocol === 'https:' && GOOGLE_SHORT_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function toCoordinates(latText, lngText) {
  const latitude = Number(latText);
  const longitude = Number(lngText);
  return isValidCoordinates(latitude, longitude) ? { latitude, longitude } : null;
}

export function extractCoordinatesFromGoogleMaps(rawInput) {
  if (typeof rawInput !== 'string') return null;
  const input = rawInput.trim();
  if (!input) return null;

  const directPair = input.match(COORDINATE_PAIR_RE);
  if (directPair) return toCoordinates(directPair[1], directPair[2]);

  if (!isAllowedGoogleMapsUrl(input)) return null;

  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  let decoded = input;
  try {
    decoded = decodeURIComponent(input);
  } catch {
    // Keep raw URL if percent-encoding is malformed.
  }

  // 1. Prefer exact pin coordinates (!3d<lat>!4d<lng>) over viewport center (@<lat>,<lng>).
  const placeMatches = Array.from(decoded.matchAll(PLACE_COORDINATES_RE));
  const lastPlaceMatch = placeMatches.at(-1);
  if (lastPlaceMatch) {
    const coords = toCoordinates(lastPlaceMatch[1], lastPlaceMatch[2]);
    if (coords) return coords;
  }

  // 2. Check standard coordinate query parameters.
  for (const param of ['query', 'q', 'll', 'destination', 'center', 'sll']) {
    const value = url.searchParams.get(param);
    if (!value) continue;
    const match = value.match(COORDINATE_PAIR_RE);
    if (match) {
      const coords = toCoordinates(match[1], match[2]);
      if (coords) return coords;
    }
  }

  // 3. Fallback to viewport center (@lat,lng) if present.
  const atMatch = decoded.match(AT_COORDINATES_RE);
  if (atMatch) {
    const coords = toCoordinates(atMatch[1], atMatch[2]);
    if (coords) return coords;
  }

  return null;
}

export function extractPlaceNameFromGoogleMapsUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !isAllowedGoogleMapsUrl(rawUrl)) return '';
  try {
    const url = new URL(rawUrl.trim());
    const match = url.pathname.match(/\/maps\/place\/([^/]+)/i);
    if (!match?.[1]) return '';
    return decodeURIComponent(match[1].replace(/\+/g, ' ')).trim();
  } catch {
    return '';
  }
}
