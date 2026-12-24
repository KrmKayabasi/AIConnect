import { QRCodeCanvas } from 'qrcode.react';
import { storageGet, storagePut } from './studio';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { LinkIcon, ShareIcon } from '@/components/ui';
import type { PublicProfileResponse } from '@/types/account';
import { StudioDialog } from './StudioDialog';
import { labelSky, paintSky, planets, paintPass } from './planet';

function tilt({
  currentTarget: card,
  clientX,
  clientY,
  pointerType,
}: PointerEvent<HTMLDivElement>) {
  if (pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rect = card.getBoundingClientRect();
  const x = (clientX - rect.left) / rect.width;
  const y = (clientY - rect.top) / rect.height;
  card.style.setProperty('--light', x * 100 + '%');
  card.style.transform = `perspective(850px) rotateY(${(x - 0.5) * 22}deg) rotateX(${(0.5 - y) * 19}deg)`;
}

const choices = ['Default', ...planets.map((p) => p.name)];
const custom = (choice: string) => choice.startsWith('data:image/jpeg;base64,');
function MiniPlanet({ name, handle }: { name: string; handle: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current && window.CanvasRenderingContext2D) paintSky(ref.current, handle, name);
  }, [name, handle]);
  return <canvas ref={ref} width="240" height="120" aria-hidden="true" />;
}
// Render a local, size-bounded copy without embedding the original file or its metadata.
async function cropPhoto(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024)
    throw new Error();
  const image = await createImageBitmap(file);
  try {
    const temp = document.createElement('canvas');
    temp.width = 1080;
    temp.height = 540;
    const c = temp.getContext('2d');
    if (!c) throw new Error();
    const scale = Math.max(temp.width / image.width, temp.height / image.height);
    const w = image.width * scale,
      h = image.height * scale;
    c.fillStyle = '#131639';
    c.fillRect(0, 0, 1080, 540);
    c.drawImage(image, (1080 - w) / 2, (540 - h) / 2, w, h);
    return temp.toDataURL('image/jpeg', 0.88);
  } finally {
    image.close();
  }
}
function renderSky(canvas: HTMLCanvasElement, handle: string, choice: string, done?: () => void) {
  if (!window.CanvasRenderingContext2D) return;
  if (!custom(choice)) {
    paintSky(canvas, handle, choice);
    done?.();
    return;
  }
  const photo = new Image();
  photo.onload = () => {
    const c = canvas.getContext('2d');
    if (!c) return;
    c.drawImage(photo, 0, 0, 1080, 540);
    const fade = c.createLinearGradient(0, 0, 960, 0);
    fade.addColorStop(0, '#090f39e8');
    fade.addColorStop(0.5, '#1116389e');
    fade.addColorStop(1, '#11163808');
    c.fillStyle = fade;
    c.fillRect(0, 0, 1080, 540);
    done?.();
  };
  photo.onerror = () => {
    paintSky(canvas, handle);
    done?.();
  };
  photo.src = choice;
  return () => {
    photo.onload = photo.onerror = null;
  };
}

