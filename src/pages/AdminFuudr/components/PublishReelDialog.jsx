import { useRef, useState } from 'react';
import { ChevronDown, Film, Upload, X } from 'lucide-react';
import { supabase } from '../../../supabaseClient';
import { uploadVideoToMux } from '../../../utils/muxVideo';
import { fetchAllPartners } from '../utils/fetchAllPartners';
// Keep this limit aligned with the Fuudr mobile dish-video uploader.
const MAX_FEED_VIDEO_BYTES = 25 * 1024 * 1024;

function ReelSelect({ children, ...props }) {
  return (
    <span className="relative mt-1.5 block">
      <select {...props} className="block min-h-11 w-full !appearance-none !rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 !pr-10 text-sm font-medium text-slate-900 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20 disabled:bg-slate-100 disabled:text-slate-500">
        {children}
      </select>
      <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
    </span>
  );
}

async function publishRequest({ method = 'GET', restaurantId, body } = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Please sign in again.');
  const query = restaurantId ? '?' + new URLSearchParams({ restaurantId }) : '';
  const response = await fetch('/api/admin-publish-reel' + query, {
    method,
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || 'Could not complete the video request.');
  return result;
}

export function PublishReelDialog({ onPublished }) {
  const dialogRef = useRef(null);
  const dishRequest = useRef(0);
  const [authors, setAuthors] = useState([]);
  const [restaurants, setRestaurants] = useState([]);
  const [dishes, setDishes] = useState([]);
  const [restaurantId, setRestaurantId] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingDishes, setLoadingDishes] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [uploaded, setUploaded] = useState(null);
  const [fileName, setFileName] = useState('');

  async function open() {
    dialogRef.current.showModal();
    setError('');
    setLoading(true);
    try {
      const [profiles, partners] = await Promise.all([
        publishRequest(),
        fetchAllPartners(() => supabase.rpc('admin_list_partners')
          .select('id, restaurant_name')
          .order('restaurant_name')),
      ]);
      setAuthors(profiles);
      setRestaurants(partners);
    } catch (error) {
      setError(error.message);
    } finally {
      setLoading(false);
    }
  }

  async function selectRestaurant(id) {
    const requestId = ++dishRequest.current;
    setRestaurantId(id);
    setDishes([]);
    setError('');
    setLoadingDishes(Boolean(id));
    if (!id) return;
    try {
      const options = await publishRequest({ restaurantId: id });
      if (requestId === dishRequest.current) setDishes(options);
    } catch (error) {
      if (requestId === dishRequest.current) setError(error.message);
    } finally {
      if (requestId === dishRequest.current) setLoadingDishes(false);
    }
  }

  async function publish(event) {
    event.preventDefault();
    if (progress) return;

    const form = event.currentTarget;
    const fields = new FormData(form);
    const file = form.elements.video.files[0];
    if (!file?.type.startsWith('video/') || !file.size || file.size > MAX_FEED_VIDEO_BYTES) {
      setError('Choose a video up to 25 MB.');
      return;
    }

    setError('');
    setProgress('Starting upload…');
    try {
      let video = uploaded?.file === file && uploaded.restaurantId === restaurantId ? uploaded.video : null;
      if (!video) {
        video = await uploadVideoToMux(file, {
          restaurantId,
          feedUpload: true,
          onUploadProgress: percent => setProgress(`Uploading… ${percent}%`),
          onProcessingProgress: () => setProgress('Processing video…'),
        });
        setUploaded({ file, restaurantId, video });
      }

      setProgress('Publishing to feed…');
      await publishRequest({
        method: 'POST',
        body: { restaurantId, dishId: fields.get('dish'), authorId: fields.get('author'), uploadId: video.uploadId },
      });
      form.reset();
      setFileName('');
      setRestaurantId('');
      setDishes([]);
      setUploaded(null);
      dialogRef.current.close();
      onPublished();
    } catch (error) {
      setError(error.message.replace('Click Save again', 'Click Upload and publish again'));
    } finally {
      setProgress('');
    }
  }

  return <>
    <button type="button" onClick={open} className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-sm font-bold text-white hover:bg-orange-700">
      <Upload size={16} aria-hidden="true" /> Upload Video
    </button>
    <dialog ref={dialogRef} aria-labelledby="publish-reel-title" onCancel={event => { if (progress) event.preventDefault(); }}
      className="fixed inset-0 m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl backdrop:bg-slate-950/50 sm:p-6">
      <header className="flex items-start gap-3 border-b border-slate-100 pb-4">
        <span className="rounded-xl bg-orange-50 p-2.5 text-orange-700"><Film size={20} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h2 id="publish-reel-title" className="text-lg font-black text-slate-900 sm:text-xl">Upload to Fuudr feed</h2>
          <p className="mt-1 text-sm text-slate-600">Publishes automatically after processing.</p>
        </div>
        <button type="button" aria-label="Close upload form" disabled={Boolean(progress)}
          onClick={() => dialogRef.current.close()} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50">
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <form onSubmit={publish} className="mt-4">
        <fieldset disabled={loading || Boolean(progress)} className="grid min-w-0 gap-4 text-sm font-semibold text-slate-700">
          <label className="block">Author
            <ReelSelect name="author" required defaultValue="">
              <option value="">{loading ? 'Loading authors…' : 'Select an author'}</option>
              {authors.map(author => <option key={author.id} value={author.id}>{author.full_name?.trim() || author.username}</option>)}
            </ReelSelect>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block min-w-0">Restaurant
              <ReelSelect value={restaurantId} onChange={event => selectRestaurant(event.target.value)} required>
                <option value="">Select a restaurant</option>
                {restaurants.map(restaurant => <option key={restaurant.id} value={restaurant.id}>{restaurant.restaurant_name}</option>)}
              </ReelSelect>
            </label>
            <label className="block min-w-0">Dish
              <ReelSelect key={restaurantId} name="dish" required defaultValue="" disabled={!restaurantId || loadingDishes}>
                <option value="">{loadingDishes ? 'Loading dishes…' : !restaurantId ? 'Select restaurant first' : !dishes.length ? 'No dishes available' : 'Select a dish'}</option>
                {dishes.map(dish => <option key={dish.id} value={dish.id}>{dish.name}</option>)}
              </ReelSelect>
            </label>
          </div>
          <label className="block">
            <span>Video</span>
            <span className="relative mt-1.5 flex min-w-0 items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 focus-within:border-orange-500 focus-within:ring-2 focus-within:ring-orange-500/20 hover:border-orange-400">
              <Upload size={18} aria-hidden="true" className="shrink-0 text-orange-700" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-slate-900">{fileName || 'Choose a video'}</span>
                <span className="block text-xs font-normal text-slate-600">Up to 25 MB</span>
              </span>
              <input name="video" type="file" accept="video/*" required aria-label="Choose a video"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
                onChange={event => setFileName(event.target.files[0]?.name || '')} />
            </span>
          </label>
        </fieldset>
        {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
        {progress && <p role="status" className="mt-3 text-sm text-slate-600">{progress}</p>}
        <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" disabled={Boolean(progress)} onClick={() => dialogRef.current.close()}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold disabled:opacity-50">
            Cancel
          </button>
          <button type="submit" disabled={loading || loadingDishes || !dishes.length || Boolean(progress)}
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            Upload and publish
          </button>
        </div>
      </form>
    </dialog>
  </>;
}
