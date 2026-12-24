import { useCallback, useEffect, useState } from 'react';
import AdaptiveVideo from '../../components/AdaptiveVideo';
import { Check, X, RefreshCw, RotateCcw } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { PublishReelDialog } from './components/PublishReelDialog';
import { MoveToPendingModal } from './components/MoveToPendingModal';

function ReviewVideo({ url, poster }) {
  return <AdaptiveVideo src={url} poster={poster || undefined} controls preload="metadata" className="w-full md:w-40 aspect-[9/16] object-cover rounded-lg bg-black shrink-0" />;
}

export default function VideoApprovals() {
  const [status, setStatus] = useState('pending');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(null);
  const [confirmPendingRow, setConfirmPendingRow] = useState(null);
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
    else {
      window.dispatchEvent(new CustomEvent('admin:refresh-review-counts'));
      await load();
    }
    setWorking(null);
  }
  return <main className="p-5 md:p-8 max-w-7xl mx-auto">
    <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
      <div><h1 className="text-2xl font-semibold text-slate-900">Video approvals</h1><p className="text-sm text-slate-500 mt-1">Review videos before they appear in Fuudr.</p></div>
      <div className="flex items-center gap-2">
        <PublishReelDialog onPublished={() => {
          setNotice('Video published to the Fuudr feed.');
          if (status === 'approved') load();
          else setStatus('approved');
        }} />
        <button onClick={load} aria-label="Refresh videos" className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50"><RefreshCw size={18}/></button>
      </div>
    </div>
    <div className="flex gap-2 mb-6">{['pending', 'approved', 'rejected'].map(value => <button key={value} onClick={() => setStatus(value)} className={`px-4 py-2 rounded-lg text-sm capitalize ${status === value ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-600'}`}>{value}</button>)}</div>
    {notice && <p role="status" className="mb-4 text-sm font-medium text-emerald-700">{notice}</p>}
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
          <div className="flex flex-wrap gap-2 mt-5">
            {status !== 'approved' && <button disabled={working === row.id} onClick={() => decide(row.id, 'approved')} className="inline-flex items-center gap-2 px-4 py-2 bg-green-700 text-white rounded-lg disabled:opacity-50"><Check size={16}/>Approve</button>}
            {status === 'approved' && <button disabled={working === row.id} onClick={() => setConfirmPendingRow(row)} className="inline-flex items-center gap-2 px-4 py-2 border border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 rounded-lg disabled:opacity-50"><RotateCcw size={16}/>Move to Pending</button>}
            {status !== 'rejected' && <button disabled={working === row.id} onClick={() => decide(row.id, 'rejected')} className="inline-flex items-center gap-2 px-4 py-2 border border-red-200 text-red-700 rounded-lg disabled:opacity-50"><X size={16}/>Reject</button>}
          </div>
        </div>
      </article>)}</div>}
    <MoveToPendingModal
      open={Boolean(confirmPendingRow)}
      title="Move video to Pending?"
      description={`"${confirmPendingRow?.dish_name || 'This video'}" will be moved back to Pending for review.`}
      loading={Boolean(confirmPendingRow) && working === confirmPendingRow.id}
      onCancel={() => setConfirmPendingRow(null)}
      onConfirm={async () => {
        if (!confirmPendingRow) return;
        const targetId = confirmPendingRow.id;
        await decide(targetId, 'pending');
        setConfirmPendingRow(null);
      }}
    />
  </main>;
}
