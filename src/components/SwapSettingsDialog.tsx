import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { clampSlippageBps, HIGH_RISK_SLIPPAGE_BPS, MAX_SLIPPAGE_BPS } from '../swap/slippage';
import type { ThemeMode } from '../theme/theme';
import { formatGasSpeedOptionLabel, type GasSpeedKey, type GasSpeedOption } from '../wallet/gas-speed';
import { BaseDialog } from './BaseDialog';
import { MoonModeIcon, SunModeIcon } from './ThemeModeIcons';

interface SwapSettingsDialogProps {
  open: boolean;
  themeMode: ThemeMode;
  slippageBps: number;
  gasOptions: GasSpeedOption[];
  selectedGasSpeed: GasSpeedKey;
  gasLoading?: boolean;
  onClose: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  onSlippage: (bps: number) => void;
  onGasSpeedChange: (key: GasSpeedKey) => void;
}

const presetSlippageBps = [30, 100, 200, 500];

function formatSlippagePercent(bps: number): string {
  return (bps / 100).toString();
}

function parseSlippagePercent(value: string): number | undefined {
  const normalized = value.replace(/[^\d.]/g, '');
  if (!normalized) return undefined;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return undefined;
  return parsed;
}

function parseSlippageBps(value: string): number | undefined {
  const parsed = parseSlippagePercent(value);
  if (parsed === undefined) return undefined;
  return clampSlippageBps(parsed * 100);
}

export function SwapSettingsDialog(props: SwapSettingsDialogProps) {
  const isPreset = presetSlippageBps.includes(props.slippageBps);
  const isDarkMode = props.themeMode === 'dark';
  const customInputRef = useRef<HTMLInputElement>(null);
  const [customValue, setCustomValue] = useState(() => (isPreset ? '' : formatSlippagePercent(props.slippageBps)));
  const [customEditing, setCustomEditing] = useState(false);
  const [gasHelpOpen, setGasHelpOpen] = useState(false);
  const activePreset = isPreset && !customEditing ? props.slippageBps : null;
  const customActive = customEditing || !isPreset;
  const customPercent = parseSlippagePercent(customValue);
  const maxSlippagePercent = MAX_SLIPPAGE_BPS / 100;
  const highRiskSlippagePercent = HIGH_RISK_SLIPPAGE_BPS / 100;
  const maxExceeded = customPercent !== undefined && customPercent > maxSlippagePercent;
  const highRisk = !maxExceeded && props.slippageBps > HIGH_RISK_SLIPPAGE_BPS;

  useEffect(() => {
    if (customEditing || customInputRef.current === document.activeElement) return;
    setCustomValue(isPreset ? '' : formatSlippagePercent(props.slippageBps));
  }, [customEditing, isPreset, props.slippageBps]);

  return (
    <BaseDialog
      open={props.open}
      title={t('settings.title')}
      closeLabel={t('settings.close')}
      panelClassName="swap-settings-dialog"
      onClose={props.onClose}
    >
      <div class="theme-setting">
        <div class="setting-copy">
          <h3>{t('settings.darkMode')}</h3>
        </div>
        <button
          class={`theme-switch${isDarkMode ? ' dark' : ''}`}
          type="button"
          role="switch"
          aria-checked={isDarkMode}
          aria-label={t('settings.darkMode')}
          onClick={() => props.onThemeChange(isDarkMode ? 'light' : 'dark')}
        >
          <span class="theme-switch-thumb" aria-hidden="true" />
          <span class="theme-switch-sun" aria-hidden="true">
            <SunModeIcon className="theme-switch-icon" />
          </span>
          <span class="theme-switch-moon" aria-hidden="true">
            <MoonModeIcon className="theme-switch-icon" />
          </span>
        </button>
      </div>
      <div class="gas-speed-setting">
        <div class="setting-copy">
          <div class="gas-speed-title-wrap">
            <h3 class="gas-speed-title">
              <span>{t('settings.gasSpeedTitle')}</span>
              <button
                class="gas-speed-help"
                type="button"
                aria-label={t('settings.gasSpeedHelpLabel')}
                aria-expanded={gasHelpOpen}
                aria-describedby={gasHelpOpen ? 'gas-speed-help-popover' : undefined}
                onClick={() => setGasHelpOpen((open) => !open)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setGasHelpOpen(false);
                }}
              >
                ?
              </button>
            </h3>
            {/* 点击问号打开轻弹层，移动端也能查看 gas 说明。 */}
            {gasHelpOpen ? (
              <p class="gas-speed-tooltip" id="gas-speed-help-popover" role="tooltip">
                {t('settings.gasSpeedHelp')}
              </p>
            ) : null}
          </div>
        </div>
        <div class="gas-speed-control" role="group" aria-label={t('settings.gasSpeedTitle')}>
          {props.gasOptions.map((option) => {
            const label = formatGasSpeedOptionLabel(option, t);
            return (
              <button
                class={`gas-speed-option${props.selectedGasSpeed === option.key ? ' active' : ''}`}
                key={option.key}
                type="button"
                onClick={() => props.onGasSpeedChange(option.key)}
              >
                {option.key === 'default' && props.gasLoading ? t('settings.gasDefault') : label}
              </button>
            );
          })}
        </div>
      </div>
      <div class="slippage-setting">
        <div class="setting-copy">
          <h3>{t('settings.slippageTitle')}</h3>
        </div>
        <div class="slippage-control" role="group" aria-label={t('settings.slippageTitle')}>
          {presetSlippageBps.map((bps) => (
            <button
              class={`slippage-option${activePreset === bps ? ' active' : ''}`}
              key={bps}
              type="button"
              onClick={() => props.onSlippage(bps)}
            >
              {formatSlippagePercent(bps)}%
            </button>
          ))}
          <label class={`slippage-custom${customActive ? ' active' : ''}`}>
            <span class="sr-only">{t('settings.customSlippage')}</span>
            <input
              ref={customInputRef}
              inputMode="decimal"
              min="0"
              max={String(maxSlippagePercent)}
              type="text"
              value={customValue}
              aria-label={t('settings.customSlippage')}
              placeholder={t('settings.customSlippageShort')}
              onFocus={() => {
                setCustomEditing(true);
                if (isPreset) setCustomValue('');
              }}
              onBlur={() => setCustomEditing(false)}
              onInput={(event) => {
                setCustomEditing(true);
                const nextValue = event.currentTarget.value;
                setCustomValue(nextValue);
                const nextBps = parseSlippageBps(nextValue);
                if (nextBps !== undefined) props.onSlippage(nextBps);
              }}
            />
            {customValue ? <span aria-hidden="true">%</span> : null}
          </label>
        </div>
        {maxExceeded ? (
          <p class="slippage-hint danger" role="alert">
            {t('settings.slippageMaxWarning', { max: maxSlippagePercent })}
          </p>
        ) : highRisk ? (
          <p class="slippage-hint warning" role="status">
            {t('settings.slippageHighRiskWarning', { threshold: highRiskSlippagePercent })}
          </p>
        ) : null}
      </div>
    </BaseDialog>
  );
}
