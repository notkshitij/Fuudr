import { getMuxAdmin, isUploadId, requireSuperAdmin } from '../server/mux.js';

export default {
  async fetch(request) {
    if (request.method !== 'DELETE') {
      return new Response(null, { status: 405, headers: { Allow: 'DELETE' } });
    }

    const { suggestionId } = (await request.json().catch(() => null)) || {};
    if (!isUploadId(suggestionId)) {
      return Response.json({ error: 'A valid catalog suggestion is required.' }, { status: 400 });
    }

    try {
      const access = await requireSuperAdmin(request.headers.get('Authorization'));
      if (access.status) {
        return Response.json({ error: access.error }, { status: access.status });
      }

      const { data, error } = await getMuxAdmin()
        .from('catalog_suggestions')
        .delete()
        .eq('id', suggestionId)
        .select('id')
        .maybeSingle();

      if (error?.code === '23503') {
        return Response.json(
          { error: 'Linked video records prevent this catalog suggestion from being deleted.' },
          { status: 409 }
        );
      }
      if (error) throw error;
      if (!data) {
        return Response.json({ error: 'Catalog suggestion was not found.' }, { status: 404 });
      }

      return new Response(null, { status: 204 });
    } catch (error) {
      console.error('Catalog suggestion deletion failed:', error.code || error.name);
      return Response.json(
        { error: 'Unable to delete this catalog suggestion. Please try again.' },
        { status: 500 }
      );
    }
  },
};
