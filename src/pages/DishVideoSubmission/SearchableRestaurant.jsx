import { useEffect, useRef, useState } from 'react';

const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
const SEARCH_COOLDOWN_MS = 60_000;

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
  if (!response.ok) {
    throw new Error('Google Maps search failed', { cause: response.status });
  }
  return response.json();
}

export default function SearchableRestaurant({ value, onChange }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [location, setLocation] = useState(null);
  const [locationStatus, setLocationStatus] = useState('');
  const [results, setResults] = useState(null);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const autocompleteRetryAt = useRef(0);
  const textSearchRetryAt = useRef(0);
  const input = query.trim();

  useEffect(() => {
    if (!open || input.length < 2 || !apiKey) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      const options = { regionCode: 'IN' };
      if (location) options.locationBias = { circle: { center: location, radius: 10000 } };

      try {
        let suggestions = [];
        if (Date.now() >= autocompleteRetryAt.current) {
          const data = await searchPlaces('autocomplete', {
            ...options,
            input,
            includedRegionCodes: ['in'],
            includedPrimaryTypes: ['establishment'],
          }, [
            'suggestions.placePrediction.placeId',
            'suggestions.placePrediction.text.text',
            'suggestions.placePrediction.structuredFormat.mainText.text',
            'suggestions.placePrediction.structuredFormat.secondaryText.text',
          ].join(','), signal).catch(error => {
            if (error.cause !== 429) throw error;
            autocompleteRetryAt.current = Date.now() + SEARCH_COOLDOWN_MS;
            return {};
          });
          suggestions = data.suggestions || [];
        }
        if (signal.aborted) return;
        let places = suggestions.map(({ placePrediction }) => ({
          id: placePrediction.placeId,
          label: placePrediction.text.text,
          name: placePrediction.structuredFormat?.mainText?.text,
          address: placePrediction.structuredFormat?.secondaryText?.text,
        }));
        if (!places.length) {
          if (Date.now() < textSearchRetryAt.current) {
            setResults({ input, location, rateLimited: true });
            return;
          }
          const data = await searchPlaces('searchText', {
            ...options, textQuery: input, pageSize: 5,
          }, 'places.id,places.displayName,places.formattedAddress,places.addressComponents', signal);
          const localPlaces = (data.places || []).filter(place =>
            place.addressComponents?.some(component =>
              component.types?.includes('country') && component.shortText === 'IN',
            ),
          );
          places = localPlaces.map(place => ({
            id: place.id,
            name: place.displayName?.text,
            address: place.formattedAddress,
            label: [place.displayName?.text, place.formattedAddress].filter(Boolean).join(', '),
          }));
        }
        if (!signal.aborted) setResults({ input, location, places });
      } catch (error) {
        if (error.cause === 429) textSearchRetryAt.current = Date.now() + SEARCH_COOLDOWN_MS;
        if (!signal.aborted) {
          setResults({ input, location, error: true, rateLimited: error.cause === 429 });
        }
      }
    }, 500);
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
  const showResults = !value && open && input.length >= 2;
  const mapsUrl = value && 'https://www.google.com/maps/search/?' + new URLSearchParams({
    api: '1', query: value.label, query_place_id: value.id,
  });

  return <div
    className="dish-field"
    ref={rootRef}
    onBlur={event => { if (!rootRef.current?.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || !showResults) return;
      event.preventDefault();
      inputRef.current?.focus();
      setOpen(false);
    }}
  >
    <label htmlFor="restaurant-search">Restaurant</label>
    <div className="dish-restaurant-picker">
      <input
        ref={inputRef}
        id="restaurant-search"
        aria-controls={showResults ? 'dish-restaurant-results' : undefined}
        type="search"
        autoComplete="off"
        value={query}
        maxLength={240}
        placeholder="Search restaurant name or area"
        onClick={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onChange={event => {
          setQuery(event.target.value);
          onChange(null);
          setOpen(true);
        }}
      />
      {showResults && <div id="dish-restaurant-results" className="dish-dropdown">
        <div className="dish-dropdown-list" role="group" aria-label="Restaurant results">
          {matches?.places?.length ? matches.places.map(place => <button
            type="button"
            key={place.id}
            onPointerDown={event => event.preventDefault()}
            onClick={() => {
              setQuery(place.label);
              onChange(place);
              inputRef.current?.focus();
              setOpen(false);
            }}
          >
            <strong className="dish-place-name">{place.name || place.label}</strong>
            {place.name && place.address && <span className="dish-place-address">{place.address}</span>}
          </button>) : <p role="status">
            {matches?.rateLimited
              ? 'Google Maps search is busy. Try again in a minute.'
              : !apiKey || matches?.error
                ? 'Google Maps search is unavailable. Please try again later.'
                : matches ? 'No restaurants found. Try adding the area or city.' : 'Searching restaurants…'}
          </p>}
        </div>
        {matches?.places?.length > 0 && <p className="dish-maps-attribution" translate="no">Google Maps</p>}
      </div>}
    </div>
    {value
      ? <a className="dish-restaurant-action" href={mapsUrl} target="_blank" rel="noopener noreferrer">View restaurant on Google Maps</a>
      : <button type="button" className="dish-restaurant-action" onClick={useLocation}>Use my location</button>}
    {!value && locationStatus && <p className="dish-restaurant-status" role="status">{locationStatus}</p>}
  </div>;
}
