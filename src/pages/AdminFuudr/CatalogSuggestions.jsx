import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Store,
  Trash2,
  User,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import AdaptiveVideo from '../../components/AdaptiveVideo';
import { supabase } from '../../supabaseClient';
import { MoveToPendingModal } from './components/MoveToPendingModal';
import { getSwiggyDishSearchUrl } from '../../../shared/deliveryLinks';

const STATUS_TABS = ['pending', 'approved', 'rejected'];

const STATUS_STYLES = {
  pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  rejected: 'bg-rose-50 text-rose-700 ring-rose-200',
};

const draftFrom = row => ({
  restaurant_name: row.restaurant_name || '',
  dish_name: row.dish_name || '',
  address: row.address || '',
  latitude: row.latitude != null ? String(row.latitude) : '',
  longitude: row.longitude != null ? String(row.longitude) : '',
  maps_url: row.maps_url || '',
  suggested_price: row.suggested_price != null ? String(row.suggested_price) : '',
  category_id: row.category_id || '',
  is_on_zomato: row.is_on_zomato === true,
  is_on_swiggy: row.is_on_swiggy === true,
});

const escapeLike = value => value.replace(/[%_\\]/g, '\\$&');

const restaurantSearchUrl = (platform, name, address) => {
  const query = [name, address].filter(Boolean).join(' ').trim();
  if (!query) return '';
  if (platform === 'restaurant') return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  if (platform === 'zomato') return `https://www.google.com/search?q=${encodeURIComponent(`site:zomato.com ${query}`)}`;
  return `https://www.google.com/search?q=${encodeURIComponent(`site:swiggy.com ${query}`)}`;
};

const inputClass =
  'mt-1 block w-full rounded-[8px] border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-orange-400 focus:ring-2 focus:ring-orange-100';

function validateDraft(draft) {
  const restaurantName = draft.restaurant_name.trim();
  const dishName = draft.dish_name.trim();
  const mapsUrl = draft.maps_url.trim();
  const priceRaw = draft.suggested_price.trim();
  if (priceRaw && (!/^\d+(?:\.\d{1,2})?$/.test(priceRaw) || Number(priceRaw) <= 0 || Number(priceRaw) > 99999999.99)) {
    throw new Error('Enter a price greater than ₹0 with up to two decimals, or leave it blank.');
  }
  const latRaw = draft.latitude.trim();
  const lngRaw = draft.longitude.trim();

  if (!restaurantName) throw new Error('Restaurant name cannot be empty.');
  if (!dishName) throw new Error('Dish name cannot be empty.');
  if ((latRaw === '') !== (lngRaw === '')) {
    throw new Error('Enter both latitude and longitude, or leave both blank.');
  }

  const latitude = latRaw === '' ? null : Number(latRaw);
  const longitude = lngRaw === '' ? null : Number(lngRaw);
  if (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) {
    throw new Error('Latitude must be a number between -90 and 90.');
  }
  if (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
    throw new Error('Longitude must be a number between -180 and 180.');
  }
  if (mapsUrl && !/^https?:\/\//i.test(mapsUrl)) {
    throw new Error('Google Maps URL must start with http:// or https://.');
  }

  return {
    p_restaurant_name: restaurantName,
    p_dish_name: dishName,
    p_address: draft.address.trim() || null,
    p_latitude: latitude,
    p_longitude: longitude,
    p_maps_url: mapsUrl || null,
  };
}

