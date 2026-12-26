import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Trophy, X } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import './CreatorDrops.css';

const count = value => new Intl.NumberFormat('en-IN').format(Number(value) || 0);
const date = value => value ? new Date(value).toLocaleString('en-IN') : 'Date unavailable';

const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value);

export default function CreatorDrops() {
  const [posts, setPosts] = useState([]);
  const [excludedIds, setExcludedIds] = useState(new Set());
  const [savingUserId, setSavingUserId] = useState(null);
  const [actionError, setActionError] = useState('');
  const [activityDetail, setActivityDetail] = useState(null);
  const [query, setQuery] = useState('');
  const [poolInput, setPoolInput] = useState('');
  const [ranked, setRanked] = useState(false);
  const [section, setSection] = useState('posts');
  const [excludedOnly, setExcludedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadPosts = useCallback(async () => {
    setLoading(true);
    setError('');
    const [postsResult, exclusionsResult] = await Promise.all([
      supabase.rpc('admin_creator_drop_hits'),
      supabase.rpc('admin_list_creator_pool_exclusions'),
    ]);
    if (postsResult.error || exclusionsResult.error) {
      setPosts([]);
      setExcludedIds(new Set());
      const queryError = postsResult.error || exclusionsResult.error;
      setError(queryError.code === 'PGRST202'
        ? 'Creator pool functions are not available yet. Run the creator pool exclusions migration in Supabase.'
        : queryError.message || 'Could not load creator posts.');
    } else {
      setPosts(postsResult.data || []);
      setExcludedIds(new Set((exclusionsResult.data || []).map(row => row.user_id)));
    }
    setLoading(false);
  }, []);

  useEffect(() => { loadPosts(); }, [loadPosts]);

  const toggleExclusion = async userId => {
    const nextExcluded = !excludedIds.has(userId);
    setSavingUserId(userId);
    setActionError('');
    const { error: updateError } = await supabase.rpc('admin_set_creator_pool_exclusion', {
      p_user_id: userId,
      p_excluded: nextExcluded,
    });
    if (updateError) setActionError(updateError.message || 'Could not update creator pool eligibility.');
    else setExcludedIds(previous => {
      const next = new Set(previous);
      if (nextExcluded) next.add(userId);
      else next.delete(userId);
      return next;
    });
    setSavingUserId(null);
  };

  const openActivityBreakdown = async (subject, type, period) => {
    setActivityDetail({ subject, type, period, loading: true, breakdown: null, error: '' });
    const { data, error: queryError } = await supabase.rpc('admin_creator_drop_activity_breakdown', {
      p_period: period,
      p_reel_id: type === 'post' ? subject.id : null,
      p_user_id: type === 'creator' ? subject.id : null,
    }).single();
    setActivityDetail(current => current?.subject.id === subject.id && current.type === type && current.period === period
      ? { subject, type, period, loading: false, breakdown: data, error: queryError?.message || '' }
      : current);
  };

  const eligiblePosts = useMemo(() => posts.filter(post => !excludedIds.has(post.user_id)), [posts, excludedIds]);

  const rankedPosts = useMemo(() => [...eligiblePosts].sort((a, b) =>
    Number(b.hits_week || 0) - Number(a.hits_week || 0)
    || Number(b.hits_total || 0) - Number(a.hits_total || 0)
    || (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)
    || a.id.localeCompare(b.id)
  ), [eligiblePosts]);
  const rankById = useMemo(() => new Map(rankedPosts.map((post, index) => [post.id, index + 1])), [rankedPosts]);
  const filteredPosts = useMemo(() => {
    const term = query.trim().toLowerCase();
    const ordered = ranked ? rankedPosts : eligiblePosts;
    return term ? ordered.filter(post => [post.dish_name, post.restaurant_name, post.user_name, post.user_username]
      .some(value => value?.toLowerCase().includes(term))) : ordered;
  }, [eligiblePosts, rankedPosts, ranked, query]);
  const totals = useMemo(() => eligiblePosts.reduce((result, post) => ({
    today: result.today + Number(post.hits_today || 0),
    week: result.week + Number(post.hits_week || 0),
    all: result.all + Number(post.hits_total || 0),
  }), { today: 0, week: 0, all: 0 }), [eligiblePosts]);
  const enteredPool = Number(poolInput);
  const poolAmount = poolInput !== '' && Number.isFinite(enteredPool) && enteredPool >= 0 ? enteredPool : null;
  const projectedAmount = (hits, periodTotal) => poolAmount === null ? '—' : money(periodTotal > 0 ? poolAmount * Number(hits || 0) / periodTotal : 0);
  const creators = useMemo(() => Object.values(posts.reduce((result, post) => {
    if (!result[post.user_id]) result[post.user_id] = { id: post.user_id, name: post.user_name || 'Unknown user', username: post.user_username, posts: 0, today: 0, week: 0, all: 0 };
    const creator = result[post.user_id];
    creator.posts += 1;
    creator.today += Number(post.hits_today || 0);
    creator.week += Number(post.hits_week || 0);
    creator.all += Number(post.hits_total || 0);
    return result;
  }, {})).sort((a, b) => Number(excludedIds.has(a.id)) - Number(excludedIds.has(b.id)) || b.week - a.week), [posts, excludedIds]);

  const excludedCreatorCount = creators.filter(creator => excludedIds.has(creator.id)).length;
  const visibleCreators = excludedOnly ? creators.filter(creator => excludedIds.has(creator.id)) : creators;

  return (
    <main className="space-y-5 pb-10 font-outfit text-slate-900">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Creator drops</h1><p className="mt-1 text-sm text-slate-500">Approved user posts and their recorded activity.</p></div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => { setSection('creators'); setExcludedOnly(current => section === 'creators' ? !current : true); }} aria-pressed={section === 'creators' && excludedOnly} className={`rounded-lg border px-3 py-2 text-sm font-medium ${section === 'creators' && excludedOnly ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>Excluded {loading ? '' : `(${excludedCreatorCount})`}</button>
          <button type="button" onClick={loadPosts} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><RefreshCw size={15} className={loading ? 'animate-spin' : ''} /> Refresh</button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {[['Hits this week', totals.week], ['Hits today', totals.today], ['Eligible user posts', eligiblePosts.length]].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{loading || error ? '—' : count(value)}</p>{label === 'Hits this week' && <p className="mt-1 text-xs text-slate-500">Resets Monday at 12:00 AM IST</p>}</div>
        ))}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <label className="block text-sm font-medium text-slate-700">Creator pool (₹)
          <input type="number" min="0" step="0.01" inputMode="decimal" value={poolInput} onChange={event => setPoolInput(event.target.value)} placeholder="Enter amount" className="mt-1.5 block w-44 rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100" />
        </label>
        <p className="max-w-xl text-xs text-slate-500">Today amount = today’s hits ÷ all hits this week × weekly pool. Weekly amount uses all hits since Monday. Today amount is part of Weekly amount, not an extra payment. Nothing is paid from this page.</p>
      </div>

      {actionError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{actionError}</p>}
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</p>}

      {!error && <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4">
          <div role="tablist" aria-label="Creator drops sections" className="flex items-stretch gap-8 sm:gap-10">
            {[['posts', 'Posts', eligiblePosts.length], ['creators', 'Creators', creators.length]].map(([key, label, total]) => (
              <button key={key} type="button" role="tab" aria-selected={section === key} onClick={() => { setSection(key); setExcludedOnly(false); }} className={`relative flex items-center gap-2 py-4 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500 focus-visible:outline-offset-[-3px] ${section === key ? 'font-semibold text-slate-900' : 'font-medium text-slate-500 hover:text-slate-800'}`}>
                <span>{label}</span>
                {!loading && <span className="text-xs font-normal tabular-nums text-slate-400">{total}</span>}
                {section === key && <span aria-hidden="true" className="absolute -bottom-px left-0 right-0 h-[3px] rounded-full bg-orange-600" />}
              </button>
            ))}
          </div>
          {section === 'posts' && <div className="flex flex-wrap items-center gap-2 py-2"><button type="button" onClick={() => setRanked(current => !current)} aria-pressed={ranked} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${ranked ? 'border-orange-600 bg-orange-50 text-orange-700' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}><Trophy size={15} />{ranked ? 'Ranked this week' : 'Rank'}</button><label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm"><Search size={15} className="text-slate-400" /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search posts" className="w-40 outline-none sm:w-56" /></label></div>}
        </div>
        {section === 'posts' ? <div key="posts" role="tabpanel" className="creator-drops-slide-left">
        {loading ? <p className="p-8 text-center text-sm text-slate-500">Loading posts…</p> : filteredPosts.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">{query ? 'No posts match your search.' : 'No approved user posts yet.'}</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[1320px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-medium text-slate-500"><tr>{ranked && <th className="px-4 py-3">Rank</th>}<th className="px-4 py-3">Post</th><th className="px-4 py-3">Creator</th><th className="px-4 py-3 text-right">Saves</th><th className="px-4 py-3 text-right">Directions</th><th className="px-4 py-3 text-right">Order Online</th><th className="px-4 py-3 text-right">Today</th><th className="px-4 py-3 text-right">This week</th><th className="px-4 py-3 text-right">Weekly share</th><th className="px-4 py-3 text-right">Today amount</th><th className="px-4 py-3 text-right">Weekly amount</th><th className="px-4 py-3">Published</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{filteredPosts.map(post => (
              <tr key={post.id} className="hover:bg-slate-50">
                {ranked && <td className="px-4 py-3 font-semibold tabular-nums text-slate-700">{excludedIds.has(post.user_id) ? '—' : `#${rankById.get(post.id)}`}</td>}
                <td className="px-4 py-3"><p className="font-medium">{post.dish_name || 'Unknown dish'}</p><p className="text-xs text-slate-500">{post.restaurant_name || 'Unknown restaurant'}</p>{excludedIds.has(post.user_id) && <p className="mt-1 text-xs font-medium text-slate-500">Excluded from pool</p>}</td>
                <td className="px-4 py-3"><p>{post.user_name || 'Unknown user'}</p>{post.user_username && <p className="text-xs text-slate-500">@{post.user_username}</p>}</td>
                
                {[post.saves_total, post.directions_total, post.order_online_total].map((value, index) => <td key={index} className="px-4 py-3 text-right tabular-nums">{count(value)}</td>)}
                {[['today', post.hits_today], ['week', post.hits_week]].map(([period, hits]) => <td key={period} className="px-4 py-3 text-right tabular-nums"><button type="button" onClick={() => openActivityBreakdown(post, 'post', period)} aria-label={`Show ${period === 'today' ? 'today' : 'this week'} hit breakdown for ${post.dish_name || 'post'}`} className="rounded px-1 font-medium text-orange-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500">{count(hits)}</button></td>)}
                <td className="px-4 py-3 text-right font-medium tabular-nums">{excludedIds.has(post.user_id) ? '—' : `${totals.week ? (Number(post.hits_week || 0) / totals.week * 100).toFixed(1) : '0.0'}%`}</td>
                <td className="px-4 py-3 text-right tabular-nums">{excludedIds.has(post.user_id) ? '—' : projectedAmount(post.hits_today, totals.week)}</td>
                <td className="px-4 py-3 text-right font-semibold tabular-nums text-orange-700">{excludedIds.has(post.user_id) ? '—' : projectedAmount(post.hits_week, totals.week)}</td>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{date(post.created_at)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        </div> : <div key="creators" role="tabpanel" className="creator-drops-slide-right">
          {loading ? <p className="p-8 text-center text-sm text-slate-500">Loading creators…</p> : visibleCreators.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">{excludedOnly ? 'No excluded creators.' : 'No approved user posts yet.'}</p> : (
            <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-left text-sm">
              <thead className="bg-slate-50 text-xs font-medium text-slate-500"><tr><th className="px-4 py-3">Rank</th><th className="px-4 py-3">Creator</th><th className="px-4 py-3 text-right">Posts</th><th className="px-4 py-3 text-right">Today</th><th className="px-4 py-3 text-right">This week</th><th className="px-4 py-3 text-right">Weekly share</th><th className="px-4 py-3 text-right">Today amount</th><th className="px-4 py-3 text-right">Weekly amount</th><th className="px-4 py-3 text-right">Pool</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{visibleCreators.map((creator, index) => (
                <tr key={creator.id} className={excludedIds.has(creator.id) ? "bg-rose-50/80 hover:bg-rose-100/80" : "hover:bg-slate-50"}>
                  <td className="px-4 py-3 font-semibold tabular-nums text-slate-600">{excludedIds.has(creator.id) ? '—' : `#${index + 1}`}</td>
                  <td className="px-4 py-3"><p className="font-medium">{creator.name}</p>{excludedIds.has(creator.id) && <p className="text-xs font-medium text-slate-500">Excluded from pool</p>}{creator.username && <p className="text-xs text-slate-500">@{creator.username}</p>}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{count(creator.posts)}</td>
                  <td className="px-4 py-3 text-right tabular-nums"><button type="button" onClick={() => openActivityBreakdown(creator, 'creator', 'today')} aria-label={`Show today hit breakdown for ${creator.name}`} className="rounded px-1 font-medium text-orange-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500">{count(creator.today)}</button></td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums"><button type="button" onClick={() => openActivityBreakdown(creator, 'creator', 'week')} aria-label={`Show this week hit breakdown for ${creator.name}`} className="rounded px-1 font-medium text-orange-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500">{count(creator.week)}</button></td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{excludedIds.has(creator.id) ? '—' : `${totals.week ? (creator.week / totals.week * 100).toFixed(1) : '0.0'}%`}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{excludedIds.has(creator.id) ? '—' : projectedAmount(creator.today, totals.week)}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-orange-700">{excludedIds.has(creator.id) ? '—' : projectedAmount(creator.week, totals.week)}</td>
                  <td className="px-4 py-3 text-right"><button type="button" disabled={savingUserId === creator.id} onClick={() => toggleExclusion(creator.id)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">{savingUserId === creator.id ? 'Saving…' : excludedIds.has(creator.id) ? 'Include' : 'Exclude'}</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>}
      </section>}

      {activityDetail && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4" onMouseDown={event => { if (event.target === event.currentTarget) setActivityDetail(null); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="activity-breakdown-title" className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl">
          <div className="flex items-start justify-between gap-3"><div><h2 id="activity-breakdown-title" className="text-lg font-semibold">{activityDetail.period === 'today' ? 'Today’s hits' : 'This week’s hits'}</h2><p className="mt-1 text-sm text-slate-600">{activityDetail.type === 'post' ? `${activityDetail.subject.dish_name || 'Post'} · ${activityDetail.subject.restaurant_name || 'Restaurant'}` : activityDetail.subject.name}</p></div><button type="button" onClick={() => setActivityDetail(null)} aria-label="Close breakdown" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X size={18} /></button></div>
          {activityDetail.loading ? <p className="mt-5 text-sm text-slate-500">Loading breakdown…</p> : activityDetail.error ? <p role="alert" className="mt-5 text-sm text-rose-700">{activityDetail.error}</p> : <div className="mt-5 divide-y divide-slate-100 text-sm">
            {[['Saves', activityDetail.breakdown?.saves], ['Directions', activityDetail.breakdown?.directions], ['Order Online', activityDetail.breakdown?.order_online]].map(([label, value]) => <div key={label} className="flex justify-between py-2.5"><span className="text-slate-600">{label}</span><span className="font-semibold tabular-nums">{count(value)}</span></div>)}
            <div className="flex justify-between py-3 font-semibold"><span>{activityDetail.period === 'today' ? 'Total today' : 'Total this week'}</span><span className="tabular-nums">{count(Number(activityDetail.breakdown?.saves || 0) + Number(activityDetail.breakdown?.directions || 0) + Number(activityDetail.breakdown?.order_online || 0))}</span></div>
          </div>}
          <p className="mt-3 text-xs text-slate-500">{activityDetail.period === 'today' ? 'Since 12:00 AM' : 'Since Monday 12:00 AM'} · India time</p>
        </section>
      </div>}
    </main>
  );
}
