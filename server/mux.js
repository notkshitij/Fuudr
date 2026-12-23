import { Buffer } from 'node:buffer';
import process from 'node:process';
import { createClient } from '@supabase/supabase-js';
import { isSuperAdmin } from '../shared/superAdmin.js';

const supabaseUrl = () => process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;

export const getMuxAdmin = () => {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl() || !key) throw new Error('Mux upload database access is not configured.');
  return createClient(supabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
};

const getAuthenticatedClient = async authorization => {
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) return { status: 401, error: 'Please sign in again.' };

  const key = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const supabase = createClient(supabaseUrl(), key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) return { status: 401, error: 'Please sign in again.' };
  return { supabase, user };
};

export const requireSuperAdmin = async authorization => {
  const auth = await getAuthenticatedClient(authorization);
  if (auth.status) return auth;
  if (!auth.user.email_confirmed_at || !(await isSuperAdmin(auth.supabase, auth.user))) {
    return { status: 403, error: 'Super Admin access is required.' };
  }
  return auth;
};

export const getVideoPartner = async (authorization, restaurantId) => {
  const auth = restaurantId === null
    ? await getAuthenticatedClient(authorization)
    : await requireSuperAdmin(authorization);
  if (auth.status) return auth;
  if (restaurantId !== null) {
    if (!isUploadId(restaurantId)) return { status: 400, error: 'A valid restaurant is required.' };
    const { data: restaurant, error } = await getMuxAdmin().from('partners')
      .select('id').eq('id', restaurantId).maybeSingle();
    if (error) throw error;
    if (!restaurant) return { status: 404, error: 'Restaurant was not found.' };
    return { partnerId: restaurant.id };
  }

  const { data: partner, error } = await auth.supabase.rpc('get_my_partner').maybeSingle();
  if (error) throw error;
  if (!partner?.id) return { status: 403, error: 'A partner profile is required to manage videos.' };
  return { partnerId: partner.id };
};

export const muxRequest = async (path, { method = 'GET', body } = {}) => {
  const { MUX_TOKEN_ID: id, MUX_TOKEN_SECRET: secret } = process.env;
  if (!id || !secret) throw new Error('Mux API credentials are not configured.');
  const response = await fetch(`https://api.mux.com/video/v1${path}`, {
    method,
    signal: AbortSignal.timeout(7000),
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) {
    const responseText = await response.text().catch(() => '');
    let detail = responseText;
    try {
      const payload = JSON.parse(responseText);
      detail = payload?.error?.messages?.join(' ') || payload?.error?.message ||
        payload?.error || payload?.message || responseText;
      if (typeof detail !== 'string') detail = JSON.stringify(detail);
    } catch {
      // Preserve plain-text error responses as returned by the upstream API.
    }
    const error = new Error(
      `Mux ${method} ${path.split('/')[1]} request failed (${response.status})` +
      `${detail ? `: ${detail}` : '.'}`,
    );
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return null;
  return (await response.json()).data;
};

export const isUploadId = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export const isMuxId = value => typeof value === 'string' && /^[a-z0-9]{1,128}$/i.test(value);

export async function recordMuxResult(admin, uploadId, asset, assetStatus) {
  const playbackId = asset?.playback_ids?.find(playback => playback.policy === 'public')?.id;
  const ready = assetStatus === 'ready' && isMuxId(playbackId);
  // Both the webhook and the status endpoint can observe the same result.
  const { data, error } = await admin.from('mux_reel_uploads')
    .update({
      status: ready ? 'ready' : 'errored',
      asset_id: asset?.id ?? null,
      playback_id: ready ? playbackId : null,
    })
    .eq('id', uploadId)
    .eq('status', 'processing')
    .select('asset_id, playback_id, status')
    .maybeSingle();
  if (error) throw error;
  return data;
}
