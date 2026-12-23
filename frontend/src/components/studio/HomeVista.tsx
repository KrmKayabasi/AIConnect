import { useContext, useState } from 'react';
import { ChevronLeftIcon, ChevronRightIcon } from '@/components/ui';
import { Landscape } from './Landscape';
import { sceneNames, Studio, worlds } from './studio';

export function HomeVista({ name }: { name?: string }) {
  const studio = useContext(Studio);
  const scene = studio?.scene ?? 'summit';
  const [date] = useState(() => new Date());
  const hour = date.getHours();
  const greeting =
    hour < 5
      ? 'Up late'
      : hour < 12
        ? 'Good morning'
        : hour < 18
          ? 'Good afternoon'
          : 'Good evening';
  const first = name?.trim().split(/\s+/)[0];
  function move(step: number) {
    studio?.changeScene(
      sceneNames[(sceneNames.indexOf(scene) + step + sceneNames.length) % sceneNames.length],
    );
  }
  return (
    <header
      className="home-vista"
      onPointerMove={({ currentTarget, clientX, clientY, pointerType }) => {
        if (pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches)
          return;
        const rect = currentTarget.getBoundingClientRect();
        currentTarget.style.setProperty(
          '--pan-x',
          ((clientX - rect.left) / rect.width - 0.5) * 14 + 'px',
        );
        currentTarget.style.setProperty(
          '--pan-y',
          ((clientY - rect.top) / rect.height - 0.5) * 8 + 'px',
        );
      }}
      onPointerLeave={({ currentTarget }) => {
        currentTarget.style.removeProperty('--pan-x');
        currentTarget.style.removeProperty('--pan-y');
      }}
    >
      <Landscape scene={scene} key={scene} />
      <div className="vista-date">
        <b>Home</b>{' '}
        {date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
      </div>
      <h1 id="home-title">{first ? greeting + ', ' + first + (hour < 5 ? '?' : '.') : 'Home'}</h1>
      {studio && (
        <div className="vista-controls">
          <button className="vista-launch" type="button" onClick={() => studio.open('focus')}>
            <span aria-hidden="true" className="equalizer">
              <i />
              <i />
              <i />
              <i />
            </span>
            Focus studio
          </button>
          <div className="vista-switch">
            <button type="button" aria-label="Previous landscape" onClick={() => move(-1)}>
              <ChevronLeftIcon />
            </button>
            <span aria-live="polite">{worlds[scene]}</span>
            <button type="button" aria-label="Next landscape" onClick={() => move(1)}>
              <ChevronRightIcon />
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
