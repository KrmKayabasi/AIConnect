import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { FullscreenIcon, PauseIcon, PlayIcon, VolumeIcon, VolumeOffIcon } from '@/components/ui';

const RATES = [0.25, 0.5, 1, 1.5, 2];

function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const whole = Math.floor(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export interface VideoPlayerProps {
  src: string;
  label: string;
  onError?: () => void;
  onLoaded?: () => void;
  /** Starts playing when shown (the full-screen viewer). */
  autoPlay?: boolean;
  className?: string;
}

/**
 * The post video player. Calm: a time chip and a round play button. On hover or keyboard focus a
 * bar slides in with a thin scrubber, play, time, speed, sound and full screen. Keys on the
 * player: Space or K play, ← → five seconds, M sound, F full screen, < and > speed.
 */
export function VideoPlayer({
  src,
  label,
  onError,
  onLoaded,
  autoPlay = false,
  className,
}: VideoPlayerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [full, setFull] = useState(false);
  const [ratio, setRatio] = useState<string | null>(null);

  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      video.defaultPlaybackRate = rate;
      video.playbackRate = rate;
    }
  }, [rate]);

  const toggle = () => {
    const video = videoRef.current;
    if (!video) {
      return;
    }
    if (video.paused) {
      void video.play().catch(() => setPlaying(false));
    } else {
      video.pause();
    }
  };
  const seekTo = (seconds: number) => {
    const video = videoRef.current;
    if (video && Number.isFinite(video.duration)) {
      video.currentTime = Math.max(0, Math.min(video.duration, seconds));
      setCurrent(video.currentTime);
    }
  };
  const toggleSound = () => {
    const video = videoRef.current;
    if (video) {
      video.muted = !video.muted;
      setMuted(video.muted);
    }
  };
  const toggleFull = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void rootRef.current?.requestFullscreen?.();
    }
  };
  const stepRate = (delta: number) =>
    setRate(
      (value) => RATES[Math.min(RATES.length - 1, Math.max(0, RATES.indexOf(value) + delta))],
    );
  const nextRate = () => setRate((value) => RATES[(RATES.indexOf(value) + 1) % RATES.length]);

  const handleKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLInputElement) {
      return; // the scrubber moves itself
    }
    const key = event.key.toLowerCase();
    if (key === ' ' || key === 'k') {
      event.preventDefault();
      toggle();
    } else if (key === 'm') {
      toggleSound();
    } else if (key === 'f') {
      toggleFull();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      seekTo(current + (event.key === 'ArrowRight' ? 5 : -5));
    } else if (event.key === '<' || event.key === '>') {
      stepRate(event.key === '>' ? 1 : -1);
    }
  };

  const filled = duration > 0 ? (100 * current) / duration : 0;
  const style = ratio && !full ? ({ aspectRatio: ratio } as CSSProperties) : undefined;

  return (
    <div
      ref={rootRef}
      className={`aic-player ${playing ? 'is-playing' : ''} ${full ? 'is-full' : ''} ${className ?? ''}`
        .replace(/\s+/g, ' ')
        .trim()}
      style={style}
      tabIndex={0}
      role="group"
      aria-label={label}
      onKeyDown={handleKeys}
      data-no-open
    >
      <video
        ref={videoRef}
        src={src}
        preload="metadata"
        playsInline
        autoPlay={autoPlay}
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => {
          const video = event.currentTarget;
          setDuration(video.duration);
          if (video.videoWidth && video.videoHeight) {
            setRatio(`${video.videoWidth} / ${video.videoHeight}`);
          }
        }}
        onLoadedData={onLoaded}
        onError={onError}
      />

      <div className="aic-player-calm" aria-hidden="true">
        <span className="aic-player-chip">
          {clock(duration > 0 && !playing ? duration - current : current)}
        </span>
        <span className="aic-player-big-play">
          {playing ? <PauseIcon size={14} filled /> : <PlayIcon size={14} filled />}
        </span>
      </div>

      <div className="aic-player-bar">
        <input
          type="range"
          className="aic-player-scrubber"
          aria-label="Position in video"
          aria-valuetext={`${clock(current)} of ${clock(duration)}`}
          min={0}
          max={duration || 0}
          step={0.1}
          value={current}
          onChange={(event) => seekTo(Number(event.currentTarget.value))}
          style={
            {
              '--fill': `linear-gradient(to right, #fff ${filled}%, rgb(255 255 255 / 0.3) ${filled}%)`,
            } as CSSProperties
          }
        />
        <div className="aic-player-controls">
          <button
            type="button"
            className="aic-player-button"
            aria-label={playing ? 'Pause' : 'Play'}
            title="Play / pause (Space)"
            onClick={toggle}
          >
            {playing ? <PauseIcon size={15} filled /> : <PlayIcon size={15} filled />}
          </button>
          <span className="aic-player-time">
            {clock(current)}
            <span> / {clock(duration)}</span>
          </span>
          <button
            type="button"
            className="aic-player-button aic-player-rate"
            aria-label={`Playback speed ${rate}×, change`}
            title="Speed (< slower, > faster)"
            onClick={nextRate}
          >
            {rate}×
          </button>
          <button
            type="button"
            className="aic-player-button"
            aria-label={muted ? 'Unmute' : 'Mute'}
            title="Sound (M)"
            onClick={toggleSound}
          >
            {muted ? <VolumeOffIcon size={17} /> : <VolumeIcon size={17} />}
          </button>
          <button
            type="button"
            className="aic-player-button"
            aria-label={full ? 'Exit full screen' : 'Full screen'}
            title="Full screen (F)"
            onClick={toggleFull}
          >
            <FullscreenIcon size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
