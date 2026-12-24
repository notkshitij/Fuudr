import { getMuxAdmin, requireSuperAdmin } from '../server/mux.js';
import { restaurantTypes } from '../shared/restaurantTypes.js';

const trimmed = value => typeof value === 'string' ? value.trim() : '';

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
      const { latitude, longitude } = input || {};
      const googleMapLink = trimmed(input?.googleMapLink);
      const hasLocation = latitude !== undefined || longitude !== undefined || googleMapLink;
      const validLocation = Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
        Number.isFinite(longitude) && Math.abs(longitude) <= 180 &&
        /^https:\/\/(?:(?:www\.)?google\.com\/maps(?:[/?]|$)|maps\.google\.com\/(?:[/?]|$|maps(?:[/?]|$)))/.test(googleMapLink);
      const logoUrl = trimmed(input?.logoUrl);

      if (!name || name.length > 120 || !/^(?:\+91)?[0-9]{10}$/.test(mobile) ||
          !address || address.length > 500 || !restaurantTypes.some(option => option.value === type) ||
          (hasLocation && !validLocation) ||
          (logoUrl && !/^https:\/\/res\.cloudinary\.com\/[\w/-]+\/image\/upload\//.test(logoUrl))) {
        return Response.json({ error: 'Check the restaurant details and try again.' }, { status: 400 });
      }

      const { data, error } = await getMuxAdmin().from('partners').insert({
        restaurant_name: name,
        mobile_number: mobile.slice(-10),
        address,
        restaurant_type: type,
        logo_url: logoUrl || null,
        ...(hasLocation && { latitude, longitude, google_map_link: googleMapLink }),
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
