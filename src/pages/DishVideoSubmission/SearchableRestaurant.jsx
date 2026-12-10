import { useEffect, useRef, useState } from 'react';

const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;

async function searchPlaces(endpoint, body, fieldMask, signal) {
  const response = await fetch('https://places.googleapis.com/v1/places:' + endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': fieldMask,
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw new Error('Google Maps search failed');
  return response.json();
}

export default function SearchableRestaurant({ value, onChange }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [location, setLocation] = useState(null);
  const [locationStatus, setLocationStatus] = useState('');
  const [results, setResults] = useState(null);
  const rootRef = useRef(null);
  const input = query.trim();

  useEffect(() => {
    if (!open || input.length < 2 || !apiKey) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      const options = { regionCode: 'IN' };
      if (location) options.locationBias = { circle: { center: location, radius: 10000 } };

      try {
        const { suggestions = [] } = await searchPlaces('autocomplete', {
          ...options,
          input,
          includedPrimaryTypes: ['restaurant', 'cafe', 'fast_food_restaurant', 'bar', 'bakery'],
        }, 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text', signal);
        let places = suggestions.map(({ placePrediction }) => ({
          id: placePrediction.placeId, label: placePrediction.text.text,
        }));
        if (!places.length) {
          const data = await searchPlaces('searchText', {
            ...options, textQuery: input, includedType: 'restaurant', strictTypeFiltering: true, pageSize: 5,
          }, 'places.id,places.displayName,places.formattedAddress', signal);
          places = (data.places || []).map(place => ({
            id: place.id,
            label: [place.displayName?.text, place.formattedAddress].filter(Boolean).join(', '),
          }));
        }
        if (!signal.aborted) setResults({ input, location, places });
      } catch {
        if (!signal.aborted) setResults({ input, location, error: true });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [input, location, open]);

  function useLocation() {
    if (!navigator.geolocation) {
      setLocationStatus('Location is unavailable. Add your area to the search.');
      return;
    }
    setLocationStatus('Finding your location…');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setLocation({ latitude: coords.latitude, longitude: coords.longitude });
      setLocationStatus('Nearby results prioritized.');
    }, () => {
      setLocationStatus('Location is unavailable. Add your area to the search.');
    }, { timeout: 8000, maximumAge: 300000 });
  }

  const matches = results?.input === input && results.location === location ? results : null;
  const mapsUrl = value && 'https://www.google.com/maps/search/?' + new URLSearchParams({
    api: '1', query: value.label, query_place_id: value.id,
  });

  return <div
    className="dish-field"
    ref={rootRef}
    onBlur={event => { if (!rootRef.current?.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}
  >
    <label htmlFor="restaurant-search">Restaurant</label>
    <input
      id="restaurant-search"
      type="search"
      autoComplete="off"
      value={query}
      maxLength={240}
      placeholder="Search restaurant name or area"
      onFocus={() => setOpen(true)}
      onChange={event => {
        setQuery(event.target.value);
        onChange(null);
        setOpen(true);
      }}
    />
    {value
      ? <a className="dish-restaurant-action" href={mapsUrl} target="_blank" rel="noopener noreferrer">View restaurant on Google Maps</a>
      : <button type="button" className="dish-restaurant-action" onClick={useLocation}>Use my location</button>}
    {!value && locationStatus && <p className="dish-restaurant-status" role="status">{locationStatus}</p>}
    {!value && open && input.length >= 2 && <div className="dish-dropdown">
      <div className="dish-dropdown-list" aria-label="Restaurant results">
        {matches?.places?.length ? matches.places.map(place => <button
          type="button"
          key={place.id}
          onPointerDown={event => event.preventDefault()}
          onClick={() => {
            setQuery(place.label);
            onChange(place);
            setOpen(false);
          }}
        >{place.label}</button>) : <p role="status">
          {!apiKey || matches?.error
            ? 'Google Maps search is unavailable. Please try again later.'
            : matches ? 'No restaurants found. Try adding the area or city.' : 'Searching restaurants…'}
        </p>}
      </div>
      {matches?.places?.length > 0 && <p className="dish-maps-attribution" translate="no">Google Maps</p>}
    </div>}
  </div>;
}