export function ProfilePlanet({
  profile,
  editable,
}: {
  profile: PublicProfileResponse;
  editable: boolean;
}) {
  const key = 'aic.card.' + profile.id;
  const [selected, setSelected] = useState(() => {
    const stored = editable ? storageGet(key) : null;
    return stored && (choices.includes(stored) || custom(stored)) ? stored : 'Default';
  });
  const [flipped, flip] = useState(false);
  const qr = useRef<HTMLCanvasElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState(selected);
  const [photo, setPhoto] = useState(custom(selected) ? selected : null);
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [ready, setReady] = useState(false);
  const choose = (value: string) => {
    flip(false);
    setError('');
    if (value !== draft) {
      setReady(false);
      setDraft(value);
    }
  };
  async function upload(file: File) {
    setProcessing(true);
    try {
      const data = await cropPhoto(file);
      setPhoto(data);
      choose(data);
    } catch {
      setError('Choose a valid JPG, PNG or WebP up to 8 MB.');
    } finally {
      setProcessing(false);
    }
  }
  function apply() {
    if (!storagePut(key, draft)) {
      setError('Storage is full or disabled. Free up browser storage and try again.');
      return;
    }
    setSelected(draft);
    setOpen(false);
  }
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const cover = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLCanvasElement>(null);
  const url = window.location.origin + '/u/' + encodeURIComponent(profile.username);

  useEffect(() => {
    if (cover.current) return renderSky(cover.current, profile.username, selected);
  }, [profile.username, selected]);
  useEffect(() => {
    const canvas = card.current;
    if (!canvas || !open) return;
    return renderSky(canvas, profile.username, draft, () => {
      labelSky(
        canvas,
        profile.display_name || profile.username,
        profile.username,
        profile.interest_tags.map((t) => t.name),
      );
      setReady(true);
    });
  }, [open, profile, draft]);

  useEffect(() => {
    if (!open || !window.CanvasRenderingContext2D) return;
    const frame = requestAnimationFrame(() => {
      if (qr.current && back.current)
        paintPass(
          back.current,
          qr.current,
          profile.display_name || profile.username,
          profile.username,
          profile.interest_tags.map((tag) => tag.name),
        );
    });
    return () => cancelAnimationFrame(frame);
  }, [profile, open, url]);
  function download() {
    const face = flipped ? back.current : card.current;
    if (!face) return;
    const link = document.createElement('a');
    link.href = face.toDataURL('image/png');
    link.download = profile.username + (flipped ? '-aiconnect-pass.png' : '-aiconnect.png');
    link.click();
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <canvas width="1080" height="540" ref={cover} className="planet-cover" aria-hidden="true" />
      <button
        className="open-card"
        type="button"
        onClick={() => {
          flip(false);
          setDraft(selected);
          setPhoto(custom(selected) ? selected : null);
          setError('');
          setReady(false);
          setOpen(true);
          setCopied(null);
        }}
      >
        <ShareIcon />
        Profile card
      </button>
      {open && (
        <StudioDialog label="Profile card" className="planet-dialog" close={() => setOpen(false)}>
          <h2>Profile card</h2>
          {Boolean(window.CanvasRenderingContext2D) && (
            <QRCodeCanvas
              hidden
              ref={qr}
              size={360}
              marginSize={4}
              fgColor="#111739"
              value={url}
              level="M"
            />
          )}
          <div
            className="planet-card"
            data-back={flipped}
            onPointerMove={tilt}
            onPointerLeave={(e) => {
              e.currentTarget.style.removeProperty('transform');
              e.currentTarget.style.removeProperty('--light');
            }}
          >
            <button
              type="button"
              className="pass-faces"
              aria-label={flipped ? 'Show front' : 'Show profile QR code'}
              onClick={() => flip(!flipped)}
            >
              <canvas
                aria-hidden={flipped}
                width="1080"
                height="540"
                ref={card}
                role="img"
                aria-label={
                  profile.display_name +
                  ', @' +
                  profile.username +
                  ', ' +
                  profile.interest_tags.map((t) => t.name).join(', ')
                }
              />
              <canvas
                aria-hidden={!flipped}
                className="pass-back"
                width="1080"
                height="540"
                ref={back}
                role="img"
                aria-label={'Profile QR code for ' + url}
              />
            </button>
          </div>
          <button type="button" className="pass-turn orbit-tool" onClick={() => flip(!flipped)}>
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="M3 10a9 9 0 0 1 15-5l3 3m0-6v6h-6M21 14a9 9 0 0 1-15 5l-3-3m0 6v-6h6" />
            </svg>{' '}
            {flipped ? 'Show front' : 'Flip for QR'}
          </button>
          {editable && (
            <>
              <div className="planet-options" role="group" aria-label="Card designs">
                {choices.map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={draft === name}
                    disabled={processing}
                    onClick={() => choose(name)}
                  >
                    <MiniPlanet name={name} handle={profile.username} />
                    <span>{name}</span>
                  </button>
                ))}
              </div>
              <div className="planet-pick">
                <label className="upload-card">
                  {processing ? 'Preparing…' : 'Upload image'}
                  <input
                    className="visually-hidden"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={processing}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void upload(file);
                      e.target.value = '';
                    }}
                  />
                </label>
                {photo && (
                  <button
                    type="button"
                    disabled={processing}
                    aria-pressed={draft === photo}
                    onClick={() => choose(photo)}
                  >
                    My image
                  </button>
                )}
                <small>JPG, PNG, WebP · 8 MB · 2∶1</small>
              </div>
              {error && (
                <div role="alert" className="text-danger small">
                  {error}
                </div>
              )}
              <p className="planet-note">
                This design is saved in this browser. Share the PNG to show it to others.
              </p>
            </>
          )}
          <div className="planet-share">
            <button type="button" className="btn btn-outline-primary" onClick={() => void copy()}>
              <LinkIcon />
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <button
              type="button"
              className="btn btn-outline-primary"
              disabled={!ready || processing}
              onClick={download}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
              </svg>
              Save PNG
            </button>
            {editable && (
              <button
                className="btn btn-primary"
                type="button"
                disabled={processing || !ready || draft === selected}
                onClick={apply}
              >
                Apply design
              </button>
            )}
          </div>
          {copied === false && (
            <input
              className="form-control mt-3"
              aria-label="Profile link"
              readOnly
              value={url}
              onFocus={(e) => e.target.select()}
            />
          )}
        </StudioDialog>
      )}
    </>
  );
}
