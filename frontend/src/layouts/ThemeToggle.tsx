import { MoonIcon, SunIcon } from '@/components/ui';
import { useTheme } from '@shared/hooks/useTheme';

export interface ThemeToggleProps {
  /** The icon rail hides the label, so a tooltip says what a press does. */
  showTip?: boolean;
}

/** Dark mode on or off, as a row of the side navigation. */
export function ThemeToggle({ showTip = false }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label="Dark mode"
      className="aic-sidenav-link aic-theme-toggle"
      onClick={toggleTheme}
    >
      <span className="aic-theme-toggle-icon" aria-hidden="true">
        <MoonIcon size={22} />
        <SunIcon size={22} />
      </span>
      <span className="aic-sidenav-label">Dark mode</span>
      <span className="aic-switch" aria-hidden="true" />
      {showTip ? (
        <span className="aic-sidenav-tip" aria-hidden="true">
          {isDark ? 'Light mode' : 'Dark mode'}
        </span>
      ) : null}
    </button>
  );
}