function CatalogSuggestionCard({ row, status, categories, onReload, onError }) {
  const [draft, setDraft] = useState(() => draftFrom(row));
  const [isEditing, setIsEditing] = useState(false);
  const [partnerMode, setPartnerMode] = useState(row.existing_partner_id ? 'existing' : 'new');
  const [chosenPartner, setChosenPartner] = useState(null);
  const [chosenDish, setChosenDish] = useState(null);

  // Partner search state
  const [partnerQuery, setPartnerQuery] = useState('');
  const [partnerResults, setPartnerResults] = useState([]);
  const [searchingPartners, setSearchingPartners] = useState(false);
  const [partnerDropdownOpen, setPartnerDropdownOpen] = useState(false);

  // Dish autocomplete state
  const [dishOptions, setDishOptions] = useState([]);
  const [loadingDishes, setLoadingDishes] = useState(false);
  const [dishDropdownOpen, setDishDropdownOpen] = useState(false);

  // Misc action states
  const [workingAction, setWorkingAction] = useState(null);
  const [copiedUserId, setCopiedUserId] = useState(false);
  const [confirmPendingOpen, setConfirmPendingOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const partnerBoxRef = useRef(null);
  const dishBoxRef = useRef(null);
  const dishInputRef = useRef(null);

  const isWorking = workingAction !== null;
  const activePartnerId =
    partnerMode === 'existing' ? chosenPartner?.id || row.existing_partner_id || null : null;
  const shortUserId = row.submitted_by
    ? `${row.submitted_by.slice(0, 8)}…${row.submitted_by.slice(-4)}`
    : 'Unknown';

  const restaurantLinks = partnerMode === 'existing' ? chosenPartner : null;
  const lookupName = (isEditing ? draft.restaurant_name : row.restaurant_name || '').trim();
  const lookupAddress = (isEditing ? draft.address : row.address || '').trim();
  const platformLinks = [
    ['Zomato', restaurantLinks?.zomato_restaurant_url, 'zomato'],
    ['Swiggy', restaurantLinks?.swiggy_restaurant_url, 'swiggy'],
  ];

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = event => {
      if (partnerBoxRef.current && !partnerBoxRef.current.contains(event.target)) {
        setPartnerDropdownOpen(false);
      }
      if (dishBoxRef.current && !dishBoxRef.current.contains(event.target)) {
        setDishDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!confirmDeleteOpen) return undefined;
    const handleKeyDown = event => {
      if (event.key === 'Escape' && workingAction !== 'delete') setConfirmDeleteOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmDeleteOpen, workingAction]);

  const fetchPartners = useCallback(
    async rawQuery => {
      setSearchingPartners(true);
      try {
        const trimmed = (rawQuery || '').trim();
        let query = supabase
          .from('partners')
          .select('id,restaurant_name,address,latitude,longitude,google_map_link,zomato_restaurant_url,swiggy_restaurant_url')
          .order('restaurant_name', { ascending: true })
          .limit(20);
        if (trimmed) {
          const escaped = escapeLike(trimmed);
          query = query.or(`restaurant_name.ilike.%${escaped}%,address.ilike.%${escaped}%`);
        }
        const { data, error: searchError } = await query;
        if (searchError) throw searchError;

        // If the initial suggestion name has no exact match, show recent partners so admins can pick easily.
        if (trimmed && (!data || data.length === 0)) {
          const { data: fallbackData, error: fallbackError } = await supabase
            .from('partners')
            .select('id,restaurant_name,address,latitude,longitude,google_map_link,zomato_restaurant_url,swiggy_restaurant_url')
            .order('created_at', { ascending: false })
            .limit(20);
          if (!fallbackError) {
            setPartnerResults(fallbackData || []);
            return;
          }
        }
        setPartnerResults(data || []);
      } catch (caught) {
        onError(caught.message || 'Could not search existing restaurants.');
      } finally {
        setSearchingPartners(false);
      }
    },
    [onError]
  );

  const fetchDishesForPartner = useCallback(
    async (partnerId, { openDropdown = false } = {}) => {
      if (!partnerId) {
        setDishOptions([]);
        return;
      }
      setLoadingDishes(true);
      try {
        const { data, error: dishError } = await supabase
          .from('menu_items')
          .select('id,name,category_id,category_name,price,is_on_zomato,is_on_swiggy')
          .eq('partner_id', partnerId)
          .order('name', { ascending: true })
          .limit(200);
        if (dishError) throw dishError;
        const items = data || [];
        setDishOptions(items);
        if (openDropdown) {
          setDishDropdownOpen(true);
        }
      } catch (caught) {
        onError(caught.message || 'Could not load dishes for this restaurant.');
      } finally {
        setLoadingDishes(false);
      }
    },
    [onError]
  );

  // Debounced live partner search while typing inside the picker
  useEffect(() => {
    if (!isEditing || partnerMode !== 'existing' || !partnerDropdownOpen) return undefined;
    const timer = setTimeout(() => {
      fetchPartners(partnerQuery);
    }, 250);
    return () => clearTimeout(timer);
  }, [fetchPartners, isEditing, partnerDropdownOpen, partnerMode, partnerQuery]);

  // If a row already has existing_partner_id and admin opens Edit in existing mode, hydrate partner & dishes
  const hydrateExistingPartner = useCallback(
    async partnerId => {
      if (!partnerId) return;
      try {
        const { data, error: partnerError } = await supabase
          .from('partners')
          .select('id,restaurant_name,address,latitude,longitude,google_map_link,zomato_restaurant_url,swiggy_restaurant_url')
          .eq('id', partnerId)
          .maybeSingle();
        if (!partnerError && data) {
          setChosenPartner(current => current || data);
        }
      } catch {
        // Non-fatal: dishes will still load below.
      }
      await fetchDishesForPartner(partnerId);
    },
    [fetchDishesForPartner]
  );

  const openEdit = (modeOverride = null) => {
    onError('');
    setDraft(draftFrom(row));
    const nextMode = modeOverride || (chosenPartner || row.existing_partner_id ? 'existing' : 'new');
    setPartnerMode(nextMode);
    setIsEditing(true);

    if (nextMode === 'existing') {
      const targetPartnerId = chosenPartner?.id || row.existing_partner_id;
      if (targetPartnerId) {
        hydrateExistingPartner(targetPartnerId);
      } else {
        setPartnerQuery(row.restaurant_name || '');
        setPartnerDropdownOpen(true);
        fetchPartners(row.restaurant_name || '');
      }
    }
  };

  useEffect(() => {
    if (!row.existing_partner_id) return undefined;
    let active = true;
    supabase
      .from('partners')
      .select('id,restaurant_name,address,zomato_restaurant_url,swiggy_restaurant_url')
      .eq('id', row.existing_partner_id)
      .maybeSingle()
      .then(({ data }) => {
        if (active && data) setChosenPartner(current => current || data);
      });
    return () => { active = false; };
  }, [row.existing_partner_id]);

  const closeEdit = () => {
    onError('');
    setIsEditing(false);
    setPartnerDropdownOpen(false);
    setDishDropdownOpen(false);
    setDraft(draftFrom(row));
  };

  const switchPartnerMode = nextMode => {
    setPartnerMode(nextMode);
    setDishDropdownOpen(false);
    if (nextMode === 'new') {
      const submitted = draftFrom(row);
      setDraft(current => ({
        ...current,
        address: submitted.address,
        maps_url: submitted.maps_url,
        latitude: submitted.latitude,
        longitude: submitted.longitude,
      }));
      setChosenPartner(null);
      setChosenDish(null);
      setDishOptions([]);
      setPartnerDropdownOpen(false);
    } else {
      const targetPartnerId = chosenPartner?.id || row.existing_partner_id;
      if (targetPartnerId) {
        hydrateExistingPartner(targetPartnerId);
      } else {
        setPartnerQuery(draft.restaurant_name || row.restaurant_name || '');
        setPartnerDropdownOpen(true);
        fetchPartners(draft.restaurant_name || row.restaurant_name || '');
      }
    }
  };

  const selectPartner = async partner => {
    setChosenPartner(partner);
    setChosenDish(null);
    setPartnerQuery(partner.restaurant_name || '');
    setPartnerDropdownOpen(false);
    setDraft(current => ({
      ...current,
      restaurant_name: partner.restaurant_name || current.restaurant_name,
      address: partner.address || '',
      latitude: partner.latitude != null ? String(partner.latitude) : '',
      longitude: partner.longitude != null ? String(partner.longitude) : '',
      maps_url: partner.google_map_link || '',
    }));

    await fetchDishesForPartner(partner.id, { openDropdown: true });
    requestAnimationFrame(() => {
      dishInputRef.current?.focus();
    });
  };

  const unlinkPartner = () => {
    setChosenPartner(null);
    setChosenDish(null);
    setDishOptions([]);
    setPartnerQuery('');
    setPartnerDropdownOpen(true);
    setDishDropdownOpen(false);
    fetchPartners('');
  };

  const handleDishChange = value => {
    setDraft(current => ({ ...current, dish_name: value }));
    if (chosenDish && chosenDish.name.trim().toLowerCase() !== value.trim().toLowerCase()) {
      setChosenDish(null);
    }
    if (activePartnerId) {
      setDishDropdownOpen(true);
    }
  };

  const selectDish = dish => {
    setChosenDish(dish);
    setDraft(current => ({ ...current, dish_name: dish.name, category_id: dish.category_id || current.category_id,
      is_on_zomato: dish.is_on_zomato === true, is_on_swiggy: dish.is_on_swiggy === true }));
    setDishDropdownOpen(false);
  };

  const filteredDishes = useMemo(() => {
    const query = draft.dish_name.trim().toLowerCase();
    if (!query) return dishOptions;
    const exactOrPrefix = [];
    const contains = [];
    for (const dish of dishOptions) {
      const name = (dish.name || '').toLowerCase();
      if (name === query || name.startsWith(query)) exactOrPrefix.push(dish);
      else if (name.includes(query)) contains.push(dish);
    }
    return [...exactOrPrefix, ...contains];
  }, [dishOptions, draft.dish_name]);

  const copyUserId = async () => {
    if (!row.submitted_by) return;
    try {
      await navigator.clipboard.writeText(row.submitted_by);
      setCopiedUserId(true);
      setTimeout(() => setCopiedUserId(false), 1500);
    } catch {
      // Clipboard API may be unavailable in non-secure contexts.
    }
  };

  const saveChanges = async () => {
    const payload = validateDraft(draft);
    const { error: saveError } = await supabase.rpc('admin_update_catalog_suggestion', {
      p_suggestion_id: row.id,
      ...payload,
      p_existing_partner_id: partnerMode === 'existing' ? chosenPartner?.id || row.existing_partner_id || null : null,
    });
    if (saveError) throw saveError;
    const { error: menuError } = await supabase.rpc('admin_set_catalog_suggestion_menu_details', {
      p_suggestion_id: row.id,
      p_suggested_price: draft.suggested_price.trim() ? Number(draft.suggested_price) : null,
      p_category_id: draft.category_id || null,
    });
    if (menuError) throw menuError;
    const { error: platformsError } = await supabase.rpc('admin_set_catalog_suggestion_order_platforms', {
      p_suggestion_id: row.id,
      p_is_on_zomato: draft.is_on_zomato,
      p_is_on_swiggy: draft.is_on_swiggy,
    });
    if (platformsError) throw platformsError;
  };

  const runAction = async action => {
    setWorkingAction(action);
    onError('');
    try {
      if (action === 'approved' && !chosenDish && !draft.category_id) {
        openEdit();
        throw new Error('Choose a dish category before approving a new menu item.');
      }
      if (action === 'save' || (action === 'approved' && isEditing)) {
        await saveChanges();
      }
      if (action !== 'save') {
        const { error: decideError } = await supabase.rpc('admin_decide_catalog_suggestion', {
          p_suggestion_id: row.id,
          p_decision: action,
          p_partner_id:
            action === 'pending' ? null : partnerMode === 'existing' ? chosenPartner?.id || row.existing_partner_id || null : null,
          p_menu_item_id: action === 'pending' ? null : chosenDish?.id || null,
        });
        if (decideError) throw decideError;
        window.dispatchEvent(new CustomEvent('admin:refresh-review-counts'));
      }
      setIsEditing(false);
      setPartnerDropdownOpen(false);
      setDishDropdownOpen(false);
      await onReload();
    } catch (caught) {
      onError(caught.message || 'Could not save this suggestion.');
    } finally {
      setWorkingAction(null);
    }
  };

  const deleteSuggestion = async () => {
    setWorkingAction('delete');
    onError('');
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw new Error('Your admin session has expired.');

      const response = await fetch('/api/admin-delete-catalog-suggestion', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ suggestionId: row.id }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || 'Could not delete this catalog suggestion.');
      }

      setConfirmDeleteOpen(false);
      window.dispatchEvent(new CustomEvent('admin:refresh-review-counts'));
      await onReload();
    } catch (caught) {
      onError(caught.message || 'Could not delete this catalog suggestion.');
      setConfirmDeleteOpen(false);
    } finally {
      setWorkingAction(null);
    }
  };

  const linkedPartnerId = chosenPartner?.id || row.existing_partner_id || null;
  const hasLinkedPartnerOutsideEdit = Boolean(linkedPartnerId) && !isEditing && status === 'pending';

  return (
    <article className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md sm:flex-row sm:p-5">
      {/* Video Preview */}
      {row.video_url ? (
        <div className="w-full shrink-0 sm:w-44 md:w-48">
          <AdaptiveVideo
            src={row.video_url}
            poster={row.thumbnail_url || undefined}
            controls
            preload="metadata"
            className="aspect-[9/16] w-full rounded-[12px] border border-slate-200/80 bg-slate-950 object-cover shadow-sm"
          />
        </div>
      ) : (
        <div className="flex aspect-[9/16] w-full shrink-0 flex-col items-center justify-center rounded-[12px] border border-dashed border-slate-300 bg-slate-50 text-center text-xs text-slate-400 sm:w-44 md:w-48">
          <UtensilsCrossed size={22} className="mb-2 text-slate-300" />
          No video
        </div>
      )}

      {/* Details & Actions */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Title Row */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-xl font-bold text-slate-900">{row.dish_name || 'Untitled dish'}</h2>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize ring-1 ${
                  STATUS_STYLES[status] || STATUS_STYLES.pending
                }`}
              >
                {status}
              </span>
              {row.existing_partner_id && (
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                  Existing restaurant
                </span>
              )}
            </div>
            {!isEditing && (
              <div className="mt-2 space-y-1.5 text-sm">
                <p className="flex items-center gap-2 font-medium text-slate-800">
                  <Store size={15} className="shrink-0 text-slate-400" />
                  <span>{row.restaurant_name || 'Unknown restaurant'}</span>
                </p>
                <p className="text-xs text-slate-500">{row.category_name || 'Category not chosen'}{row.suggested_price != null ? ` · Suggested price ₹${row.suggested_price}` : ' · No price suggested'}</p>
              <p className={`flex items-start gap-2 ${row.address ? 'text-slate-600' : 'italic text-slate-400'}`}>
                  <MapPin size={15} className="mt-0.5 shrink-0 text-slate-400" />
                  <span>{row.address || 'No address supplied'}</span>
                </p>
              </div>
            )}
          </div>

          {status === 'pending' && (
            <button
              type="button"
              onClick={() => (isEditing ? closeEdit() : openEdit())}
              disabled={isWorking}
              aria-label={isEditing ? 'Cancel editing details' : 'Edit details'}
              title={isEditing ? 'Cancel editing' : 'Edit details'}
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border transition disabled:opacity-50 ${
                isEditing
                  ? 'border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200'
                  : 'border-slate-200 bg-white text-slate-500 hover:border-orange-300 hover:bg-orange-50 hover:text-orange-600'
              }`}
            >
              {isEditing ? <X size={16} /> : <Pencil size={15} />}
            </button>
          )}
        </div>

        {/* Linked Restaurant Summary (outside edit mode) */}
        {hasLinkedPartnerOutsideEdit && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs">
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-emerald-800">
              <Link2 size={13} className="shrink-0 text-emerald-600" />
              <span className="font-semibold">
                {chosenPartner ? (
                  <>
                    Will link to: <span className="font-bold">{chosenPartner.restaurant_name}</span>
                  </>
                ) : (
                  'Linked to an existing restaurant (no new partner will be created)'
                )}
              </span>
              {chosenDish && (
                <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                  Dish: {chosenDish.name}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <a
                href={`/adminfuudr/restaurants/${linkedPartnerId}/settings`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-emerald-700 underline hover:text-emerald-900"
              >
                Edit Restaurant
                <ExternalLink size={11} />
              </a>
              <button
                type="button"
                onClick={() => openEdit('existing')}
                className="font-semibold text-slate-600 underline hover:text-slate-900"
              >
                Change
              </button>
            </div>
          </div>
        )}

        <div className="mt-3 rounded-[10px] border border-slate-200 bg-slate-50 p-3 text-xs">
          <p className="font-semibold text-slate-700">Check restaurant availability</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {platformLinks.map(([label, url, platform]) => (
              <a
                key={platform}
                href={url || restaurantSearchUrl(platform, lookupName, lookupAddress)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-[7px] border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-orange-700 hover:border-orange-300 hover:bg-orange-50"
              >
                {url ? `Open ${label} restaurant` : `Search ${label}`}
                <ExternalLink size={11} />
              </a>
            ))}
            <a
              href={restaurantSearchUrl('restaurant', lookupName, lookupAddress)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-[7px] border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:border-slate-300 hover:bg-slate-100"
            >
              Search Restaurant <ExternalLink size={11} />
            </a>
          </div>
          <p className="mt-2 text-slate-500">
            {restaurantLinks
              ? 'Saved platform links open the restaurant directly. Search results help check platforms without a saved link.'
              : 'No linked restaurant details yet. Search results can help verify availability before marking the dish.'}
          </p>
        </div>

        {/* Inline Edit Panel */}
        {isEditing && (
          <div className="mt-3 space-y-4 rounded-[12px] border border-orange-200 bg-orange-50/40 p-4">
            {/* Segmented Mode Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex gap-1 rounded-[10px] border border-slate-200 bg-white p-1">
                <button
                  type="button"
                  onClick={() => switchPartnerMode('existing')}
                  className={`inline-flex items-center gap-1.5 rounded-[7px] px-3 py-1.5 text-xs font-semibold transition ${
                    partnerMode === 'existing'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Link2 size={13} />
                  Link Existing
                </button>
                <button
                  type="button"
                  onClick={() => switchPartnerMode('new')}
                  className={`inline-flex items-center gap-1.5 rounded-[7px] px-3 py-1.5 text-xs font-semibold transition ${
                    partnerMode === 'new'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Plus size={13} />
                  Create New
                </button>
              </div>

              {partnerMode === 'existing' && activePartnerId && (
                <a
                  href={`/adminfuudr/restaurants/${activePartnerId}/settings`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-orange-300 hover:text-orange-700"
                >
                  <Store size={13} />
                  Edit Restaurant
                  <ExternalLink size={11} />
                </a>
              )}
            </div>

            {partnerMode === 'new' && row.existing_partner_id && (
              <p className="rounded-[8px] border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Click <strong>Save changes</strong> to unlink the existing restaurant before approving as a new
                restaurant.
              </p>
            )}

            {/* Existing Restaurant Picker */}
            {partnerMode === 'existing' && (
              <div ref={partnerBoxRef} className="relative">
                <label className="block text-xs font-semibold text-slate-700">
                  Choose restaurant from partners
                </label>

                {chosenPartner && !partnerDropdownOpen ? (
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-emerald-200 bg-white p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-slate-900">{chosenPartner.restaurant_name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {chosenPartner.address ||
                          (chosenPartner.latitude != null && chosenPartner.longitude != null
                            ? `${Number(chosenPartner.latitude).toFixed(5)}, ${Number(chosenPartner.longitude).toFixed(5)}`
                            : 'No address on file')}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPartnerQuery('');
                          setPartnerDropdownOpen(true);
                          fetchPartners('');
                        }}
                        className="rounded-[7px] border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        Change
                      </button>
                      <button
                        type="button"
                        onClick={unlinkPartner}
                        aria-label="Unlink restaurant"
                        title="Unlink restaurant"
                        className="rounded-[7px] border border-rose-200 bg-white p-1 text-rose-500 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="relative mt-1">
                    <Search
                      size={14}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      value={partnerQuery}
                      onFocus={() => {
                        setPartnerDropdownOpen(true);
                        fetchPartners(partnerQuery);
                      }}
                      onChange={event => {
                        setPartnerQuery(event.target.value);
                        setPartnerDropdownOpen(true);
                      }}
                      onKeyDown={event => {
                        if (event.key === 'Escape') setPartnerDropdownOpen(false);
                      }}
                      placeholder="Search restaurants by name or address…"
                      className="block w-full rounded-[8px] border border-slate-300 bg-white py-2 pl-9 pr-8 text-sm text-slate-900 outline-none transition focus:border-orange-400 focus:ring-2 focus:ring-orange-100"
                    />
                    {searchingPartners && (
                      <Loader2
                        size={14}
                        className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-orange-500"
                      />
                    )}
                  </div>
                )}

                {partnerDropdownOpen && (
                  <div className="absolute left-0 right-0 z-30 mt-1 max-h-60 overflow-y-auto rounded-[10px] border border-slate-200 bg-white shadow-lg">
                    {searchingPartners && partnerResults.length === 0 ? (
                      <div className="flex items-center gap-2 px-3 py-3 text-xs text-slate-500">
                        <Loader2 size={13} className="animate-spin" />
                        Searching partners…
                      </div>
                    ) : partnerResults.length === 0 ? (
                      <p className="px-3 py-3 text-xs text-slate-500">No restaurants found in partners.</p>
                    ) : (
                      <ul className="divide-y divide-slate-100">
                        {partnerResults.map(place => {
                          const isSelected = chosenPartner?.id === place.id;
                          return (
                            <li key={place.id}>
                              <button
                                type="button"
                                onClick={() => selectPartner(place)}
                                className={`flex w-full items-start justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-orange-50 ${
                                  isSelected ? 'bg-orange-50/70' : ''
                                }`}
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold text-slate-900">
                                    {place.restaurant_name}
                                  </p>
                                  <p className="truncate text-xs text-slate-500">
                                    {place.address ||
                                      (place.latitude != null && place.longitude != null
                                        ? `${Number(place.latitude).toFixed(5)}, ${Number(place.longitude).toFixed(5)}`
                                        : 'No address supplied')}
                                  </p>
                                </div>
                                {isSelected && <Check size={14} className="mt-1 shrink-0 text-emerald-600" />}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Form Fields */}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-slate-600">
                Restaurant name
                <input
                  value={draft.restaurant_name}
                  placeholder="e.g. Bowls & Beyond"
                  onChange={event => setDraft(current => ({ ...current, restaurant_name: event.target.value }))}
                  className={inputClass}
                />
              </label>

              {/* Dish Name with Autocomplete Suggestions */}
              <div ref={dishBoxRef} className="relative">
                <label className="block text-xs font-semibold text-slate-600">
                  <span className="flex items-center justify-between gap-2">
                    <span>Dish name</span>
                    {loadingDishes && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-normal text-slate-400">
                        <Loader2 size={11} className="animate-spin" />
                        Loading menu…
                      </span>
                    )}
                    {!loadingDishes && chosenDish && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                        Matched menu item
                        <button
                          type="button"
                          onClick={() => setChosenDish(null)}
                          aria-label="Clear matched menu item"
                          className="text-emerald-600 hover:text-emerald-900"
                        >
                          <X size={10} />
                        </button>
                      </span>
                    )}
                  </span>
                  <input
                    ref={dishInputRef}
                    value={draft.dish_name}
                    placeholder={
                      activePartnerId ? 'Type or pick a dish from menu…' : 'e.g. Paneer Tikka Bowl'
                    }
                    onFocus={() => {
                      if (activePartnerId) setDishDropdownOpen(true);
                    }}
                    onChange={event => handleDishChange(event.target.value)}
                    onKeyDown={event => {
                      if (event.key === 'Escape') setDishDropdownOpen(false);
                    }}
                    className={inputClass}
                  />
                </label>

                {dishDropdownOpen && activePartnerId && (
                  <div className="absolute left-0 right-0 z-20 mt-1 max-h-52 overflow-y-auto rounded-[10px] border border-slate-200 bg-white shadow-lg">
                    {loadingDishes ? (
                      <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-slate-500">
                        <Loader2 size={13} className="animate-spin" />
                        Loading dishes from this restaurant…
                      </div>
                    ) : filteredDishes.length === 0 ? (
                      <p className="px-3 py-2.5 text-xs text-slate-500">
                        {dishOptions.length === 0
                          ? 'No menu items found for this restaurant yet — approving will create this dish.'
                          : 'No matching menu item — approving will create a new dish with this name.'}
                      </p>
                    ) : (
                      <ul className="divide-y divide-slate-100">
                        {filteredDishes.map(dish => {
                          const isSelected = chosenDish?.id === dish.id;
                          return (
                            <li key={dish.id}>
                              <button
                                type="button"
                                onClick={() => selectDish(dish)}
                                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-orange-50 ${
                                  isSelected ? 'bg-orange-50/70' : ''
                                }`}
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-medium text-slate-900">{dish.name}</p>
                                  {(dish.category_name || dish.price != null) && (
                                    <p className="truncate text-[11px] text-slate-400">
                                      {[
                                        dish.category_name,
                                        dish.price != null ? `₹${dish.price}` : null,
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </p>
                                  )}
                                </div>
                                {isSelected && <Check size={14} className="shrink-0 text-emerald-600" />}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <label className="block text-xs font-semibold text-slate-600">
                Suggested dish price (optional)
                <input inputMode="decimal" value={draft.suggested_price} placeholder="₹ Price" onChange={event => setDraft(current => ({ ...current, suggested_price: event.target.value }))} className={inputClass} />
              </label>
              <label className="block text-xs font-semibold text-slate-600">
                Dish category
                <select value={draft.category_id} onChange={event => setDraft(current => ({ ...current, category_id: event.target.value }))} disabled={Boolean(chosenDish)} className={inputClass}>
                  <option value="">Choose a category</option>
                  {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
                </select>
                {chosenDish && <span className="mt-1 block text-[11px] font-normal text-slate-500">The existing menu item's category will be kept.</span>}
              </label>
              <fieldset className="space-y-2 sm:col-span-2">
                <legend className="text-xs font-semibold text-slate-600">Order Online availability</legend>
                <p className="text-xs font-normal text-slate-500">Check the restaurant links or searches above, then mark platforms where this dish is available.</p>
                <div className="flex flex-wrap gap-4">
                  {[['is_on_zomato', 'Zomato'], ['is_on_swiggy', 'Swiggy']].map(([field, label]) => (
                    <label key={field} className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                      <input type="checkbox" checked={draft[field]} onChange={event => setDraft(current => ({ ...current, [field]: event.target.checked }))} className="h-4 w-4 accent-orange-500" />
                      {label}
                    </label>
                  ))}
                </div>
                {draft.is_on_swiggy && (() => {
                  const previewUrl = getSwiggyDishSearchUrl(
                    partnerMode === 'existing' ? chosenPartner?.swiggy_restaurant_url : '',
                    draft.dish_name
                  );
                  return (
                    <div className="mt-2 rounded-[10px] border border-slate-200 bg-white p-3 text-xs">
                      <p className="mb-1 font-semibold text-slate-700">Swiggy link preview</p>
                      {previewUrl ? (
                        <a
                          href={previewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex flex-wrap items-center gap-1 break-all font-medium text-orange-600 underline underline-offset-2 hover:text-orange-700"
                        >
                          <span>{previewUrl}</span>
                          <ExternalLink size={12} className="shrink-0" />
                        </a>
                      ) : !activePartnerId ? (
                        <p className="text-slate-500">
                          Link an existing restaurant with a valid Swiggy link to preview its dish search.
                        </p>
                      ) : (
                        <p className="text-slate-500">
                          Enter a dish name and save a valid Swiggy restaurant link in{' '}
                          <a
                            href={`/adminfuudr/restaurants/${activePartnerId}/settings`}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-orange-600 underline hover:text-orange-700"
                          >
                            Edit Restaurant
                          </a>{' '}
                          to preview its search.
                        </p>
                      )}
                    </div>
                  );
                })()}
              </fieldset>
              {partnerMode === 'new' && [
                ['address', 'Address', 'Full street address'],
                ['maps_url', 'Google Maps URL', 'https://maps.google.com/...'],
                ['latitude', 'Latitude', '26.88908'],
                ['longitude', 'Longitude', '75.77007'],
              ].map(([field, label, placeholder]) => (
                <label key={field} className="block text-xs font-semibold text-slate-600">
                  {label}
                  <input
                    value={draft[field]}
                    placeholder={placeholder}
                    onChange={event => setDraft(current => ({ ...current, [field]: event.target.value }))}
                    className={inputClass}
                  />
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={closeEdit}
                disabled={isWorking}
                className="rounded-[8px] border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isWorking}
                onClick={() => runAction('save')}
                className="inline-flex items-center gap-1.5 rounded-[8px] bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-orange-700 disabled:opacity-50"
              >
                {workingAction === 'save' ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                Save changes
              </button>
            </div>
          </div>
        )}

        {/* Map & Approved Restaurant Links */}
        {(row.maps_url || (row.latitude != null && row.longitude != null) || row.approved_partner_id) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {row.maps_url && (
              <a
                href={row.maps_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 transition hover:bg-orange-100"
              >
                <ExternalLink size={13} />
                Google Maps link
              </a>
            )}
            {row.latitude != null && row.longitude != null && (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  `${row.latitude},${row.longitude}`
                )}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700"
              >
                <MapPin size={13} className="text-orange-500" />
                {Number(row.latitude).toFixed(5)}, {Number(row.longitude).toFixed(5)}
                <ExternalLink size={11} className="opacity-70" />
              </a>
            )}
            {row.approved_partner_id && (
              <a
                href={`/adminfuudr/restaurants/${row.approved_partner_id}`}
                className="inline-flex items-center gap-1.5 rounded-[8px] border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
              >
                <Store size={13} />
                Open approved restaurant
                <ExternalLink size={11} />
              </a>
            )}
          </div>
        )}

        {/* Metadata */}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <Clock size={12} className="text-slate-400" />
            Submitted {row.created_at ? new Date(row.created_at).toLocaleString() : '—'}
          </span>
          {row.reviewed_at && (
            <span className="inline-flex items-center gap-1.5">
              <Check size={12} className="text-slate-400" />
              Reviewed {new Date(row.reviewed_at).toLocaleString()}
            </span>
          )}
          <button
            type="button"
            onClick={copyUserId}
            title={row.submitted_by ? `Copy user ID: ${row.submitted_by}` : 'User ID unavailable'}
            className="inline-flex items-center gap-1.5 rounded-[6px] px-1.5 py-0.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <User size={12} className="text-slate-400" />
            <span className="font-mono text-[11px]">{shortUserId}</span>
            {row.submitted_by &&
              (copiedUserId ? (
                <Check size={11} className="text-emerald-600" />
              ) : (
                <Copy size={11} className="opacity-60" />
              ))}
          </button>
        </div>

        {/* Footer Actions */}
        <div className="mt-auto pt-4">
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
            {status === 'pending' && (
              <>
                {!isEditing && (
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={() => openEdit('existing')}
                    className="inline-flex items-center gap-1.5 rounded-[10px] border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700 disabled:opacity-50"
                  >
                    <Link2 size={15} />
                    {chosenPartner || row.existing_partner_id ? 'Change restaurant' : 'Link existing'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => runAction('approved')}
                  className="inline-flex items-center gap-2 rounded-[10px] bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  {workingAction === 'approved' ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Check size={16} />
                  )}
                  Approve catalog data
                </button>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => runAction('rejected')}
                  className="inline-flex items-center gap-2 rounded-[10px] border border-rose-200 bg-white px-4 py-2.5 text-sm font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50"
                >
                  {workingAction === 'rejected' ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <X size={16} />
                  )}
                  Reject
                </button>
              </>
            )}
            {status === 'approved' && (
              <button
                type="button"
                disabled={isWorking}
                onClick={() => setConfirmPendingOpen(true)}
                className="inline-flex items-center gap-2 rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-700 transition hover:bg-amber-100 disabled:opacity-50"
              >
                {workingAction === 'pending' ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <RotateCcw size={15} />
                )}
                Move to Pending
              </button>
            )}
            <button
              type="button"
              disabled={isWorking}
              onClick={() => setConfirmDeleteOpen(true)}
              className="ml-auto inline-flex items-center gap-2 rounded-[10px] border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
            >
              {workingAction === 'delete' ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Trash2 size={15} />
              )}
              Delete
            </button>
          </div>
        </div>
      </div>

      <MoveToPendingModal
        open={confirmPendingOpen}
        title="Move suggestion to Pending?"
        description={`"${row.dish_name || 'This suggestion'}" (${row.restaurant_name || 'Unknown restaurant'}) will be moved back to Pending along with its linked video.`}
        loading={workingAction === 'pending'}
        onCancel={() => setConfirmPendingOpen(false)}
        onConfirm={async () => {
          await runAction('pending');
          setConfirmPendingOpen(false);
        }}
      />

      {confirmDeleteOpen && typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
            onMouseDown={event => {
              if (event.target === event.currentTarget && workingAction !== 'delete') {
                setConfirmDeleteOpen(false);
              }
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-suggestion-title"
              className="font-outfit w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
            >
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-[12px] bg-rose-50 text-rose-600 ring-1 ring-rose-200">
                <Trash2 size={18} />
              </div>
              <h2 id="delete-suggestion-title" className="text-lg font-bold text-slate-900">
                Delete catalog suggestion?
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                Permanently delete <strong>{row.dish_name || 'this suggestion'}</strong>
                {row.restaurant_name ? ` (${row.restaurant_name})` : ''} from the catalog suggestions table? This cannot be undone.
              </p>
              <div className="mt-6 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={workingAction === 'delete'}
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="rounded-[10px] border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={workingAction === 'delete'}
                  onClick={deleteSuggestion}
                  className="inline-flex items-center gap-2 rounded-[10px] bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-50"
                >
                  {workingAction === 'delete' && <Loader2 size={14} className="animate-spin" />}
                  Delete
                </button>
              </div>
            </section>
          </div>,
          document.body
        )}
    </article>
  );
}

export default function CatalogSuggestions() {
  const [status, setStatus] = useState('pending');
  const [rows, setRows] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    supabase.from('dish_categories').select('id,name').order('name').then(({ data, error: categoryError }) => {
      if (!active) return;
      if (categoryError) setError(categoryError.message);
      else setCategories(data || []);
    });
    return () => { active = false; };
  }, []);

  const fetchSuggestions = useCallback(async targetStatus => {
    const { data, error: loadError } = await supabase.rpc('admin_review_catalog_suggestions', {
      review_status: targetStatus,
    });
    if (loadError) throw loadError;
    return data || [];
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRows(await fetchSuggestions(status));
    } catch (caught) {
      setError(caught.message || 'Could not load catalog suggestions.');
    } finally {
      setLoading(false);
    }
  }, [fetchSuggestions, status]);

  useEffect(() => {
    let active = true;
    fetchSuggestions(status)
      .then(data => {
        if (!active) return;
        setError('');
        setRows(data);
      })
      .catch(caught => {
        if (!active) return;
        setError(caught.message || 'Could not load catalog suggestions.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchSuggestions, status]);

  const changeTab = nextStatus => {
    if (nextStatus === status) return;
    setLoading(true);
    setError('');
    setStatus(nextStatus);
  };

  return (
    <main className="font-outfit mx-auto max-w-7xl space-y-6 p-5 md:p-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-orange-500">Moderation</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Catalog suggestions
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Verify restaurant locations and dishes before adding them to Fuudr. Videos need separate approval.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          aria-label="Refresh suggestions"
          className="inline-flex items-center justify-center gap-2 self-start rounded-[10px] border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* Status Tabs */}
      <div className="inline-flex gap-1 rounded-[12px] border border-slate-200 bg-white p-1 shadow-sm">
        {STATUS_TABS.map(value => (
          <button
            key={value}
            type="button"
            onClick={() => changeTab(value)}
            className={`rounded-[8px] px-4 py-2 text-sm font-semibold capitalize transition ${
              status === value
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            {value}
          </button>
        ))}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-[12px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            aria-label="Dismiss error"
            className="shrink-0 rounded-[6px] p-0.5 text-rose-500 hover:bg-rose-100 hover:text-rose-700"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="grid gap-4">
          {[1, 2].map(item => (
            <div
              key={item}
              className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row"
            >
              <div className="aspect-[9/16] w-full animate-pulse rounded-[12px] bg-slate-100 sm:w-44" />
              <div className="flex-1 space-y-3 py-1">
                <div className="h-6 w-48 animate-pulse rounded-[6px] bg-slate-100" />
                <div className="h-4 w-36 animate-pulse rounded-[6px] bg-slate-100" />
                <div className="h-4 w-64 animate-pulse rounded-[6px] bg-slate-100" />
                <div className="h-10 w-56 animate-pulse rounded-[8px] bg-slate-100 pt-4" />
              </div>
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <Store className="mx-auto text-slate-300" size={32} />
          <p className="mt-3 text-base font-semibold text-slate-800">No {status} suggestions</p>
          <p className="mt-1 text-sm text-slate-500">
            New catalog submissions marked as {status} will appear here.
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {rows.map(row => (
            <CatalogSuggestionCard
                categories={categories}
              key={row.id}
              row={row}
              status={status}
              onReload={load}
              onError={setError}
            />
          ))}
        </div>
      )}
    </main>
  );
}
