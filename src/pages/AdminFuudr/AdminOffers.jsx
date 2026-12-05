import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, ArrowLeft, Save, Eye } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { offerDocument } from '../../utils/offerHtml';

const emptyOffer = { title: '', html: '', is_published: false, starts_at: '', ends_at: '' };
const button = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold disabled:opacity-50';
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';

function localDate(value) {
  if (!value) return '';
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function status(offer) {
  if (!offer.is_published) return 'Draft';
  if (offer.ends_at && Date.parse(offer.ends_at) <= Date.now()) return 'Expired';
  if (offer.starts_at && Date.parse(offer.starts_at) > Date.now()) return 'Scheduled';
  return 'Published';
}

export default function AdminOffers() {
  const [offers, setOffers] = useState([]);
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');
  const [notice, setNotice] = useState('');

  async function loadOffers() {
    const { data, error } = await supabase.from('offers')
      .select('id,title,is_published,starts_at,ends_at,created_at').order('created_at', { ascending: false });
    if (error) setError('Could not load offers. Check that the offers database setup is complete and your account has admin access.');
    else setOffers(data || []);
    setLoading(false);
  }

  useEffect(() => {
    let active = true;
    void supabase.from('offers').select('id,title,is_published,starts_at,ends_at,created_at')
      .order('created_at', { ascending: false }).then(({ data, error }) => {
        if (!active) return;
        if (error) setError('Could not load offers. Check the database setup and admin access.');
        else setOffers(data || []);
        setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setPreview(draft?.html || ''), 350);
    return () => clearTimeout(timer);
  }, [draft?.html]);

  function startNew() {
    setError('');
    setNotice('');
    setDraft({ ...emptyOffer });
  }

  async function editOffer(id) {
    setBusy(true);
    setError('');
    const { data, error } = await supabase.from('offers').select('*').eq('id', id).single();
    if (error) setError('Could not load the offer. Please retry.');
    else setDraft({ ...data, starts_at: localDate(data.starts_at), ends_at: localDate(data.ends_at) });
    setBusy(false);
  }

  async function saveOffer(event) {
    event.preventDefault();
    setError('');
    if (!draft.html.trim()) { setError('Paste the offer HTML before saving.'); return; }
    if (new TextEncoder().encode(draft.html).length > 250000) {
      setError('Keep the HTML under 250 KB. Use HTTPS image URLs instead of embedded images.');
      return;
    }
    const payload = {
      title: draft.title.trim(),
      html: draft.html,
      is_published: draft.is_published,
      starts_at: draft.starts_at ? new Date(draft.starts_at).toISOString() : null,
      ends_at: draft.ends_at ? new Date(draft.ends_at).toISOString() : null,
    };
    if (!payload.title) { setError('Enter an offer title.'); return; }
    if (payload.starts_at && payload.ends_at && payload.ends_at <= payload.starts_at) {
      setError('The end date must be after the start date.');
      return;
    }
    setBusy(true);
    try {
      const query = draft.id
        ? supabase.from('offers').update(payload).eq('id', draft.id)
        : supabase.from('offers').insert(payload);
      const { error } = await query.select('id').single();
      if (error) throw error;
      setDraft(null);
      setNotice('Offer saved.');
      await loadOffers();
    } catch {
      setError('Could not save the offer. Your changes are still here. Please retry.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteOffer(offer) {
    if (!window.confirm(`Delete “${offer.title}”? It will be removed from the app.`)) return;
    setBusy(true);
    setError('');
    const { error } = await supabase.from('offers').delete().eq('id', offer.id).select('id').single();
    if (error) setError('Could not delete the offer. Please retry.');
    else await loadOffers();
    setBusy(false);
  }

  const change = (key, value) => setDraft(current => ({ ...current, [key]: value }));

  return (
    <section className="space-y-5">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-black tracking-tight text-slate-900">{draft ? draft.id ? 'Edit offer' : 'Add offer' : 'Offers'}</h1>
        {draft ? (
          <button type="button" className={button} disabled={busy} onClick={() => {
            if (window.confirm('Discard unsaved changes?')) { setDraft(null); setError(''); }
          }}><ArrowLeft size={16} /> Back</button>
        ) : <button type="button" className={button} onClick={startNew} disabled={busy}><Plus size={16} /> Add offer</button>}
      </header>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {notice && !draft && <p role="status" className="text-sm text-green-800">{notice}</p>}
      {draft ? (
        <form onSubmit={saveOffer} className="grid gap-6 xl:grid-cols-2">
          <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
            <label className="block space-y-2 text-sm font-medium">Title
              <input className={field} value={draft.title} maxLength={120} required disabled={busy} onChange={e => change('title', e.target.value)} />
            </label>
            <label className="block space-y-2 text-sm font-medium">HTML and CSS
              <textarea className={field + ' min-h-80 font-mono text-xs'} value={draft.html} required disabled={busy}
                spellCheck={false} onChange={e => change('html', e.target.value)} placeholder={'<style>\n  .offer { padding: 24px; background: #fff3dc; }\n</style>\n<section class="offer">\n  <h1>Your offer title</h1>\n  <a href="https://fuudr.com/restaurant/RESTAURANT_ID">View menu</a>\n</section>'} />
            </label>
            <p className="text-xs leading-relaxed text-slate-600">
              Paste a full HTML document or a fragment with inline CSS or style blocks. Use HTTPS image URLs.
              Buttons should be links. Scripts, embedded frames, and forms are disabled.
            </p>
            <details className="text-sm text-slate-600">
              <summary className="cursor-pointer font-medium">Button links</summary>
              <p className="mt-2 break-all">Restaurant: https://fuudr.com/restaurant/RESTAURANT_ID</p>
              <p className="mt-2 break-all">Dish video: https://fuudr.com/share/REEL_ID</p>
              <p className="mt-2">Other HTTPS links open in the browser. Configure discounts separately in coupons.</p>
            </details>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-2 text-sm font-medium">Starts at (optional)
                <input type="datetime-local" className={field} value={draft.starts_at} disabled={busy} onChange={e => change('starts_at', e.target.value)} />
              </label>
              <label className="space-y-2 text-sm font-medium">Ends at (optional)
                <input type="datetime-local" className={field} value={draft.ends_at} disabled={busy} onChange={e => change('ends_at', e.target.value)} />
              </label>
            </div>
            <p className="text-xs text-slate-500">Dates use your browser’s local timezone.</p>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={draft.is_published} disabled={busy} onChange={e => change('is_published', e.target.checked)} />
              Publish in app
            </label>
            <button type="submit" disabled={busy} className={button + ' bg-orange-600 text-white'}>
              <Save size={16} /> {busy ? 'Saving…' : 'Save offer'}
            </button>
          </div>
          <div className="space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold"><Eye size={16} /> Preview</h2>
            <iframe title="Offer preview" srcDoc={offerDocument(preview)}
              sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer"
              className="h-[680px] w-full max-w-[430px] rounded-xl border border-slate-200 bg-white" />
          </div>
        </form>
      ) : loading ? <p role="status" className="py-10 text-center text-slate-500">Loading offers…</p> : (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {offers.length === 0 ? <p className="p-8 text-center text-sm text-slate-600">No offers yet.</p> : offers.map(offer => (
            <div key={offer.id} className="flex flex-wrap items-center justify-between gap-3 p-5">
              <div><h2 className="font-semibold text-slate-900">{offer.title}</h2><p className="mt-1 text-sm text-slate-500">{status(offer)}</p></div>
              <div className="flex gap-2">
                <button className={button} disabled={busy} onClick={() => editOffer(offer.id)}><Pencil size={15} /> Edit</button>
                <button className={button + ' text-red-700'} disabled={busy} onClick={() => deleteOffer(offer)} aria-label={`Delete ${offer.title}`}><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
