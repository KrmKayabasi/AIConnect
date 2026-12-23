import { MoonIcon, SunIcon } from '@/components/ui';
import { useTheme } from '@shared/hooks/useTheme';

export interface ThemeToggleProps {
  /** In the icon rail a tooltip says what a press does, as for the other icons. */
  showTip?: boolean;
}

/** Dark mode on or off: a moon or a sun at the foot of the side navigation. */
export function ThemeToggle({ showTip = false }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label="Dark mode"
      className="aic-topbar-icon aic-sidenav-collapse aic-theme-toggle"
      onClick={toggleTheme}
    >
      <span className="aic-theme-toggle-icon" aria-hidden="true">
        <MoonIcon size={22} />
        <SunIcon size={22} />
      </span>
      {showTip ? (
        <span className="aic-sidenav-tip" aria-hidden="true">
          {isDark ? 'Light mode' : 'Dark mode'}
        </span>
      ) : null}
    </button>
  );
}
