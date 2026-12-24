import process from 'node:process';
import { requireSuperAdmin } from '../server/mux.js';
import {
  extractCoordinatesFromGoogleMaps,
  extractPlaceNameFromGoogleMapsUrl,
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

function distanceMeters(a, b) {
  const rad = Math.PI / 180;
  const sinLat = Math.sin(((b.latitude - a.latitude) * rad) / 2);
  const sinLng = Math.sin(((b.longitude - a.longitude) * rad) / 2);
  const h =
    sinLat * sinLat +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * sinLng * sinLng;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, h)));
}

function normalizeRating(place) {
  const rawRating = Number(place?.rating);
  const rawCount = Number(place?.userRatingCount);
  return {
    rating: Number.isFinite(rawRating) && rawRating > 0 && rawRating <= 5 ? rawRating : null,
    totalReviews: Number.isFinite(rawCount) && rawCount >= 0 ? Math.round(rawCount) : null,
  };
}

async function fetchPlaceRating({ query, coords }) {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!apiKey || !query) return { rating: null, totalReviews: null };

  try {
    const body = {
      textQuery: query,
      regionCode: 'IN',
      maxResultCount: 5,
      ...(coords && {
        locationBias: {
          circle: {
            center: { latitude: coords.latitude, longitude: coords.longitude },
            radius: 200,
          },
        },
      }),
    };

    const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'places.displayName,places.location,places.rating,places.userRatingCount',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) return { rating: null, totalReviews: null };
    const payload = await response.json().catch(() => null);
    const places = Array.isArray(payload?.places) ? payload.places : [];
    if (places.length === 0) return { rating: null, totalReviews: null };

    if (coords) {
      let closest = null;
      let minDist = Infinity;
      for (const place of places) {
        const loc = place?.location;
        if (!Number.isFinite(loc?.latitude) || !Number.isFinite(loc?.longitude)) continue;
        const dist = distanceMeters(coords, { latitude: loc.latitude, longitude: loc.longitude });
        if (dist < minDist) {
          minDist = dist;
          closest = place;
        }
      }
      if (closest && minDist <= 300) {
        return normalizeRating(closest);
      }
      return { rating: null, totalReviews: null };
    }

    return normalizeRating(places[0]);
  } catch {
    return { rating: null, totalReviews: null };
  }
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
    reader.cancel().catch(() => { });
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
      const fallbackName = typeof body?.name === 'string' ? body.name.trim() : '';
      if (!rawUrl) {
        return Response.json({ error: 'Enter a Google Maps link.' }, { status: 400 });
      }

      let coords = extractCoordinatesFromGoogleMaps(rawUrl);
      let finalUrl = isAllowedGoogleMapsUrl(rawUrl)
        ? rawUrl
        : coords
          ? `https://www.google.com/maps/search/?api=1&query=${coords.latitude},${coords.longitude}`
          : '';
      let placeName = extractPlaceNameFromGoogleMapsUrl(rawUrl) || fallbackName;

      if (!coords) {
        if (!isAllowedGoogleMapsUrl(rawUrl)) {
          return Response.json(
            { error: 'Enter a valid Google Maps link (e.g. maps.app.goo.gl or google.com/maps).' },
            { status: 400 }
          );
        }

        // Follow redirects safely, keeping every hop restricted to allowed Google Maps HTTPS hosts.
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

            currentUrl = nextUrl;
            finalUrl = nextUrl;
            placeName = extractPlaceNameFromGoogleMapsUrl(nextUrl) || placeName;
            const hopCoords = extractCoordinatesFromGoogleMaps(nextUrl);
            if (hopCoords) {
              coords = hopCoords;
              break;
            }
            continue;
          }

          finalResponse = response;
          break;
        }

        if (!coords && finalResponse) {
          const html = await readPrefix(finalResponse);
          coords = extractFromHtml(html);
        }
      }

      if (!coords) {
        return Response.json(
          { error: 'Could not extract coordinates from this Google Maps link. Try copying the full URL or entering lat, lng.' },
          { status: 422 }
        );
      }

      const { rating, totalReviews } = await fetchPlaceRating({
        query: placeName || fallbackName,
        coords,
      });

      return Response.json({
        latitude: coords.latitude,
        longitude: coords.longitude,
        googleMapLink: finalUrl,
        rating,
        totalReviews,
      });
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
