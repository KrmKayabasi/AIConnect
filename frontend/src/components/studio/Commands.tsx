import { useContext, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArticleIcon,
  BookmarkIcon,
  ClockIcon,
  CommunityIcon,
  ExploreIcon,
  HomeIcon,
  IssueIcon,
  PlusIcon,
  ProfileIcon,
  SearchIcon,
  SettingsIcon,
} from '@/components/ui';
import { StudioDialog } from './StudioDialog';
import { Studio } from './studio';

export function Commands() {
  const { open } = useContext(Studio)!;
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const q = query.trim();
  const routes = [
    ['Create post', '/posts/new', PlusIcon],
    ['Write article', '/articles/new', ArticleIcon],
    ['Open issue', '/issues/new', IssueIcon],
    ['Focus studio', 'focus', ClockIcon],
    ['Saved', '/saved', BookmarkIcon],
    ['Home', '/', HomeIcon],
    ['Explore', '/explore', ExploreIcon],
    ['Articles', '/articles', ArticleIcon],
    ['Issues', '/issues', IssueIcon],
    ['Communities', '/communities', CommunityIcon],
    ['Profile', '/profile', ProfileIcon],
    ['Settings', '/settings', SettingsIcon],
  ] as const;
  const options = routes
    .filter(([name]) => name.toLowerCase().includes(q.toLowerCase()))
    .map(([name, to, icon]) => ({ name: String(name), to: String(to), icon }));
  if (q)
    options.push({
      name: 'Search for “' + q + '”',
      to: '/search?q=' + encodeURIComponent(q),
      icon: SearchIcon,
    });
  function run(path: string) {
    if (path === 'focus') {
      open('focus');
      return;
    }
    open(null);
    navigate(path);
  }
  return (
    <StudioDialog className="command-box" label="Quick actions" close={() => open(null)}>
      <div className="quick-input">
        <SearchIcon size={22} />
        <input
          type="text"
          role="combobox"
          aria-label="Find an action"
          aria-expanded="true"
          aria-controls="quick-options"
          aria-activedescendant={'quick-' + index}
          placeholder="Jump to a page or search…"
          value={query}
          ref={focusInput}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              run(options[index].to);
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const next =
                (index + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
              setIndex(next);
              document.getElementById('quick-' + next)?.scrollIntoView?.({ block: 'nearest' });
            }
          }}
        />
      </div>
      <div id="quick-options" role="listbox" aria-label="Actions">
        {options.map(({ name, to, icon: Icon }, i) => (
          <div
            role="option"
            id={'quick-' + i}
            key={to}
            aria-selected={index === i}
            onPointerMove={() => setIndex(i)}
            onClick={() => run(to)}
          >
            <Icon size={19} />
            <span>{name}</span>
            {index === i && <span aria-hidden="true">↵</span>}
          </div>
        ))}
      </div>
      <footer>
        <kbd>↑ ↓</kbd> Move <kbd>Enter</kbd> Select <kbd>Esc</kbd> Close
      </footer>
    </StudioDialog>
  );
}

function focusInput(input: HTMLInputElement | null) {
  if (input) input.autofocus = true;
}
