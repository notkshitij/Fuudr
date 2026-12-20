import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Check, X, RefreshCw } from 'lucide-react';
import { supabase } from '../../supabaseClient';

function ReviewVideo({ url, poster }) {
  const ref = useRef(null);
  useEffect(() => {
    const video = ref.current;
    if (!video || !url) return;
    if (video.canPlayType('application/vnd.apple.mpegurl')) { video.src = url; return; }
    if (Hls.isSupported()) {
      const hls = new Hls();
      hls.loadSource(url);
      hls.attachMedia(video);
      return () => hls.destroy();
    }
  }, [url]);
  return <video ref={ref} poster={poster || undefined} controls playsInline preload="metadata" className="w-full md:w-40 aspect-[9/16] object-cover rounded-lg bg-black shrink-0" />;
}

export default function VideoApprovals() {
  const [status, setStatus] = useState('pending');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: queryError } = await supabase.rpc('admin_review_reels', { review_status: status });
    if (queryError) setError(queryError.message);
    else setRows(data || []);
    setLoading(false);
  }, [status]);
  useEffect(() => { load(); }, [load]);
  async function decide(id, decision) {
    setWorking(id);
    setError('');
    const { error: updateError } = await supabase.rpc('admin_decide_reel', { reel_id: id, decision });
    if (updateError) setError(updateError.message);
    else await load();
    setWorking(null);
  }
  return <main className="p-5 md:p-8 max-w-7xl mx-auto">
    <div className="flex items-center justify-between gap-4 mb-6">
      <div><h1 className="text-2xl font-semibold text-slate-900">Video approvals</h1><p className="text-sm text-slate-500 mt-1">Review videos before they appear in Fuudr.</p></div>
      <button onClick={load} aria-label="Refresh videos" className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50"><RefreshCw size={18}/></button>
    </div>
    <div className="flex gap-2 mb-6">{['pending', 'approved', 'rejected'].map(value => <button key={value} onClick={() => setStatus(value)} className={`px-4 py-2 rounded-lg text-sm capitalize ${status === value ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>{value}</button>)}</div>
    {error && <p role="alert" className="text-red-600 mb-4">{error}</p>}
    {loading ? <p className="text-slate-500">Loading videos…</p> : rows.length === 0 ? <p className="text-slate-500">No {status} videos.</p> :
      <div className="grid gap-4">{rows.map(row => <article key={row.id} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-5">
        <ReviewVideo url={row.video_url} poster={row.thumbnail_url} />
        <div className="flex-1 min-w-0">
          <div className="text-lg font-semibold text-slate-900">{row.dish_name || 'Unknown dish'}</div>
          <div className="text-sm text-slate-600 mt-1">{row.restaurant_name || 'Unknown restaurant'}</div>
          <div className="flex items-center gap-2 mt-4">
            {row.user_avatar_url && <img src={row.user_avatar_url} alt="" className="w-8 h-8 rounded-full object-cover" />}
            <div className="text-sm"><div className="font-medium text-slate-800">{row.user_name || 'Unknown user'}</div>{row.user_username && <div className="text-slate-500">@{row.user_username}</div>}</div>
          </div>
          <div className="text-xs text-slate-500 mt-3">{row.created_at ? new Date(row.created_at).toLocaleString() : 'Date unavailable'}</div>
          <div className="text-xs text-slate-400 mt-1 break-all">User ID: {row.user_id || 'Unknown'}</div>
          <div className="flex gap-2 mt-5">
            {status !== 'approved' && <button disabled={working === row.id} onClick={() => decide(row.id, 'approved')} className="inline-flex items-center gap-2 px-4 py-2 bg-green-700 text-white rounded-lg disabled:opacity-50"><Check size={16}/>Approve</button>}
            {status !== 'rejected' && <button disabled={working === row.id} onClick={() => decide(row.id, 'rejected')} className="inline-flex items-center gap-2 px-4 py-2 border border-red-200 text-red-700 rounded-lg disabled:opacity-50"><X size={16}/>Reject</button>}
          </div>
        </div>
      </article>)}</div>}
  </main>;
}
