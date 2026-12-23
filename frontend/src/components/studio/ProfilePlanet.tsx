import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { LinkIcon, ShareIcon } from '@/components/ui';
import type { PublicProfileResponse } from '@/types/account';
import { StudioDialog } from './StudioDialog';
import { labelSky, paintSky } from './planet';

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

export function ProfilePlanet({ profile }: { profile: PublicProfileResponse }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const cover = useRef<HTMLCanvasElement>(null);
  const card = useRef<HTMLCanvasElement>(null);
  const url = window.location.origin + '/u/' + encodeURIComponent(profile.username);

  useEffect(() => {
    if (cover.current && window.CanvasRenderingContext2D) paintSky(cover.current, profile.username);
  }, [profile.username]);
  useEffect(() => {
    if (!card.current || !open) return;
    paintSky(card.current, profile.username);
    labelSky(
      card.current,
      profile.display_name || profile.username,
      profile.username,
      profile.interest_tags.map((t) => t.name),
    );
  }, [open, profile]);

  function download() {
    if (!card.current) return;
    const link = document.createElement('a');
    link.href = card.current.toDataURL('image/png');
    link.download = profile.username + '-aiconnect.png';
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
          <div
            className="planet-card"
            onPointerMove={tilt}
            onPointerLeave={(e) => {
              e.currentTarget.style.removeProperty('transform');
              e.currentTarget.style.removeProperty('--light');
            }}
          >
            <canvas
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
          </div>
          <div className="planet-share">
            <button type="button" className="btn btn-outline-primary" onClick={() => void copy()}>
              <LinkIcon />
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <button type="button" className="btn btn-primary" onClick={download}>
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
