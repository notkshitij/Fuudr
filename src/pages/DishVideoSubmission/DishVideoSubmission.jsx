import { prepareClip, transferClip } from './clipUpload';
import { useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { ArrowDown, ArrowUpRight, Check, ChevronDown, Clock3, Sparkles, Upload, Wallet, X } from 'lucide-react';
import { MAX_DISH_VIDEO_BYTES } from '../../../shared/dishVideoLimits';
import SearchableRestaurant from './SearchableRestaurant';
import './DishVideoSubmission.css';

const sampleVideos = [
  { title: 'Dosa', src: '/images/dosa.mp4', poster: '/images/dosa-poster.jpg' },
  { title: 'Cheese Burst Pizza', src: '/images/cheezeburstpizza.mp4', poster: '/images/cheezeburstpizza-poster.jpg' },
  { title: 'Fries', src: '/images/friess.mp4', poster: '/images/friess-poster.jpg' },
];
const faqs = [
  ['Do I need to edit my video?', 'No. A great clip straight from your camera is enough. Edited videos are welcome too—just keep the dish as the main focus.'],
  ['What should my video look like?', 'Show one dish per submission. You can upload multiple clips of that dish. Aim for 15–30 seconds. Shoot close, use good light, and show the food in motion: sizzling, pouring, breaking or stretching. Portrait is great for a phone screen, but landscape is welcome too.'],
  ['How much will I earn?', 'If we approve your video, you’ll receive ₹30 via UPI within 24 hours of submitting it.'],
  ['Which restaurant can I film at?', 'Search Google Maps for the restaurant when adding your dish details. You can film a dine-in, takeaway or delivery order from that restaurant.'],
];

function SampleVideo({ sample }) {
  const videoRef = useRef(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    const visibleThreshold = 0.25;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || entry.intersectionRatio < visibleThreshold) {
        video.pause();
        return;
      }
      video.play().catch(error => {
        if (error.name !== 'AbortError') setError(true);
      });
    }, { threshold: visibleThreshold });

    observer.observe(video);
    return () => {
      observer.disconnect();
      video.pause();
    };
  }, []);

  return (
    <article>
      <video
        ref={videoRef}
        src={sample.src}
        poster={sample.poster}
        muted
        loop
        playsInline
        preload="none"
        onPlaying={() => setError(false)}
        onError={() => setError(true)}
      />
      <h3>{sample.title}</h3>
      {error && <p role="status">This sample couldn’t play.</p>}
    </article>
  );
}

function scrollToSection(id) {
  const section = document.getElementById(id);
  if (!section) return;

  section.focus({ preventScroll: true });
  section.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    block: 'start',
  });
}

