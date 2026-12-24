import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, ExternalLink, Loader2, MapPin, Star, Store, X } from 'lucide-react';
import { supabase } from '../../supabaseClient';
import { uploadToCloudinary } from '../../utils/cloudinary';
import { restaurantTypes } from '../../../shared/restaurantTypes';
import {
  extractCoordinatesFromGoogleMaps,
  isAllowedGoogleMapsUrl,
  isValidCoordinates,
} from '../../../shared/parseGoogleMapsLocation';

const fieldClass =
  'mt-1 block w-full min-h-10 !rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20';

export default function AddRestaurantDialog({ dialogRef, onAdded }) {
  const [mapsLink, setMapsLink] = useState('');
  const [linkCoords, setLinkCoords] = useState(null);
  const [fetchingCoords, setFetchingCoords] = useState(false);
  const [coordError, setCoordError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [uploadedLogo, setUploadedLogo] = useState(null);
  const resolveAbortRef = useRef(null);
  const resolveTimerRef = useRef(null);
  const nameInputRef = useRef(null);

  const trimmedLink = mapsLink.trim();
  const hasLinkInput = trimmedLink.length > 0;
  const effectiveLocation = linkCoords;

  const hasValidCoords = Boolean(
    effectiveLocation && isValidCoordinates(effectiveLocation.latitude, effectiveLocation.longitude)
  );
  const submitDisabled = saving || fetchingCoords || !hasValidCoords;

  useEffect(() => {
    return () => {
      clearTimeout(resolveTimerRef.current);
      resolveAbortRef.current?.abort();
    };
  }, []);

  function handleMapsLinkChange(event) {
    const nextValue = event.target.value;
    clearTimeout(resolveTimerRef.current);
    resolveAbortRef.current?.abort();
    setMapsLink(nextValue);
    setError('');

    const raw = nextValue.trim();
    if (!raw) {
      setLinkCoords(null);
      setFetchingCoords(false);
      setCoordError('');
      return;
    }

    const directCoords = extractCoordinatesFromGoogleMaps(raw);
    if (directCoords) {
      const normalizedLink = isAllowedGoogleMapsUrl(raw)
        ? raw
        : `https://www.google.com/maps/search/?api=1&query=${directCoords.latitude},${directCoords.longitude}`;
      setLinkCoords({
        ...directCoords,
        googleMapLink: normalizedLink,
        rating: null,
        totalReviews: null,
      });
      setCoordError('');
    } else if (!isAllowedGoogleMapsUrl(raw)) {
      setLinkCoords(null);
      setFetchingCoords(false);
      setCoordError('Enter a valid Google Maps link (e.g. maps.app.goo.gl or google.com/maps) or lat, lng.');
      return;
    } else {
      setLinkCoords(null);
      setCoordError('');
    }

    const controller = new AbortController();
    resolveAbortRef.current = controller;
    setFetchingCoords(true);

    resolveTimerRef.current = setTimeout(async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session) throw new Error('Your admin session has expired.');

        const response = await fetch('/api/resolve-maps-link', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            url: raw,
            name: nameInputRef.current?.value?.trim() || '',
          }),
        });
        const body = await response.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (!response.ok || !isValidCoordinates(body?.latitude, body?.longitude)) {
          if (directCoords) return;
          throw new Error(body?.error || 'Could not fetch details from this Google Maps link.');
        }
        setLinkCoords({
          latitude: body.latitude,
          longitude: body.longitude,
          googleMapLink: body.googleMapLink || raw,
          rating: typeof body.rating === 'number' ? body.rating : null,
          totalReviews: typeof body.totalReviews === 'number' ? body.totalReviews : null,
        });
        setCoordError('');
      } catch (fetchError) {
        if (controller.signal.aborted || directCoords) return;
        setLinkCoords(null);
        setCoordError(fetchError.message || 'Could not fetch coordinates from this Google Maps link.');
      } finally {
        if (!controller.signal.aborted) setFetchingCoords(false);
      }
    }, 250);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving || fetchingCoords) return;

    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = fields.get('name').trim();
    const address = fields.get('address')?.trim() || '';

    if (!name || !address) {
      setError('Enter the restaurant name and address.');
      return;
    }
    if (!effectiveLocation || !isValidCoordinates(effectiveLocation.latitude, effectiveLocation.longitude)) {
      setError('Wait until valid coordinates are fetched from the Google Maps link.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) throw new Error('Your admin session has expired.');

      const file = form.elements.logo.files[0];
      let logoUrl = '';
      if (file) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
          throw new Error('Choose a JPG, PNG or WebP image up to 5 MB.');
        }
        if (uploadedLogo?.file === file) {
          logoUrl = uploadedLogo.url;
        } else {
          logoUrl = await uploadToCloudinary(file, 'image');
          setUploadedLogo({ file, url: logoUrl });
        }
      }

      const response = await fetch('/api/admin-add-restaurant', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name,
          address,
          latitude: effectiveLocation.latitude,
          longitude: effectiveLocation.longitude,
          googleMapLink: effectiveLocation.googleMapLink,
          avgRating: effectiveLocation.rating ?? 0,
          totalReviews: effectiveLocation.totalReviews ?? 0,
          zomatoUrl: fields.get('zomatoUrl')?.trim() || '',
          swiggyUrl: fields.get('swiggyUrl')?.trim() || '',
          mobile: fields.get('mobile')?.trim() || '',
          type: fields.get('type'),
          logoUrl,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || 'Unable to add the restaurant.');
      }

      dialogRef.current.close();
      onAdded();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="add-restaurant-title"
      onCancel={event => {
        if (saving) event.preventDefault();
      }}
      onClose={event => {
        clearTimeout(resolveTimerRef.current);
        resolveAbortRef.current?.abort();
        event.currentTarget.querySelector('form').reset();
        setError('');
        setUploadedLogo(null);
        setMapsLink('');
        setLinkCoords(null);
        setFetchingCoords(false);
        setCoordError('');
      }}
      className="fixed inset-0 m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl backdrop:bg-slate-950/50 sm:p-6"
    >
      <header className="flex items-center gap-3 border-b border-slate-100 pb-4">
        <div className="rounded-xl bg-orange-50 p-2.5 text-orange-600">
          <Store size={20} aria-hidden="true" />
        </div>
        <h2 id="add-restaurant-title" className="flex-1 text-xl font-black text-slate-900">
          Add Restaurant
        </h2>
        <button
          type="button"
          aria-label="Close"
          disabled={saving}
          onClick={() => dialogRef.current.close()}
          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <form onSubmit={handleSubmit} className="mt-4">
        <fieldset disabled={saving} className="space-y-3 text-sm font-semibold text-slate-700">
          <label className="block">
            Restaurant name
            <input ref={nameInputRef} name="name" required maxLength={120} className={fieldClass} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              Mobile number <span className="font-normal text-slate-500">(optional)</span>
              <input
                name="mobile"
                type="tel"
                pattern="(?:\+91)?[0-9]{10}"
                placeholder="10-digit mobile number"
                className={fieldClass}
              />
            </label>
            <label className="block">
              Restaurant type
              <span className="relative mt-1 block">
                <select name="type" className={`${fieldClass} !mt-0 !appearance-none !pr-10`}>
                  {restaurantTypes.map(type => (
                    <option key={type.value} value={type.value}>
                      {type.label}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={16}
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500"
                />
              </span>
            </label>
          </div>
          <label htmlFor="add-restaurant-address" className="block">
            Restaurant address
            <input
              id="add-restaurant-address"
              name="address"
              type="text"
              required
              maxLength={500}
              placeholder="Enter restaurant address"
              className={fieldClass}
            />
          </label>

          {/* Google Maps Link (real-time coordinate resolver) */}
          <div>
            <label htmlFor="add-restaurant-maps-link" className="block">
              Google Maps link <span className="font-normal text-slate-500">(fetches coordinates live)</span>
            </label>
            <div className="relative mt-1">
              <MapPin
                size={15}
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                id="add-restaurant-maps-link"
                name="googleMapLink"
                type="text"
                value={mapsLink}
                onChange={handleMapsLinkChange}
                placeholder="Paste maps.app.goo.gl / google.com/maps link or lat, lng"
                className={`${fieldClass} !mt-0 pl-9 pr-9`}
              />
              {fetchingCoords && (
                <Loader2
                  size={15}
                  aria-hidden="true"
                  className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-orange-500"
                />
              )}
              {!fetchingCoords && hasLinkInput && linkCoords && (
                <CheckCircle2
                  size={15}
                  aria-hidden="true"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-600"
                />
              )}
            </div>

            {/* Live Coordinate Status */}
            <div className="mt-1.5 text-xs font-medium">
              {fetchingCoords && (
                <p role="status" className="flex items-center gap-1.5 text-orange-600">
                  <Loader2 size={12} className="animate-spin" />
                  Fetching coordinates, rating & reviews from Google Maps…
                </p>
              )}
              {!fetchingCoords && coordError && (
                <p role="alert" className="text-rose-600">
                  {coordError}
                </p>
              )}
              {!fetchingCoords && !coordError && hasValidCoords && (
                <div className="space-y-1.5 rounded-[8px] border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-emerald-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 size={13} className="shrink-0 text-emerald-600" />
                      Coordinates fetched:{' '}
                      <span className="font-mono font-bold">
                        {effectiveLocation.latitude.toFixed(6)}, {effectiveLocation.longitude.toFixed(6)}
                      </span>
                    </span>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${effectiveLocation.latitude},${effectiveLocation.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold underline hover:text-emerald-950"
                    >
                      Verify pin
                      <ExternalLink size={11} />
                    </a>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs">
                    {effectiveLocation.rating != null ? (
                      <>
                        <Star size={12} className="shrink-0 fill-amber-400 text-amber-500" />
                        <span className="font-bold text-slate-900">{effectiveLocation.rating.toFixed(1)}</span>
                        <span className="text-emerald-700">
                          ({(effectiveLocation.totalReviews ?? 0).toLocaleString()} reviews)
                        </span>
                      </>
                    ) : (
                      <span className="text-emerald-700/80">Rating & review count unavailable from this link.</span>
                    )}
                  </div>
                </div>
              )}
              {!fetchingCoords && !coordError && !hasValidCoords && (
                <p className="text-slate-500">
                  Paste a Google Maps link to fetch coordinates before adding.
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              Zomato restaurant link <span className="font-normal text-slate-500">(optional)</span>
              <input
                name="zomatoUrl"
                type="url"
                placeholder="https://www.zomato.com/..."
                className={fieldClass}
              />
            </label>
            <label className="block">
              Swiggy restaurant link <span className="font-normal text-slate-500">(optional)</span>
              <input
                name="swiggyUrl"
                type="url"
                placeholder="https://www.swiggy.com/..."
                className={fieldClass}
              />
            </label>
          </div>

          <label className="block">
            Logo <span className="font-normal text-slate-500">(optional)</span>
            <input
              name="logo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className={`${fieldClass} file:mr-3 file:rounded-md file:border-0 file:bg-orange-50 file:px-2.5 file:py-1 file:font-semibold file:text-orange-700`}
            />
          </label>
          {error && (
            <p role="alert" className="text-rose-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => dialogRef.current.close()}
              className="rounded-lg border border-slate-200 px-4 py-2"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitDisabled}
              className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 font-bold text-white transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {(saving || fetchingCoords) && <Loader2 size={14} className="animate-spin" />}
              {saving ? 'Adding…' : fetchingCoords ? 'Fetching details…' : 'Add Restaurant'}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
