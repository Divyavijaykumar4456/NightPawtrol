import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import MapView from '../components/MapView';
import type { MapMarker } from '../components/MapView';
import GiftTip from '../components/GiftTip';
import WinterScene from '../components/WinterScene';
import type { PublicConfig } from '../types';
import { showColdNight } from '../winter';

const DEFAULT_CENTER = { lat: 12.9716, lon: 77.5946 };
const NOTE_LIMIT = 500;
const QUICK_NOTES = ['shivering', 'soaked', 'injured', 'newborn', 'alone'];

export default function ReportPage() {
  const navigate = useNavigate();
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [pin, setPin] = useState<{ lat: number; lon: number }>(DEFAULT_CENTER);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [locState, setLocState] = useState<'idle' | 'locating' | 'found' | 'error'>('idle');
  const [locError, setLocError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const pinSetRef = useRef(false); // true once GPS or the reporter placed the pin

  const locate = () => {
    if (!navigator.geolocation) {
      setLocState('error');
      setLocError('This browser does not share your location. Drag the pin on the map or tap the map to set it.');
      return;
    }
    setLocState('locating');
    setLocError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        pinSetRef.current = true;
        setPin({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setLocState('found');
      },
      () => {
        setLocState('error');
        setLocError('Could not get your location. Drag the pin on the map or tap the map to set it.');
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  useEffect(() => {
    let alive = true;
    api.getPublicConfig()
      .then((cfg) => {
        if (!alive) return;
        setConfig(cfg);
        showColdNight(cfg.activeTonight);
        if (!pinSetRef.current) setPin({ lat: cfg.zoneCenterLat, lon: cfg.zoneCenterLon });
      })
      .catch(() => {
        if (alive) setConfigError('Could not load the report settings. Check your connection and try again.');
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    locate();
  }, []);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const onFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setSubmitError('Use a JPEG, PNG or WebP photo.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setSubmitError('Photo is too large. Use a photo under 5 MB.');
      return;
    }
    setSubmitError(null);
    setPhoto(file);
    setPreview(URL.createObjectURL(file));
  };

  const clearPhoto = () => {
    setPhoto(null);
    setPreview(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const noteParts = note.split(',').map((part) => part.trim()).filter(Boolean);
  const toggleQuickNote = (word: string) => {
    const parts = noteParts.includes(word) ? noteParts.filter((part) => part !== word) : [...noteParts, word];
    const next = parts.join(', ');
    if (next.length <= NOTE_LIMIT) setNote(next);
  };

  const steps = [
    { label: 'Photo', done: Boolean(photo) },
    { label: 'Place', done: locState === 'found' },
    { label: 'Note (optional)', done: note.trim().length > 0 },
  ];

  const markers: MapMarker[] = useMemo(() => [{
    id: 'report-pin',
    lat: pin.lat,
    lon: pin.lon,
    label: 'Animal is here',
    color: '#f59e0b',
    draggable: true,
  }], [pin]);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!photo) {
      setSubmitError('Add a photo of the animal first.');
      return;
    }
    if (!pin) {
      setSubmitError('Set the location pin first.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const upload = await api.getUploadUrl(photo.type);
      await api.uploadPhoto(upload, photo);
      const result = await api.createCase({
        photoKey: upload.photoKey,
        lat: pin.lat,
        lon: pin.lon,
        note: note.trim(),
      });
      navigate(`/status/${result.caseId}`, { state: { duplicateOf: result.duplicateOf } });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not send the report. Try again.');
      setSubmitting(false);
    }
  };

  return (
    <div className="report-page">
      {config?.activeTonight && (
        <div className="banner banner-active" role="status">
          <strong>Patrol active tonight.</strong> A cold-night activation is on. Volunteers are on shift tonight.
          Report an animal in need below.
        </div>
      )}
      {configError && <div className="alert" role="alert">{configError}</div>}

      <section className="hero">
        <h1>See an animal out in the cold?</h1>
        <p>Send a photo and a pin. A volunteer patrol will get your report. No account needed.</p>
      </section>

      <WinterScene />

      <form className="card snow-cap form" onSubmit={onSubmit}>
        <ol className="light-steps" aria-label="Report steps">
          {steps.map((step) => (
            <li key={step.label} className={step.done ? 'lit' : ''}>
              <span className="light" aria-hidden="true" />
              {step.label}
              {step.done && <span className="sr-only"> done</span>}
            </li>
          ))}
        </ol>

        <div className="field">
          <label htmlFor="photo-input">1. Take a photo of the animal</label>
          <input
            id="photo-input"
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            onChange={onFile}
            className="visually-hidden-input"
          />
          {!preview ? (
            <button type="button" className="btn big camera-btn" onClick={() => fileRef.current?.click()}>
              <svg viewBox="0 0 32 26" aria-hidden="true"><path d="M4 6h5l3-4h8l3 4h5a3 3 0 0 1 3 3v13a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3Z" fill="currentColor" /><circle cx="16" cy="15" r="6" fill="#ffc857" /><circle cx="16" cy="15" r="3" fill="currentColor" /></svg>
              Take or choose a photo
            </button>
          ) : (
            <div className="photo-preview">
              <img src={preview} alt="Photo of the animal to report" />
              <button type="button" className="btn secondary small" onClick={clearPhoto}>Change photo</button>
            </div>
          )}
          <p className="hint">JPEG, PNG or WebP, up to 5 MB.</p>
        </div>

        <p className="safety-note">
          <strong>Stay safe.</strong> Do not touch or approach an animal that is aggressive or badly hurt. Call a
          local vet or rescue group for help. Do not photograph people.
        </p>

        <div className="field" role="group" aria-labelledby="place-label">
          <span id="place-label" className="field-title">2. Show us where it is</span>
          <div className="pin-status">
            {locState === 'locating' && <span>Finding your location...</span>}
            {locState === 'found' && <span className="ok-text">Pin is set. Drag it to adjust.</span>}
            {locState === 'error' && <span className="warn-text">{locError}</span>}
            <button type="button" className="btn secondary small" onClick={locate}>Use my location</button>
          </div>
          <MapView
            center={[pin.lat, pin.lon]}
            markers={markers}
            height={260}
            zoom={16}
            onMarkerDragEnd={(_id, lat, lon) => { pinSetRef.current = true; setPin({ lat, lon }); setLocState('found'); }}
            onMapClick={(lat, lon) => { pinSetRef.current = true; setPin({ lat, lon }); setLocState('found'); }}
          />
          <p className="hint">Tap the map or drag the pin. The public status page shows only a rough area.</p>
        </div>

        <div className="field">
          <label htmlFor="note-input">3. Anything else we should know? (optional)</label>
          <div className="chip-row" role="group" aria-label="Quick notes">
            {QUICK_NOTES.map((word) => (
              <button key={word} type="button" className="chip-btn" aria-pressed={noteParts.includes(word)} onClick={() => toggleQuickNote(word)}>
                {word}
              </button>
            ))}
          </div>
          <textarea
            id="note-input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={NOTE_LIMIT}
            rows={3}
            placeholder="Example: small wet puppy near the bus stop, shivering"
          />
          <p className="hint">{note.length}/{NOTE_LIMIT}</p>
        </div>

        {submitError && <div className="alert" role="alert">{submitError}</div>}

        <button type="submit" className="btn primary big" disabled={submitting}>
          {submitting ? 'Sending report...' : 'Send report'}
        </button>
        <p className="hint center">A patrol volunteer gets an alert. You can follow the rescue on the next screen.</p>
      </form>

      <GiftTip />

      <section className="links-card">
        <h2>Volunteer or coordinator?</h2>
        <p><Link to="/patrol">Open the patrol dashboard</Link> or <Link to="/coordinator">the coordinator view</Link>.</p>
      </section>
    </div>
  );
}
