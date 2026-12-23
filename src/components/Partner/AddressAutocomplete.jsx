import { useState, useRef, useEffect, useCallback } from 'react';
import { MapPin, Loader2 } from 'lucide-react';

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

// Generates a session token so Google bills Autocomplete + Place Details
// together as ONE session instead of separate per-keystroke requests.
// (Cuts cost significantly — this matters once you're past free tier.)
function createSessionToken() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * AddressAutocomplete
 * Restaurant/place address search box backed by Google Places API (New).
 * Calls onSelect({ address, latitude, longitude, googleMapLink, rating, userRatingCount, placeId }) when the user
 * picks a suggestion. Does NOT allow free-typed address to be submitted —
 * forces a selection from Google so lat/lng is always captured.
 */
const AddressAutocomplete = ({
  id,
  value,
  onSelect,
  onError,
  placeholder = 'Search your restaurant address...',
  required = false,
}) => {
  const [inputValue, setInputValue] = useState(value || '');
  const [searchStatus, setSearchStatus] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(Boolean(value));
  const sessionTokenRef = useRef(createSessionToken());
  const debounceRef = useRef(null);
  const requestRef = useRef(null);
  const wrapperRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      clearTimeout(debounceRef.current);
      requestRef.current?.abort();
    };
  }, []);

  const fetchSuggestions = useCallback(async (query) => {
    if (!query || query.trim().length < 3) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    requestRef.current = controller;
    setLoading(true);
    try {
      const res = await fetch(
        `https://places.googleapis.com/v1/places:autocomplete`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
          },
          body: JSON.stringify({
            input: query,
            sessionToken: sessionTokenRef.current,
            // Bias results toward India since Fuudr operates locally
            regionCode: 'IN',
          }),
        }
      );
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok) throw new Error('Address suggestions are unavailable.');
      if (data.suggestions?.length) {
        setSuggestions(data.suggestions);
        setShowDropdown(true);
      } else {
        setSuggestions([]);
        setSearchStatus('No addresses found. Try adding the area or city.');
      }
    } catch {
      if (!controller.signal.aborted) {
        setSuggestions([]);
        setSearchStatus('Google Maps search is unavailable. Try again.');
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  const handleChange = (e) => {
    const val = e.target.value;
    requestRef.current?.abort();
    setLoading(false);
    setSuggestions([]);
    setShowDropdown(false);
    setSearchStatus('');
    setInputValue(val);
    setIsConfirmed(false);
    onSelect({ address: '', latitude: null, longitude: null, placeId: null });

    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchSuggestions(val), 300);
  };

  const handleSelectSuggestion = async (suggestion) => {
    const placeId = suggestion.placePrediction.placeId;
    const description = suggestion.placePrediction.text.text;

    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setInputValue(description);
    setShowDropdown(false);
    setSuggestions([]);
    setLoading(true);

    try {
      const res = await fetch(
        `https://places.googleapis.com/v1/places/${placeId}?sessionToken=${sessionTokenRef.current}`,
        {
          signal: controller.signal,
          headers: {
            'X-Goog-Api-Key': GOOGLE_MAPS_API_KEY,
            'X-Goog-FieldMask': 'location,formattedAddress,googleMapsUri,rating,userRatingCount',
          },
        }
      );
      const data = await res.json();

      if (controller.signal.aborted) return;
      if (!res.ok) {
        throw new Error(data?.error?.message || 'Google could not load this restaurant.');
      }

      if (data.location) {
        setInputValue(data.formattedAddress || description);
        setIsConfirmed(true);
        const lat = data.location.latitude;
        const lng = data.location.longitude;
        const fallbackLink = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}&query_place_id=${placeId}`;
        onSelect({
          address: data.formattedAddress || description,
          latitude: lat,
          longitude: lng,
          googleMapLink: data.googleMapsUri || fallbackLink,
          rating: Number(data.rating ?? 0),
          userRatingCount: Number(data.userRatingCount ?? 0),
          placeId,
        });
      } else {
        throw new Error('Google did not return location details for this selection.');
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setIsConfirmed(false);
      setSearchStatus('Could not load this address. Search again to retry.');
      onError?.(err.message || 'Failed to load restaurant details from Google.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
      // New session token for the next search (session ends after Place Details call)
      sessionTokenRef.current = createSessionToken();
    }
  };

  return (
    <div className="relative" ref={wrapperRef}>
      <div className="relative flex items-center">
        <MapPin className="absolute left-3 text-slate-400 pointer-events-none" size={17} />
        <input
          id={id}
          type="text"
          value={inputValue}
          onChange={handleChange}
          onFocus={() => suggestions.length > 0 && setShowDropdown(true)}
          required={required}
          autoComplete="off"
          className={`w-full py-2 sm:py-2.5 pl-9 pr-9 border rounded-lg bg-slate-50 text-slate-900 text-xs sm:text-sm transition duration-200 focus:outline-none focus:border-orange-500 focus:bg-white focus:ring-2 focus:ring-orange-500/10 ${
            isConfirmed ? 'border-green-300' : 'border-slate-200'
          }`}
          placeholder={placeholder}
        />
        {loading && (
          <Loader2 className="absolute right-3 text-slate-400 animate-spin" size={16} />
        )}
        {!loading && isConfirmed && (
          <span className="absolute right-3 text-green-500 text-xs font-semibold">✓</span>
        )}
      </div>

      {searchStatus && <p role="status" className="mt-1.5 text-xs text-amber-700">{searchStatus}</p>}
      {!searchStatus && !isConfirmed && inputValue.trim().length >= 3 && (
        <p className="mt-1.5 text-xs text-amber-600">
          Please select an address from the suggestions list below.
        </p>
      )}

      {showDropdown && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-slate-100 shadow-xl rounded-lg overflow-hidden z-30 max-h-72 overflow-y-auto">
          {suggestions.map((s) => (
            <button
              type="button"
              key={s.placePrediction.placeId}
              onClick={() => handleSelectSuggestion(s)}
              className="w-full text-left px-4 py-3 hover:bg-orange-50 transition-colors border-b border-slate-50 last:border-b-0 flex items-start gap-2"
            >
              <MapPin size={16} className="text-slate-400 mt-0.5 flex-shrink-0" />
              <span className="text-sm text-slate-700">
                {s.placePrediction.text.text}
              </span>
            </button>
          ))}
          <p className="px-4 py-2 text-right text-xs text-slate-600" translate="no">Google Maps</p>
        </div>
      )}
    </div>
  );
};

export default AddressAutocomplete;
