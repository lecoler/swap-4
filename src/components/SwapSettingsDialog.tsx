import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../shared/i18n';
import { clampSlippageBps, HIGH_RISK_SLIPPAGE_BPS, MAX_SLIPPAGE_BPS } from '../shared/settings/slippage';
import type { ThemeMode } from '../shared/theme/theme';
import { formatGasSpeedOptionLabel, type GasSpeedKey, type GasSpeedOption } from '../domains/wallet/gas-speed';
import { BaseDialog } from './BaseDialog';
import { HelpCircleIcon } from './HelpCircleIcon';
import { MoonModeIcon, SunModeIcon } from './ThemeModeIcons';
import { Tooltip } from './Tooltip';

interface SwapSettingsDialogProps {
  open: boolean;
  themeMode: ThemeMode;
  slippageBps: number;
  gasOptions: GasSpeedOption[];
  selectedGasSpeed: GasSpeedKey;
  gasLoading?: boolean;
  gasSavingEnabled?: boolean;
  gasSavingDisabled?: boolean;
  gasSavingUnsupported?: boolean;
  fastSwapEnabled?: boolean;
  onClose: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  onSlippage: (bps: number) => void;
  onGasSpeedChange: (key: GasSpeedKey) => void;
  onGasSavingChange?: (enabled: boolean) => void;
  onFastSwapChange?: (enabled: boolean) => void;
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
  const activePreset = isPreset && !customEditing ? props.slippageBps : null;
  const customActive = customEditing || !isPreset;
  const customPercent = parseSlippagePercent(customValue);
  const maxSlippagePercent = MAX_SLIPPAGE_BPS / 100;
  const highRiskSlippagePercent = HIGH_RISK_SLIPPAGE_BPS / 100;
  const maxExceeded = customPercent !== undefined && customPercent > maxSlippagePercent;
  const highRisk = !maxExceeded && props.slippageBps > HIGH_RISK_SLIPPAGE_BPS;
  const gasSavingChecked = Boolean(props.gasSavingEnabled && !props.gasSavingDisabled);
  const fastSwapChecked = Boolean(props.fastSwapEnabled);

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
      <div class="gas-speed-setting">
        <div class="setting-copy">
          <h3 class="gas-speed-title">
            <span>{t('settings.gasSpeedTitle')}</span>
            <Tooltip className="gas-speed-help" label={t('settings.gasSpeedHelpLabel')} content={t('settings.gasSpeedHelp')}>
              <HelpCircleIcon />
            </Tooltip>
          </h3>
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
      <div class={`gas-saving-setting${props.gasSavingDisabled ? ' disabled' : ''}`} aria-disabled={props.gasSavingDisabled ? 'true' : undefined}>
        <div class="setting-copy">
          <h3 class="gas-saving-title">
            <span>{t('settings.gasSavingTitle')}</span>
            <Tooltip className="gas-saving-help" label={t('settings.gasSavingHelpLabel')} content={t('settings.gasSavingHelp')}>
              <HelpCircleIcon />
            </Tooltip>
            {props.gasSavingUnsupported ? <span class="gas-saving-unsupported">{t('settings.gasSavingUnsupported')}</span> : null}
          </h3>
        </div>
        <button
          class={`setting-switch${gasSavingChecked ? ' active' : ''}`}
          type="button"
          role="switch"
          disabled={props.gasSavingDisabled}
          aria-checked={gasSavingChecked}
          aria-label={t('settings.gasSavingTitle')}
          onClick={() => {
            // 不支持批量交易时由 disabled 拦截，避免用户误以为开启后仍会合并交易。
            if (props.gasSavingDisabled) return;
            props.onGasSavingChange?.(!gasSavingChecked);
          }}
        >
          <span class="setting-switch-thumb" aria-hidden="true" />
        </button>
      </div>
      {props.onFastSwapChange ? (
        <div class="fast-swap-setting">
          <div class="setting-copy">
            <h3 class="fast-swap-title">
              <span>{t('settings.fastSwapTitle')}</span>
              <Tooltip className="fast-swap-help" label={t('settings.fastSwapHelpLabel')} content={t('settings.fastSwapHelp')}>
                <HelpCircleIcon />
              </Tooltip>
            </h3>
          </div>
          <button
            class={`setting-switch${fastSwapChecked ? ' active' : ''}`}
            type="button"
            role="switch"
            aria-checked={fastSwapChecked}
            aria-label={t('settings.fastSwapTitle')}
            onClick={() => {
              // 极速模式只改变 RouteFi exactIn 的最终执行函数，报价展示和滑点保护仍走现有 quote。
              props.onFastSwapChange?.(!fastSwapChecked);
            }}
          >
            <span class="setting-switch-thumb" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </BaseDialog>
  );
}
