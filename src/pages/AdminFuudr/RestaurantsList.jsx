import { useEffect, useState, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../supabaseClient';
import { fetchAllPartners } from './utils/fetchAllPartners';
import AddRestaurantDialog from './AddRestaurantDialog';
import {
  Store,
  Plus,
  Search,
  Phone,
  Mail,
  MapPin,
  GraduationCap,
  Star,
  CheckCircle2,
  ExternalLink
} from 'lucide-react';

function RestaurantLogo({ url, name }) {
  const [failed, setFailed] = useState(false);

  if (!url?.trim() || failed) {
    return (
      <div aria-hidden="true" className="w-12 h-12 rounded-xl bg-gradient-to-br from-orange-400 to-orange-600 flex items-center justify-center text-white font-black text-lg shrink-0 shadow-sm">
        {name?.trim().charAt(0).toUpperCase() || 'R'}
      </div>
    );
  }

  return (
    <img
      src={url}
      loading="lazy"
      alt=""
      onError={() => setFailed(true)}
      className="w-12 h-12 rounded-xl object-cover border border-slate-100 shadow-sm shrink-0 bg-white"
    />
  );
}

export default function RestaurantsList() {
  const navigate = useNavigate();
  const addDialog = useRef(null);
  const latestFetch = useRef(0);
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState('all'); // 'all', 'poornima', 'regular', 'open'

  const fetchRestaurants = () => {
    const request = ++latestFetch.current;
    Promise.all([
      fetchAllPartners(() => supabase
        .rpc('admin_list_partners')
        .order('created_at', { ascending: false })),
      fetchAllPartners(() => supabase
        .from('partners')
        .select('id, is_temporarily_suspended'))
    ]).then(([partners, statuses]) => {
      if (request !== latestFetch.current) return;
      const suspensionMap = new Map(statuses.map(p => [p.id, p.is_temporarily_suspended]));
      setRestaurants(partners.map(r => ({
        ...r,
        is_temporarily_suspended: suspensionMap.get(r.id) ?? r.is_temporarily_suspended ?? false
      })));
      setLoadFailed(false);
    }).catch(err => {
      if (request !== latestFetch.current) return;
      console.error('Fetch error:', err);
      setLoadFailed(true);
    }).finally(() => {
      if (request === latestFetch.current) setLoading(false);
    });
  };

  useEffect(() => {
    fetchRestaurants();
    const sub = supabase
      .channel('admin_partners_channel')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'partners' }, fetchRestaurants)
      .subscribe();
    return () => supabase.removeChannel(sub);
  }, []);

  const counts = useMemo(() => {
    const total = restaurants.length;
    const poornima = restaurants.filter(r => r.is_poornima).length;
    const regular = total - poornima;
    const open = restaurants.filter(r => r.is_open !== false).length;
    const suspended = restaurants.filter(r => Boolean(r.is_temporarily_suspended)).length;
    return { total, poornima, regular, open, suspended };
  }, [restaurants]);

  const filtered = useMemo(() => {
    return restaurants.filter(r => {
      // Filter tab
      if (filterType === 'poornima' && !r.is_poornima) return false;
      if (filterType === 'regular' && r.is_poornima) return false;
      if (filterType === 'open' && r.is_open === false) return false;
      if (filterType === 'suspended' && !r.is_temporarily_suspended) return false;

      // Search query
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        r.restaurant_name?.toLowerCase().includes(q) ||
        r.owner_name?.toLowerCase().includes(q) ||
        r.mobile_number?.toLowerCase().includes(q) ||
        r.email?.toLowerCase().includes(q) ||
        r.address?.toLowerCase().includes(q) ||
        r.restaurant_type?.toLowerCase().includes(q)
      );
    });
  }, [restaurants, filterType, search]);

  return (
    <div className="font-outfit space-y-4 sm:space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Restaurants</h1>
        <button
          type="button"
          onClick={() => addDialog.current.showModal()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-orange-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-600"
        >
          <Plus size={16} aria-hidden="true" />
          Add Restaurant
        </button>
      </header>
      <AddRestaurantDialog
        dialogRef={addDialog}
        onAdded={() => {
          setSearch('');
          setFilterType('all');
          fetchRestaurants();
        }}
      />

      <dl className="grid grid-cols-2 gap-2 sm:gap-4">
        <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:gap-3 sm:px-4">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-orange-50 text-orange-600 sm:size-10">
            <Store size={18} aria-hidden="true" />
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-600">Registered Partners</dt>
            <dd className="text-xl font-black tabular-nums text-slate-900 sm:text-2xl">{loading ? '—' : counts.total}</dd>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:gap-3 sm:px-4">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 sm:size-10">
            <CheckCircle2 size={18} aria-hidden="true" />
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-600">Currently Open</dt>
            <dd className="text-xl font-black tabular-nums text-emerald-700 sm:text-2xl">{loading ? '—' : counts.open}</dd>
          </div>
        </div>
      </dl>

      {/* ── Filters & Search ── */}
      <div className="flex flex-col sm:flex-row gap-3">
        {/* Search */}
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search by restaurant name, owner, phone, email, address, type..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium text-slate-900 placeholder-slate-400 outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-500 transition-all"
          />
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl p-1 overflow-x-auto">
          <button
            onClick={() => setFilterType('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${filterType === 'all' ? 'bg-orange-500 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
              }`}
          >
            All Outlets ({counts.total})
          </button>
          <button
            onClick={() => setFilterType('poornima')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap ${filterType === 'poornima'
              ? 'bg-purple-600 text-white shadow-sm'
              : 'text-purple-700 bg-purple-50 hover:bg-purple-100/70'
              }`}
          >
            <GraduationCap size={14} />
            Inside Poornima ({counts.poornima})
          </button>
          <button
            onClick={() => setFilterType('regular')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${filterType === 'regular' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
              }`}
          >
            Off-Campus ({counts.regular})
          </button>
          <button
            onClick={() => setFilterType('open')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${filterType === 'open' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
              }`}
          >
            Open Now ({counts.open})
          </button>
          {counts.suspended > 0 && (
            <button
              onClick={() => setFilterType('suspended')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${filterType === 'suspended' ? 'bg-rose-600 text-white shadow-sm' : 'text-rose-700 bg-rose-50 hover:bg-rose-100/70'
                }`}
            >
              Suspended ({counts.suspended})
            </button>
          )}
        </div>
      </div>

      {/* ── Table ── */}
      {loadFailed && (
        <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
          Couldn’t load the full restaurant list.{' '}
          <button className="font-bold underline" onClick={fetchRestaurants}>Retry</button>
        </div>
      )}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="h-24 bg-white rounded-2xl border border-slate-100 animate-pulse" />
          ))}
        </div>
      ) : loadFailed && restaurants.length === 0 ? null : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 bg-white rounded-2xl border border-slate-200 text-center">
          <Store size={44} className="text-slate-300 mb-3" />
          <p className="font-bold text-slate-700 text-lg">No restaurant partners found</p>
          <p className="text-sm text-slate-400 mt-1 max-w-sm">No restaurants match your active filter or search keyword.</p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-100">
                  <th className="px-5 py-3.5 text-[11px] font-black text-slate-400 uppercase tracking-wider">Restaurant</th>
                  <th className="px-5 py-3.5 text-[11px] font-black text-slate-400 uppercase tracking-wider">Owner & Contact</th>
                  <th className="px-5 py-3.5 text-[11px] font-black text-slate-400 uppercase tracking-wider">Address & Location</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map(partner => {
                  const isSuspended = Boolean(partner.is_temporarily_suspended);
                  return (
                    <tr
                      key={partner.id}
                      className={`cursor-pointer transition-colors ${
                        isSuspended
                          ? 'bg-rose-50/90 hover:bg-rose-100/80 focus-within:bg-rose-100/80'
                          : 'hover:bg-orange-50/40 focus-within:bg-orange-50/40'
                      }`}
                      onClick={() => navigate(`/adminfuudr/restaurants/${partner.id}`)}
                      onKeyDown={event => {
                        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                          event.preventDefault();
                          navigate(`/adminfuudr/restaurants/${partner.id}`);
                        }
                      }}
                      tabIndex={0}
                    >

                      {/* Restaurant Info */}
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <RestaurantLogo
                            key={partner.logo_url}
                            url={partner.logo_url}
                            name={partner.restaurant_name}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-slate-900 text-sm">{partner.restaurant_name}</span>
                              {partner.is_poornima && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
                                  <GraduationCap size={11} /> Inside Poornima
                                </span>
                              )}
                              {isSuspended && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 uppercase tracking-wider">
                                  Suspended
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5">
                              <span className="capitalize">{partner.restaurant_type || 'Restaurant'}</span>
                              {partner.avg_rating > 0 && (
                                <>
                                  <span>•</span>
                                  <span className="flex items-center gap-0.5 text-amber-600 font-semibold">
                                    <Star size={11} className="fill-amber-400 text-amber-400" />
                                    {partner.avg_rating}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Owner & Contact */}
                      <td className="px-5 py-4">
                        <div className="font-bold text-slate-900 text-sm">{partner.owner_name || '—'}</div>
                        <div className="flex flex-col gap-0.5 mt-1 text-xs text-slate-500">
                          {partner.mobile_number && (
                            <a href={`tel:${partner.mobile_number}`} onClick={event => event.stopPropagation()} className="flex items-center gap-1.5 hover:text-orange-600 transition-colors">
                              <Phone size={12} className="text-slate-400" /> {partner.mobile_number}
                            </a>
                          )}
                          {partner.email && (
                            <a href={`mailto:${partner.email}`} onClick={event => event.stopPropagation()} className="flex items-center gap-1.5 hover:text-orange-600 transition-colors truncate max-w-[170px]">
                              <Mail size={12} className="text-slate-400" /> {partner.email}
                            </a>
                          )}
                        </div>
                      </td>

                      {/* Address & Location */}
                      <td className="px-5 py-4">
                        <div className="text-xs text-slate-600 max-w-[220px] line-clamp-2">
                          {partner.address || '—'}
                        </div>
                        {partner.google_map_link && (
                          <a
                            href={partner.google_map_link}
                            onClick={event => event.stopPropagation()}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-600 hover:text-orange-700 mt-1"
                          >
                            <MapPin size={11} /> View on Map <ExternalLink size={10} />
                          </a>
                        )}
                      </td>

                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400">Showing {filtered.length} of {restaurants.length} restaurant partners</span>
          </div>
        </div>
      )}

    </div>
  );
}