export default function DishVideoSubmission() {
  const [restaurant, setRestaurant] = useState(null);
  const [videos, setVideos] = useState([]);
  const [form, setForm] = useState({ dish: '', mobile: '', upi: '' });
  const [notice, setNotice] = useState(null);
  const showNotice = (message, type = 'error') => setNotice(message ? { message, type } : null);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState({});
  const submittingRef = useRef(false);
  const fileRef = useRef(null);
  const successDialogRef = useRef(null);

  useEffect(() => {
    const { hash, pathname, search } = window.location;
    if (hash !== '#submit' && hash !== '#guidelines') return;

    window.history.replaceState(window.history.state, '', pathname + search);
    scrollToSection(hash.slice(1));
  }, []);
  const addVideos = files => {
    setProgress({});
    const all = Array.from(files || []);
    const videoFiles = all.filter(file => file.type.startsWith('video/'));
    const selected = videoFiles.filter(file => file.size > 0 && file.size <= MAX_DISH_VIDEO_BYTES);
    const clips = selected.map(file => ({
      file, id: crypto.randomUUID(),
    }));
    setVideos(current => [...current, ...clips]);
    if (selected.length < videoFiles.length) {
      showNotice('Empty clips and clips over 100 MB were skipped.');
    } else {
      showNotice(videoFiles.length < all.length ? 'Only video files can be added.' : '');
    }
  };
  const removeVideo = id => {
    if (!submittingRef.current) setProgress({});
    setVideos(current => current.filter(video => video.id !== id));
  };
  const update = event => setForm(current => ({ ...current, [event.target.name]: event.target.value }));
  const handleSubmit = async event => {
    event.preventDefault();
    if (submittingRef.current) return;
    if (!videos.length) { showNotice('Add at least one dish video first.'); return; }
    if (!restaurant) { showNotice('Choose the restaurant where you had the dish.'); return; }
    if (!form.dish.trim()) { showNotice('Enter the dish name.'); return; }

    const consent = event.currentTarget.elements.confirmOriginal.checked;
    submittingRef.current = true;
    setUploading(true);
    setProgress({});
    showNotice('');
    let next = 0;
    let failures = 0;
    let preparation = Promise.resolve();
    const processClips = async () => {
      while (next < videos.length && !failures) {
        const index = next++;
        const item = videos[index];
        const report = (message, percent) => {
          setProgress(current => ({ ...current, [index]: { message, percent } }));
        };
        report('Uploading…', null);
        let stage = 'Upload';
        try {
          // Limit encoder memory while the previous clip is in flight.
          const pending = preparation.then(() => prepareClip(item.file));
          preparation = pending.then(() => {}, () => {});
          const file = await pending;
          stage = 'Upload setup';
          const response = await fetch('/api/dish-video', {
            method: 'POST',
            signal: AbortSignal.timeout(30000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              googlePlaceId: restaurant.id,
              dish: form.dish.trim(),
              mobile: form.mobile,
              upi: form.upi,
              size: file.size,
              consent,
            }),
          });
          const result = await response.json().catch(() => null);
          if (!response.ok || !result?.uploadUrl) {
            throw new Error(result?.error || 'Could not start the upload.');
          }
          stage = 'Transfer';
          await transferClip(file, result.uploadUrl, report);
          report('Uploaded', 100);
          removeVideo(item.id);
        } catch (error) {
          failures++;
          const reason = error.name === 'TimeoutError' ? 'Connection timed out.'
            : error instanceof TypeError ? 'Check your internet connection.' : error.message;
          report(stage + ' failed. ' + reason, null);
        }
      }
    };
    try {
      await Promise.all([processClips(), processClips()]);
      if (failures) {
        showNotice('Submit again to retry. Only pending clips will be sent.');
      } else {
        setProgress({});
        successDialogRef.current?.showModal();
      }
    } finally {
      submittingRef.current = false;
      setUploading(false);
    }
  };

  return <>
    <Helmet><title>Upload your dish video | Fuudr</title><meta name="description" content="Film what you ordered and share it with Fuudr. Get ₹30 via UPI within 24 hours of submitting an approved video." /><meta name="robots" content="noindex, follow" /></Helmet>
    <main className="dish-page">
      <header className="dish-topbar"><a href="/" className="dish-brand" aria-label="Fuudr home"><img src="/favicon.png" alt="" />fuudr<span>.</span></a><span className="dish-topbar-label">FOR THE LOVE OF FOOD</span><button type="button" className="dish-topbar-link" onClick={() => scrollToSection('submit')}>Start creating <ArrowUpRight size={16} /></button></header>
      <section className="dish-hero dish-container">
        <div className="dish-hero-copy">
          <span className="dish-eyebrow"><span /> CREATE • UPLOAD • EARN</span>
          <h1>Film what you ordered.<br /><em>Earn ₹30.</em></h1>
          <p>Film one dish per submission. Show the sizzle, cheese pull, steam or crunch. Upload it raw or edited.</p>
          <div className="dish-hero-actions"><button type="button" className="dish-primary" onClick={() => scrollToSection('submit')}>Upload your video <ArrowUpRight size={20} /></button><button type="button" className="dish-text-link" onClick={() => scrollToSection('guidelines')}>See sample videos <ArrowDown size={16} /></button></div>
          <div className="dish-hero-note"><Check size={16} /> If approved, get ₹30 via UPI within 24 hours of submitting.</div>
        </div>
        <div className="dish-hero-visual">
          <div className="dish-food-frame"><img src="/images/fuudr-discovery-creamy-pasta-reel.webp" alt="A freshly baked pizza with melted cheese and herbs, a close-up shot idea for your dish video" fetchPriority="high" /><div className="dish-frame-top"><span><span /> SHOT INSPIRATION</span><Sparkles size={20} /></div><div className="dish-frame-caption"><span>SHOW THE DISH UP CLOSE</span><p>Show what makes<br />it delicious.</p><div><Clock3 size={15} /> Aim for 15–30 seconds</div></div></div>
          <div className="dish-reward-sticker"><Wallet size={22} /><div><strong>₹30<span> / approved video</span></strong><small>Paid via UPI</small></div></div>

        </div>
      </section>
      <div className="dish-process dish-container"><div><span>01</span><p><strong>Film one dish</strong><small>Multiple clips of the same dish are welcome.</small></p></div><div><span>02</span><p><strong>Upload your reel or video</strong><small>Raw and edited videos are welcome.</small></p></div><div><span>03</span><p><strong>Hear from Fuudr</strong><small>We’ll reach out after checking your video.</small></p></div></div>
      <section className="dish-inspiration dish-container" id="guidelines" tabIndex={-1}>
        <div className="dish-section-heading">
          <h2>Sample videos</h2>
          <p>See how to film your dish up close.</p>
        </div>
        <div className="dish-sample-videos">
          {sampleVideos.map(sample => <SampleVideo key={sample.src} sample={sample} />)}
        </div>
      </section>
      <section className="dish-submit-section" id="submit" tabIndex={-1}>
        <div className="dish-submit-collage" aria-hidden="true">
          <img src="/images/fuudr-brand-pizza-base-collage.webp" alt="" loading="lazy" decoding="async" />
          <img src="/images/fuudr-restaurant-kitchen-chef-counter.webp" alt="" loading="lazy" decoding="async" />
          <img src="/images/fuudr-italian-spaghetti-cooking-collage.webp" alt="" loading="lazy" decoding="async" />
          <img src="/images/fuudr-healthy-food-spread-collage.webp" alt="" loading="lazy" decoding="async" />
        </div>
        <div className="dish-submit-layout dish-container">
          <form className="dish-form" onSubmit={handleSubmit}>
            <fieldset className="dish-form-fields" disabled={uploading}>
            <div className="dish-form-section"><div className="dish-step-heading"><h3>Add your videos</h3></div>
              <input ref={fileRef} type="file" accept="video/*" multiple onChange={event => { addVideos(event.target.files); event.target.value = ''; }} hidden />
              <div className="dish-upload-zone">
                <div className="dish-clip-slot">
                  <p hidden={videos.length > 0}><strong>One dish per submission.</strong> Add one or more clips of the same dish. Max 100 MB per clip.</p>
                  {videos.length > 0 && (
                    <ul className="dish-video-list" aria-label="Selected videos">
                      {videos.map(item => (
                        <li className="dish-video-chip" key={item.id}>
                          <span title={item.file.name}>{item.file.name}</span>
                          <button type="button" aria-label={`Remove ${item.file.name}`} onClick={() => removeVideo(item.id)}>
                            <X size={14} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <button className="dish-primary" type="button" onClick={() => fileRef.current?.click()}>
                  <Upload size={18} />{videos.length ? `Add more videos (${videos.length})` : 'Upload videos'}
                </button>
              </div>
            </div>
            <div className="dish-form-section">
              <div className="dish-field">
                <label htmlFor="dish-name">Dish name</label>
                <input id="dish-name" name="dish" value={form.dish} onChange={update} placeholder="e.g. Masala dosa" maxLength={120} required />
              </div>
            </div>
            <div className="dish-form-section"><SearchableRestaurant value={restaurant} onChange={setRestaurant} /></div>
            <div className="dish-form-section"><div className="dish-field"><label htmlFor="mobile-number">Mobile number</label><div className="dish-input-prefix"><span>+91</span><input id="mobile-number" name="mobile" type="tel" autoComplete="tel-national" inputMode="numeric" maxLength={10} pattern="[0-9]{10}" value={form.mobile} onChange={update} placeholder="10-digit mobile number" required /></div></div><div className="dish-field"><label htmlFor="upi-id">UPI ID</label><input id="upi-id" name="upi" autoCapitalize="none" spellCheck={false} value={form.upi} onChange={update} placeholder="yourname@bank" maxLength={120} pattern="[^\s@]+@[^\s@]+" required /></div></div>
            <label className="dish-consent"><input type="checkbox" name="confirmOriginal" required /><span>I confirm that I created these videos.</span></label>
            <button className="dish-primary dish-submit-button" type="submit" aria-busy={uploading}>
              {uploading ? <><span className="dish-upload-spinner" aria-hidden="true" /> Uploading videos…</> : <>Submit <ArrowUpRight size={19} aria-hidden="true" /></>}
            </button>
            </fieldset>
            <div role="status" aria-atomic="true">
              {Object.entries(progress).map(([index, { message, percent }]) => (
                <div key={index} className="dish-upload-progress">
                  <strong>Clip {Number(index) + 1} · {message} {percent != null && percent + '%'}</strong>
                  {percent != null && <div className="dish-upload-track" aria-hidden="true">
                    <span style={{ width: percent + '%' }} />
                  </div>}
                </div>
              ))}
              {uploading && <p>Keep this page open until you see the confirmation.</p>}
              {notice?.type === 'error' && <p className="dish-notice dish-notice-error">{notice.message}</p>}
            </div>
          </form>
        </div>
      </section>
      <section className="dish-faq-section dish-container"><div><span className="dish-eyebrow">NEED HELP?</span><h2>Common questions</h2></div><div className="dish-faq-list">{faqs.map(([question, answer]) => <details key={question}><summary>{question}<ChevronDown size={18} /></summary><p>{answer}</p></details>)}</div></section>
      <footer className="dish-footer dish-container"><a href="/" className="dish-brand">fuudr<span>.</span></a><p>Made for food worth sharing.</p><div><a href="/terms">Terms</a><a href="/privacy">Privacy</a></div></footer>
      <dialog
        ref={successDialogRef}
        className="dish-success-dialog"
        aria-labelledby="dish-success-title"
        aria-describedby="dish-success-message"
      >
        <button
          type="button"
          className="dish-success-close"
          aria-label="Close confirmation"
          onClick={() => successDialogRef.current.close()}
        >
          <X size={20} aria-hidden="true" />
        </button>
        <span className="dish-success-icon"><Check size={24} aria-hidden="true" /></span>
        <h2 id="dish-success-title">Thanks for submitting!</h2>
        <p id="dish-success-message">We’ll reach out at the mobile number you provided once we’ve checked your submission.</p>
        <button
          className="dish-primary dish-success-upload"
          type="button"
          onClick={() => {
            successDialogRef.current.close();
            fileRef.current?.click();
          }}
        >
          <Upload size={18} aria-hidden="true" /> Upload more
        </button>
      </dialog>
    </main>
  </>;
}
