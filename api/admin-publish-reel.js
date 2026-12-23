import { getMuxAdmin, isMuxId, isUploadId, muxRequest, requireSuperAdmin } from '../server/mux.js';

const profileOwnerId = '33c63659-443c-4733-b284-f16a3e61966a';
const authorProfileIds = [
  profileOwnerId,
  'db89e50e-bd8e-4ed0-966e-71498bf544c0',
  'fda70449-26ba-41cf-8ac8-947ba7e26449',
  '48a2bcba-98cc-42d1-9e4d-8eb837d9e110',
  '92efd7f5-0ce3-42f8-b927-0114d78c27bd',
  '6119e47a-8502-43b6-8828-caee6274f929',
  'f828e3cc-ec1d-40e2-97ab-2f9591425297',
  '3188b195-fc2b-4122-ab95-e1a5aa425c43',
];

export default {
  async fetch(request) {
    if (!['GET', 'POST'].includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: 'GET, POST' } });
    }

    try {
      const access = await requireSuperAdmin(request.headers.get('Authorization'));
      if (access.status) return Response.json({ error: access.error }, { status: access.status });

      const db = getMuxAdmin();
      if (request.method === 'GET') {
        const partnerId = new URL(request.url).searchParams.get('restaurantId');
        if (partnerId !== null) {
          if (!isUploadId(partnerId)) return Response.json({ error: 'Invalid restaurant.' }, { status: 400 });
          const { data, error } = await db.from('menu_items').select('id, name')
            .eq('partner_id', partnerId).order('name');
          if (error) throw error;
          return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
        }

        const { data, error } = await db.from('profiles').select('id, full_name, username')
          .in('id', authorProfileIds).order('full_name');
        if (error) throw error;
        return Response.json(data.filter(profile => profile.full_name?.trim() || profile.username?.trim()), {
          headers: { 'Cache-Control': 'no-store' },
        });
      }

      const { authorId, dishId, restaurantId, uploadId } = await request.json().catch(() => null) || {};
      if (!authorProfileIds.includes(authorId) || ![dishId, restaurantId, uploadId].every(isUploadId)) {
        return Response.json({ error: 'Select an author, restaurant and dish, and upload a video.' }, { status: 400 });
      }

      const [upload, dish, author] = await Promise.all([
        db.from('mux_reel_uploads').select('status, mux_upload_id, asset_id, playback_id')
          .eq('id', uploadId).eq('partner_id', restaurantId).maybeSingle(),
        db.from('menu_items').select('id, partners:partner_id!inner(is_temporarily_suspended)').eq('id', dishId).eq('partner_id', restaurantId).maybeSingle(),
        db.from('profiles').select('full_name, username').eq('id', authorId).maybeSingle(),
      ]);
      for (const result of [upload, dish, author]) {
        if (result.error) throw result.error;
      }

      const authorName = author.data?.full_name?.trim() || author.data?.username?.trim();
      if (!dish.data || !authorName) {
        return Response.json({ error: 'The selected dish or author is unavailable.' }, { status: 400 });
      }
      if (dish.data.partners?.is_temporarily_suspended) {
        return Response.json({ error: 'This restaurant is unavailable.' }, { status: 400 });
      }
      const video = upload.data;
      if (video?.status !== 'ready' || !isMuxId(video.mux_upload_id) || !isMuxId(video.asset_id) || !isMuxId(video.playback_id)) {
        return Response.json({ error: 'This video is not ready to publish.' }, { status: 409 });
      }

      const asset = await muxRequest(`/assets/${video.asset_id}`);
      if (asset?.status !== 'ready' || asset.upload_id !== video.mux_upload_id ||
          !asset.playback_ids?.some(playback => playback.id === video.playback_id && playback.policy === 'public')) {
        return Response.json({ error: 'This video is not ready to publish.' }, { status: 409 });
      }
      const duration = Math.max(0, Number(asset.duration) || 0);
      const coverTime = Math.min(1, duration / 2, Math.max(0, duration - 0.1));
      const uploadPath = `mux:${video.mux_upload_id}`;

      const { error } = await db.from('reels').upsert({
        id: uploadId,
        partner_id: restaurantId,
        menu_item_id: dishId,
        profile_owner_id: profileOwnerId,
        author_name: authorName.slice(0, 100),
        upload_path: uploadPath,
        approval_status: 'approved',
        video_provider: 'mux',
        provider_video_id: video.asset_id,
        video_url: `https://stream.mux.com/${video.playback_id}.m3u8`,
        thumbnail_url: `https://image.mux.com/${video.playback_id}/thumbnail.jpg?time=${coverTime.toFixed(2)}&width=360`,
      }, { onConflict: 'id', ignoreDuplicates: true });
      if (error) throw error;
      return new Response(null, { status: 204 });
    } catch (error) {
      console.error('Admin reel publishing failed:', error.code || error.name);
      return Response.json({ error: 'Could not complete the video request. Please try again.' }, { status: 500 });
    }
  },
};
