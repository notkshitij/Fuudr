import { getMuxAdmin, requireSuperAdmin } from '../server/mux.js';
import { restaurantTypes } from '../shared/restaurantTypes.js';
import { isAllowedGoogleMapsUrl, isValidCoordinates } from '../shared/parseGoogleMapsLocation.js';

const trimmed = value => typeof value === 'string' ? value.trim() : '';

function isAllowedPlatformUrl(rawUrl, domain) {
  if (!rawUrl) return true;
  try {
    const url = new URL(rawUrl);
    return url.protocol === 'https:' && (url.hostname === domain || url.hostname === `www.${domain}`);
  } catch {
    return false;
  }
}

export default {
  async fetch(request) {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    }

    try {
      const access = await requireSuperAdmin(request.headers.get('Authorization'));
      if (access.status) return Response.json({ error: access.error }, { status: access.status });

      const input = await request.json().catch(() => null);
      const name = trimmed(input?.name);
      const mobile = trimmed(input?.mobile).replace(/[\s-]/g, '');
      const address = trimmed(input?.address);
      const type = input?.type;
      const latitude = Number(input?.latitude);
      const longitude = Number(input?.longitude);
      const googleMapLink = trimmed(input?.googleMapLink);
      const zomatoUrl = trimmed(input?.zomatoUrl);
      const swiggyUrl = trimmed(input?.swiggyUrl);
      const rawRating = input?.avgRating;
      const rawReviews = input?.totalReviews;
      const hasRating = rawRating !== null && rawRating !== undefined && rawRating !== '';
      const hasReviews = rawReviews !== null && rawReviews !== undefined && rawReviews !== '';
      const avgRating = hasRating ? Number(rawRating) : 0;
      const totalReviews = hasReviews ? Number(rawReviews) : 0;
      const validLocation =
        isValidCoordinates(latitude, longitude) &&
        (!googleMapLink || isAllowedGoogleMapsUrl(googleMapLink));
      const logoUrl = trimmed(input?.logoUrl);

      if (!isAllowedPlatformUrl(zomatoUrl, 'zomato.com')) {
        return Response.json({ error: 'Enter a valid zomato.com restaurant link.' }, { status: 400 });
      }
      if (!isAllowedPlatformUrl(swiggyUrl, 'swiggy.com')) {
        return Response.json({ error: 'Enter a valid swiggy.com restaurant link.' }, { status: 400 });
      }
      if (hasRating && (!Number.isFinite(avgRating) || avgRating < 0 || avgRating > 5)) {
        return Response.json({ error: 'Rating must be between 0 and 5.' }, { status: 400 });
      }
      if (hasReviews && (!Number.isInteger(totalReviews) || totalReviews < 0)) {
        return Response.json({ error: 'Total reviews must be a whole number.' }, { status: 400 });
      }

      if (!name || name.length > 120 || (mobile && !/^(?:\+91)?[0-9]{10}$/.test(mobile)) ||
          !address || address.length > 500 || !restaurantTypes.some(option => option.value === type) ||
          !validLocation ||
          (logoUrl && !/^https:\/\/res\.cloudinary\.com\/[\w/-]+\/image\/upload\//.test(logoUrl))) {
        return Response.json({ error: 'Check the restaurant details and wait for valid coordinates.' }, { status: 400 });
      }

      const resolvedMapLink =
        googleMapLink || `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;

      const { data, error } = await getMuxAdmin().from('partners').insert({
        restaurant_name: name,
        mobile_number: mobile ? mobile.slice(-10) : null,
        address,
        restaurant_type: type,
        logo_url: logoUrl || null,
        latitude,
        longitude,
        google_map_link: resolvedMapLink,
        avg_rating: avgRating,
        total_reviews: totalReviews,
        zomato_restaurant_url: zomatoUrl || null,
        swiggy_restaurant_url: swiggyUrl || null,
        catalog_verified: true,
      }).select('id').single();

      if (error?.code === '23505') {
        return Response.json({ error: 'A restaurant with these details already exists.' }, { status: 409 });
      }
      if (error) throw error;
      return Response.json(data, { status: 201 });
    } catch (error) {
      console.error('Restaurant creation failed:', error.code || error.name);
      return Response.json({ error: 'Unable to add the restaurant. Please try again.' }, { status: 500 });
    }
  },
};
