import { useState } from 'react';
import { ChevronDown, Store, X } from 'lucide-react';
import AddressAutocomplete from '../../components/Partner/AddressAutocomplete';
import { supabase } from '../../supabaseClient';
import { uploadToCloudinary } from '../../utils/cloudinary';
import { restaurantTypes } from '../../../shared/restaurantTypes';

const fieldClass = 'mt-1 block w-full min-h-10 !rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20';

export default function AddRestaurantDialog({ dialogRef, onAdded }) {
  const [place, setPlace] = useState(null);
  const [addressReset, setAddressReset] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [uploadedLogo, setUploadedLogo] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;

    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = fields.get('name').trim();
    if (!name || !place?.address) {
      setError('Enter the restaurant name and select an address from Google Maps.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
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
        body: JSON.stringify({ name, address: place.address, latitude: place.latitude, longitude: place.longitude, googleMapLink: place.googleMapLink, mobile: fields.get('mobile'), type: fields.get('type'), logoUrl }),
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
      onCancel={event => { if (saving) event.preventDefault(); }}
      onClose={event => {
        event.currentTarget.querySelector('form').reset();
        setError('');
        setUploadedLogo(null);
        setPlace(null);
        setAddressReset(current => current + 1);
      }}
      className="fixed inset-0 m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl backdrop:bg-slate-950/50 sm:p-6"
    >
      <header className="flex items-center gap-3 border-b border-slate-100 pb-4">
        <div className="rounded-xl bg-orange-50 p-2.5 text-orange-600"><Store size={20} aria-hidden="true" /></div>
        <h2 id="add-restaurant-title" className="flex-1 text-xl font-black text-slate-900">Add Restaurant</h2>
        <button type="button" aria-label="Close" disabled={saving} onClick={() => dialogRef.current.close()}
          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <form onSubmit={handleSubmit} className="mt-4">
        <fieldset disabled={saving} className="space-y-3 text-sm font-semibold text-slate-700">
          <label className="block">Restaurant name
            <input name="name" required maxLength={120} className={fieldClass} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">Mobile number
              <input name="mobile" type="tel" required pattern="(?:\+91)?[0-9]{10}" placeholder="10-digit mobile number" className={fieldClass} />
            </label>
            <label className="block">Restaurant type
              <span className="relative mt-1 block">
                <select name="type" className={`${fieldClass} !mt-0 !appearance-none !pr-10`}>
                  {restaurantTypes.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
                </select>
                <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
              </span>
            </label>
          </div>
          <div>
            <label htmlFor="add-restaurant-address" className="mb-1 block">Restaurant address</label>
            <AddressAutocomplete
              key={addressReset}
              id="add-restaurant-address"
              placeholder="Search by restaurant name or address"
              onSelect={selection => {
                setPlace(selection.address ? selection : null);
                setError('');
              }}
              required
            />
          </div>
          <label className="block">Logo <span className="font-normal text-slate-500">(optional)</span>
            <input name="logo" type="file" accept="image/jpeg,image/png,image/webp" className={`${fieldClass} file:mr-3 file:rounded-md file:border-0 file:bg-orange-50 file:px-2.5 file:py-1 file:font-semibold file:text-orange-700`} />
          </label>
          {error && <p role="alert" className="text-rose-700">{error}</p>}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button type="button" onClick={() => dialogRef.current.close()} className="rounded-lg border border-slate-200 px-4 py-2">
              Cancel
            </button>
            <button type="submit" className="rounded-lg bg-orange-600 px-4 py-2 font-bold text-white hover:bg-orange-700">
              {saving ? 'Adding…' : 'Add Restaurant'}
            </button>
          </div>
        </fieldset>
      </form>
    </dialog>
  );
}
