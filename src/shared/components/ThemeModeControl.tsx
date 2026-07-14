import { t } from '../i18n';
import type { ThemeMode } from '../theme/theme';
import { MoonModeIcon, SunModeIcon } from './ThemeModeIcons';

interface ThemeModeControlProps {
  mode: ThemeMode;
  variant: 'header' | 'settings';
  onChange: (mode: ThemeMode) => void;
}

function nextThemeMode(mode: ThemeMode): ThemeMode {
  return mode === 'dark' ? 'light' : 'dark';
}

export function ThemeModeControl(props: ThemeModeControlProps) {
  const isDarkMode = props.mode === 'dark';
  const nextMode = nextThemeMode(props.mode);

  if (props.variant === 'settings') {
    return (
      <button
        class={`theme-switch${isDarkMode ? ' dark' : ''}`}
        type="button"
        role="switch"
        aria-checked={isDarkMode}
        aria-label={t('Dark mode')}
        onClick={() => props.onChange(nextMode)}
      >
        <span class="theme-switch-thumb" aria-hidden="true" />
        <span class="theme-switch-sun" aria-hidden="true">
          <SunModeIcon className="theme-switch-icon" />
        </span>
        <span class="theme-switch-moon" aria-hidden="true">
          <MoonModeIcon className="theme-switch-icon" />
        </span>
      </button>
    );
  }

  const actionLabel = isDarkMode ? t('Switch to light mode') : t('Switch to dark mode');
  return (
    <button
      class="button theme-mode-control-header"
      type="button"
      aria-label={actionLabel}
      title={actionLabel}
      onClick={() => props.onChange(nextMode)}
    >
      {isDarkMode ? (
        <SunModeIcon className="theme-mode-control-icon theme-mode-control-sun" />
      ) : (
        <MoonModeIcon className="theme-mode-control-icon theme-mode-control-moon" />
      )}
    </button>
  );
}
