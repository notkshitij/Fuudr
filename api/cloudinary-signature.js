import crypto from 'node:crypto';
import process from 'node:process';
import { createClient } from '@supabase/supabase-js';

const getAuthenticatedUser = async (req) => {
  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!token || !supabaseUrl || !supabaseKey) return null;

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getUser(token);
  return error ? null : data.user;
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required.' });

    const serverCredentials = process.env.CLOUDINARY_CLOUD_NAME || process.env.CLOUDINARY_API_KEY;
    const cloudName = (serverCredentials
      ? process.env.CLOUDINARY_CLOUD_NAME
      : process.env.VITE_CLOUDINARY_CLOUD_NAME)?.trim();
    const apiKey = (serverCredentials
      ? process.env.CLOUDINARY_API_KEY
      : process.env.VITE_CLOUDINARY_API_KEY)?.trim();
    const apiSecret = (serverCredentials
      ? process.env.CLOUDINARY_API_SECRET
      : process.env.CLOUDINARY_API_SECRET || process.env.VITE_CLOUDINARY_API_SECRET)?.trim();
    if (!cloudName || !apiKey || !apiSecret) {
      return res.status(500).json({ error: 'Cloudinary upload credentials are incomplete on the server.' });
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const signature = crypto
      .createHash('sha1')
      .update(`timestamp=${timestamp}${apiSecret}`)
      .digest('hex');

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ cloudName, apiKey, timestamp, signature });
  } catch (error) {
    console.error('Cloudinary signing error:', error);
    return res.status(500).json({ error: 'Could not authorize the image upload.' });
  }
}
