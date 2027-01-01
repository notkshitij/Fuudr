import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Wallet } from 'lucide-react';
import { supabase } from '../../supabaseClient';

const statuses = ['pending', 'paid', 'failed', 'cancelled', 'all'];
const money = paise => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(paise / 100);
const badgeStyle = {
  pending: 'bg-amber-100 text-amber-800', paid: 'bg-emerald-100 text-emerald-800',
  failed: 'bg-red-100 text-red-700', cancelled: 'bg-slate-100 text-slate-600',
};
const pageSize = 50;

function WithdrawalCard({ row, onSaved }) {
  const [status, setStatus] = useState(row.status);
  const [reference, setReference] = useState(row.payment_reference || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const pending = row.status === 'pending';
  const editable = pending && Boolean(row.user_id);
  const unchanged = status === row.status && reference.trim() === (row.payment_reference || '');

  async function save(event) {
    event.preventDefault();
    if (busy.current || !editable || unchanged) return;
    if (status === 'paid' && !reference.trim()) { setError('Enter the UPI transaction reference before marking paid.'); return; }
    busy.current = true; setSaving(true); setError('');
    try {
      const { error: updateError } = await supabase.rpc('admin_update_creator_withdrawal', {
        p_id: row.id, p_status: status, p_payment_reference: reference.trim() || null,
      });
      if (updateError) throw updateError;
      onSaved(status);
    } catch (caught) {
      setError(caught.code === 'P0001' ? caught.message : 'Could not confirm the update. Refresh to check its status before trying again.');
    } finally {
      busy.current = false; setSaving(false);
    }
  }

  return <article className="rounded-xl border border-slate-200 bg-white p-4 md:p-5">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="font-semibold text-slate-900">{row.creator_name || row.creator_username || (row.user_id ? 'Creator' : 'Deleted account')}</h2>
        {row.creator_username && <p className="text-sm text-slate-500">@{row.creator_username}</p>}
        <p className="mt-2 text-xs text-slate-500">Requested {new Date(row.created_at).toLocaleString('en-IN')}</p>
      </div>
      <div className="text-right">
        <div className="text-xl font-bold text-slate-900">{money(row.amount_paise)}</div>
        <span className={`mt-1 inline-block rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${badgeStyle[row.status]}`}>{row.status}</span>
      </div>
    </div>
    <dl className="my-4 grid gap-3 text-sm sm:grid-cols-2">
      <div><dt className="text-xs text-slate-500">UPI ID</dt><dd className="mt-1 break-all font-medium text-slate-900 select-all">{row.upi_id || 'Not provided'}</dd></div>
      <div><dt className="text-xs text-slate-500">Request ID</dt><dd className="mt-1 break-all font-mono text-xs text-slate-600 select-all">{row.id}</dd></div>
    </dl>
    {editable ? <form onSubmit={save} className="border-t border-slate-100 pt-4">
      <div className="grid items-end gap-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
        <label className="block text-xs font-medium text-slate-600">Status
          <select aria-label={`Status for ${row.id}`} value={status} disabled={saving} onChange={event => { setStatus(event.target.value); setError(''); }}
            className="mt-1 block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 disabled:opacity-50">
            {statuses.filter(value => value !== 'all').map(value => <option value={value} key={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-slate-600">Payment reference{status === 'paid' ? ' (required)' : ''}
          <input value={reference} disabled={saving} maxLength={200} required={status === 'paid'} autoComplete="off"
            onChange={event => { setReference(event.target.value); setError(''); }} placeholder="UPI transaction ID / UTR"
            className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 disabled:opacity-50" />
        </label>
        <button type="submit" disabled={saving || unchanged} className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
      </div>
      <p className="mt-2 text-xs text-slate-500">Mark paid only after completing the UPI transfer. Failed or cancelled requests return the amount to the creator’s available balance. Final statuses cannot be changed.</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </form> : <div className="border-t border-slate-100 pt-3 text-sm">
      <p className="text-xs text-slate-500">Payment reference</p>
      <p className="mt-1 break-all font-medium text-slate-700 select-all">{row.payment_reference || '—'}</p>
      {row.reviewed_at && <p className="mt-2 text-xs text-slate-500">Updated {new Date(row.reviewed_at).toLocaleString('en-IN')}</p>}
      {pending && !row.user_id && <p className="mt-2 text-xs text-slate-500">The creator account has been deleted. This request is read-only.</p>}
    </div>}
  </article>;
}

export default function CreatorEarnings() {
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const generation = useRef(0);

  const load = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true); setError('');
    try {
      const { data, error: queryError } = await supabase.rpc('admin_creator_withdrawals', {
        p_status: status, p_offset: page * pageSize, p_limit: pageSize,
      });
      if (queryError) throw queryError;
      if (current !== generation.current) return;
      if (!data || !Array.isArray(data.rows) || !Number.isSafeInteger(data.total)) throw new Error('Invalid response');
      if (page > 0 && data.rows.length === 0) { setPage(value => value - 1); return; }
      setRows(data.rows); setTotal(data.total);
    } catch {
      if (current === generation.current) { setRows([]); setError('Could not load withdrawals. Please try again.'); }
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, [status, page]);

  useEffect(() => {
    let timer;
    const refresh = () => { clearTimeout(timer); timer = setTimeout(() => { void load(); }, 200); };
    refresh();
    const invalidate = () => { generation.current++; };
    const channel = supabase.channel('admin_creator_withdrawals_page')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'creator_reward_withdrawals' }, refresh).subscribe();
    window.addEventListener('focus', refresh);
    window.addEventListener('admin:refresh-withdrawals', refresh);
    const poll = setInterval(refresh, 30000);
    return () => {
      invalidate(); clearTimeout(timer); clearInterval(poll);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('admin:refresh-withdrawals', refresh);
      supabase.removeChannel(channel);
    };
  }, [load]);

  return <main className="mx-auto max-w-7xl p-5 md:p-8">
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div><h1 className="flex items-center gap-2 text-2xl font-semibold text-slate-900"><Wallet size={24} />Creator earnings</h1>
        <p className="mt-1 text-sm text-slate-500">Review withdrawal requests and record payments.</p></div>
      <button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh withdrawals" className="rounded-lg border border-slate-200 p-2 hover:bg-white disabled:opacity-50"><RefreshCw size={18} /></button>
    </div>
    <div className="mb-5 flex flex-wrap gap-2">{statuses.map(value => <button type="button" key={value} aria-pressed={status === value}
      onClick={() => { if (value === status) return; generation.current++; setRows([]); setLoading(true); setError(''); setNotice(''); setPage(0); setStatus(value); }}
      className={`rounded-lg px-4 py-2 text-sm capitalize ${status === value ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600'}`}>{value}</button>)}</div>
    {notice && <p role="status" className="mb-4 text-sm text-emerald-700">{notice}</p>}
    {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
    {loading && <p role="status" className="mb-3 text-sm text-slate-500">Loading withdrawals…</p>}
    {!loading && !error && rows.length === 0 && <p className="text-sm text-slate-500">No {status === 'all' ? '' : `${status} `}withdrawals.</p>}
    <div className="grid gap-4">{rows.map(row => <WithdrawalCard key={`${row.id}:${row.updated_at}`} row={row} onSaved={decision => {
      setNotice(decision === 'pending' ? 'Payment reference saved.' : `Withdrawal marked ${decision}.`);
      window.dispatchEvent(new CustomEvent('admin:refresh-withdrawals'));
    }} />)}</div>
    {!error && total > 0 && <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
      <p>{page * pageSize + 1}–{Math.min((page + 1) * pageSize, total)} of {total}</p>
      <div className="flex gap-2">
        <button disabled={loading || page === 0} onClick={() => { setRows([]); setPage(value => value - 1); }} className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40">Previous</button>
        <button disabled={loading || (page + 1) * pageSize >= total} onClick={() => { setRows([]); setPage(value => value + 1); }} className="rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-40">Next</button>
      </div>
    </div>}
  </main>;
}
