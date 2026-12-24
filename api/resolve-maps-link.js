import { requireSuperAdmin } from '../server/mux.js';
import {
  extractCoordinatesFromGoogleMaps,
  isAllowedGoogleMapsUrl,
} from '../shared/parseGoogleMapsLocation.js';

const MAX_REDIRECTS = 6;
const MAX_HTML_BYTES = 262_144;
const REQUEST_TIMEOUT_MS = 5000;

const HTML_COORD_PATTERNS = [
  /center=(-?\d+(?:\.\d+)?)(?:,|%2C)(-?\d+(?:\.\d+)?)/i,
  /ll=(-?\d+(?:\.\d+)?)(?:,|%2C)(-?\d+(?:\.\d+)?)/i,
  /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/i,
  /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,|\/|$)/,
];

function extractFromHtml(html) {
  for (const pattern of HTML_COORD_PATTERNS) {
    const match = html.match(pattern);
    if (!match) continue;
    const latitude = Number(match[1]);
    const longitude = Number(match[2]);
    if (
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      Math.abs(latitude) <= 90 &&
      Math.abs(longitude) <= 180 &&
      !(latitude === 0 && longitude === 0)
    ) {
      return { latitude, longitude };
    }
  }
  return null;
}

async function readPrefix(response) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';
  try {
    while (total < MAX_HTML_BYTES) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return text;
}

export default {
  async fetch(request) {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    }

    try {
      const access = await requireSuperAdmin(request.headers.get('Authorization'));
      if (access.status) return Response.json({ error: access.error }, { status: access.status });

      const body = await request.json().catch(() => null);
      const rawUrl = typeof body?.url === 'string' ? body.url.trim() : '';
      if (!rawUrl) {
        return Response.json({ error: 'Enter a Google Maps link.' }, { status: 400 });
      }

      // 1. Handle direct coordinates or URLs that already contain coordinates.
      const directCoords = extractCoordinatesFromGoogleMaps(rawUrl);
      if (directCoords) {
        const googleMapLink = isAllowedGoogleMapsUrl(rawUrl)
          ? rawUrl
          : `https://www.google.com/maps/search/?api=1&query=${directCoords.latitude},${directCoords.longitude}`;
        return Response.json({ ...directCoords, googleMapLink });
      }

      if (!isAllowedGoogleMapsUrl(rawUrl)) {
        return Response.json(
          { error: 'Enter a valid Google Maps link (e.g. maps.app.goo.gl or google.com/maps).' },
          { status: 400 }
        );
      }

      // 2. Follow redirects safely, keeping every hop restricted to allowed Google Maps HTTPS hosts.
      let currentUrl = rawUrl;
      let finalResponse = null;

      for (let hop = 0; hop < MAX_REDIRECTS; hop += 1) {
        const response = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; FuudrBot/1.0)',
            Accept: 'text/html,application/xhtml+xml',
          },
        });

        const location = response.headers.get('location');
        if (response.status >= 300 && response.status < 400 && location) {
          response.body?.cancel().catch(() => {});
          const nextUrl = new URL(location, currentUrl).toString();
          if (!isAllowedGoogleMapsUrl(nextUrl)) {
            return Response.json(
              { error: 'The link redirected outside Google Maps.' },
              { status: 422 }
            );
          }

          const hopCoords = extractCoordinatesFromGoogleMaps(nextUrl);
          if (hopCoords) {
            return Response.json({ ...hopCoords, googleMapLink: nextUrl });
          }

          currentUrl = nextUrl;
          continue;
        }

        finalResponse = response;
        break;
      }

      // 3. Fallback: inspect the final Google Maps HTML prefix (e.g. og:image center/ll).
      if (finalResponse) {
        const html = await readPrefix(finalResponse);
        const htmlCoords = extractFromHtml(html);
        if (htmlCoords) {
          return Response.json({
            ...htmlCoords,
            googleMapLink: currentUrl,
          });
        }
      }

      return Response.json(
        { error: 'Could not extract coordinates from this Google Maps link. Try copying the full URL or entering lat, lng.' },
        { status: 422 }
      );
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        return Response.json(
          { error: 'Timed out while resolving the Google Maps link. Please try again.' },
          { status: 504 }
        );
      }
      console.error('Maps link resolution failed:', error.code || error.name);
      return Response.json(
        { error: 'Could not fetch coordinates from this Google Maps link.' },
        { status: 500 }
      );
    }
  },
};
