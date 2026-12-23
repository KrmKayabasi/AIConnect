import { useContext, useEffect, useRef, useState } from 'react';
import {
  ClockIcon,
  PauseIcon,
  PlayIcon,
  RetryIcon,
  VolumeIcon,
  VolumeOffIcon,
} from '@/components/ui';
import { Studio, worlds, sceneNames } from './studio';
import { StudioDialog } from './StudioDialog';
import { Landscape } from './Landscape';
import { createAmbience } from './ambient';

const soundNames = { summit: 'Mountain wind', coast: 'Ocean waves', city: 'Window rain' };
const format = (s: number) =>
  [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');

export function Focus({ visible }: { visible: boolean }) {
  const { scene, changeScene, open } = useContext(Studio)!;
  const [duration, setDuration] = useState(25);
  const [left, setLeft] = useState(1500);
  const [end, setEnd] = useState<number | null>(null);
  const [sound, setSound] = useState(false);
  const [volume, setVolume] = useState(30);
  const [failed, setFailed] = useState(false);
  const audio = useRef<ReturnType<typeof createAmbience> | null>(null);
  const active = end !== null;
  const running = active || left !== duration * 60;

  // Use a deadline so throttling background tabs cannot stretch a session.
  useEffect(() => {
    if (end === null) return;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(seconds);
      if (!seconds) {
        setEnd(null);
        setSound(false);
      }
    };
    const id = window.setInterval(tick, 500);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [end]);

  useEffect(() => {
    if (sound) audio.current?.tune(scene, volume);
    else {
      audio.current?.stop();
      audio.current = null;
    }
  }, [sound, scene, volume]);
  useEffect(() => () => audio.current?.stop(), []);
  const toggleSound = () => {
    if (!sound) {
      try {
        audio.current = createAmbience();
        setFailed(false);
      } catch {
        setFailed(true);
        return;
      }
    }
    setSound(!sound);
  };
  function reset(minutes: number) {
    setDuration(minutes);
    setLeft(minutes * 60);
    setEnd(null);
  }
  function toggleTimer() {
    if (active) {
      setEnd(null);
      return;
    }
    const seconds = left || duration * 60;
    setLeft(seconds);
    setEnd(Date.now() + seconds * 1000);
  }
  return (
    <>
      <button
        className="studio-launch"
        data-clock={running}
        type="button"
        aria-label={running ? 'Focus studio ' + (left ? format(left) : 'Done') : 'Focus studio'}
        title="Focus studio"
        onClick={() => open('focus')}
        data-running={running || sound}
      >
        {active || sound ? (
          <span className="equalizer" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
        ) : (
          <ClockIcon size={19} />
        )}
        {running && <span>{left ? format(left) : 'Done'}</span>}
      </button>
      {visible && (
        <StudioDialog label="Focus studio" close={() => open(null)} className="focus-room">
          <div className="focus-cover">
            <Landscape scene={scene} />
            <span className="room-label">Focus studio</span>
            <div className="session-clock" role="timer">
              {format(left)}
            </div>
            <p aria-live="polite">
              {left === 0
                ? 'Session complete'
                : active
                  ? 'In focus'
                  : running
                    ? 'Paused'
                    : worlds[scene]}
            </p>
            <progress
              max={duration * 60}
              value={duration * 60 - left}
              aria-label="Session progress"
            />
          </div>
          <div className="focus-body">
            <div className="focus-row">
              <div className="time-choices">
                {[15, 25, 45].map((m) => (
                  <button
                    type="button"
                    key={m}
                    aria-pressed={duration === m}
                    disabled={active}
                    onClick={() => reset(m)}
                  >
                    {m} min
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="studio-icon"
                title="Reset timer"
                aria-label="Reset timer"
                onClick={() => reset(duration)}
              >
                <RetryIcon size={19} />
              </button>
            </div>
            <button
              type="button"
              className="btn btn-primary w-100 focus-start"
              onClick={toggleTimer}
            >
              {active ? <PauseIcon /> : <PlayIcon />}
              {active ? 'Pause' : left && running ? 'Resume' : 'Start focus'}
            </button>
            <h3>Atmosphere</h3>
            <div className="scene-choices">
              {sceneNames.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={scene === name}
                  onClick={() => changeScene(name)}
                >
                  <Landscape scene={name} />
                  <span>{worlds[name]}</span>
                </button>
              ))}
            </div>
            <div className="focus-row sound-slider">
              <button
                type="button"
                onClick={toggleSound}
                aria-pressed={sound}
                aria-label={soundNames[scene]}
              >
                {sound ? <VolumeIcon /> : <VolumeOffIcon />}
                {soundNames[scene]}
              </button>
              <input
                aria-label="Ambient volume"
                type="range"
                min="0"
                max="100"
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
              />
            </div>
            {failed && <small role="alert">Audio is unavailable on this device.</small>}
          </div>
        </StudioDialog>
      )}
    </>
  );
}
