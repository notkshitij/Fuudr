import { getMuxAdmin, getVideoPartner, isUploadId } from '../server/mux.js';

export default {
  async fetch(request) {
    if (request.method !== 'DELETE') {
      return new Response(null, { status: 405, headers: { Allow: 'DELETE' } });
    }

    const { restaurantId } = await request.json().catch(() => null) || {};
    if (!isUploadId(restaurantId)) {
      return Response.json({ error: 'A valid restaurant is required.' }, { status: 400 });
    }

    try {
      const access = await getVideoPartner(request.headers.get('Authorization'), restaurantId);
      if (access.status) {
        const messages = {
          401: 'Please sign in again to delete this restaurant.',
          403: 'Super Admin access is required.',
          404: 'Restaurant was not found.',
        };
        return Response.json({ error: messages[access.status] || access.error }, { status: access.status });
      }

      const { data, error } = await getMuxAdmin().from('partners')
        .delete().eq('id', access.partnerId).select('id').maybeSingle();
      if (error?.code === '23503') {
        return Response.json({ error: 'Linked records prevent this restaurant from being deleted.' }, { status: 409 });
      }
      if (error) throw error;
      if (!data) return Response.json({ error: 'Restaurant was not found.' }, { status: 404 });
      return new Response(null, { status: 204 });
    } catch (error) {
      console.error('Restaurant deletion failed:', error.code || error.name);
      return Response.json({ error: 'Unable to delete this restaurant. Please try again.' }, { status: 500 });
    }
  },
};
