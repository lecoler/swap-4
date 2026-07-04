import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { clampSlippageBps, HIGH_RISK_SLIPPAGE_BPS, MAX_SLIPPAGE_BPS } from '../../settings/slippage';
import type { ThemeMode } from '../../theme/theme';
import { BaseDialog } from '../BaseDialog';
import { HelpCircleIcon } from '../HelpCircleIcon';
import { MoonModeIcon, SunModeIcon } from '../ThemeModeIcons';
import { Tooltip } from '../Tooltip';

export interface SwapSettingsOptionView {
  key: string;
  label: string;
}

export interface SwapSettingsSpeedView {
  title: string;
  ariaLabel?: string;
  helpLabel?: string;
  helpContent?: ComponentChildren;
  options: SwapSettingsOptionView[];
  selectedKey: string;
  onChange: (key: string) => void;
}

export interface SwapSettingsToggleView {
  enabled?: boolean;
  disabled?: boolean;
  unsupported?: boolean;
  onChange?: (enabled: boolean) => void;
}

interface SwapSettingsDialogViewProps {
  open: boolean;
  themeMode: ThemeMode;
  slippageBps: number;
  autoSlippageEnabled?: boolean;
  speedSetting?: SwapSettingsSpeedView;
  gasSavingSetting?: SwapSettingsToggleView;
  fastModeSetting?: SwapSettingsToggleView;
  onClose: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  onSlippage: (bps: number) => void;
  onAutoSlippageChange?: (enabled: boolean) => void;
}

const presetSlippageBps = [50, 100, 500];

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

export function SwapSettingsDialogView(props: SwapSettingsDialogViewProps) {
  const isPreset = presetSlippageBps.includes(props.slippageBps);
  const isDarkMode = props.themeMode === 'dark';
  const customInputRef = useRef<HTMLInputElement>(null);
  const [customValue, setCustomValue] = useState(() => (isPreset ? '' : formatSlippagePercent(props.slippageBps)));
  const [customEditing, setCustomEditing] = useState(false);
  const autoSlippageChecked = Boolean(props.autoSlippageEnabled && props.onAutoSlippageChange);
  const activePreset = !autoSlippageChecked && isPreset && !customEditing ? props.slippageBps : null;
  const customActive = !autoSlippageChecked && (customEditing || !isPreset);
  const customPercent = parseSlippagePercent(customValue);
  const maxSlippagePercent = MAX_SLIPPAGE_BPS / 100;
  const highRiskSlippagePercent = HIGH_RISK_SLIPPAGE_BPS / 100;
  const maxExceeded = customPercent !== undefined && customPercent > maxSlippagePercent;
  const highRisk = !maxExceeded && props.slippageBps > HIGH_RISK_SLIPPAGE_BPS;
  const gasSavingChecked = Boolean(props.gasSavingSetting?.enabled && !props.gasSavingSetting.disabled);
  const fastModeChecked = Boolean(props.fastModeSetting?.enabled);

  useEffect(() => {
    if (autoSlippageChecked) {
      setCustomValue('');
      return;
    }
    if (customEditing || customInputRef.current === document.activeElement) return;
    setCustomValue(isPreset ? '' : formatSlippagePercent(props.slippageBps));
  }, [autoSlippageChecked, customEditing, isPreset, props.slippageBps]);

  return (
    <BaseDialog
      open={props.open}
      title={t('Settings')}
      closeLabel={t('Close settings')}
      panelClassName="swap-settings-dialog"
      onClose={props.onClose}
    >
      {props.speedSetting ? (
        <div class="gas-speed-setting">
          <div class="setting-copy">
            <h3 class="gas-speed-title">
              <span>{props.speedSetting.title}</span>
              {props.speedSetting.helpLabel && props.speedSetting.helpContent ? (
                <Tooltip className="gas-speed-help" label={props.speedSetting.helpLabel} content={props.speedSetting.helpContent}>
                  <HelpCircleIcon />
                </Tooltip>
              ) : null}
            </h3>
          </div>
          <div class="gas-speed-control" role="group" aria-label={props.speedSetting.ariaLabel ?? props.speedSetting.title}>
            {props.speedSetting.options.map((option) => (
              <button
                class={`gas-speed-option${props.speedSetting?.selectedKey === option.key ? ' active' : ''}`}
                key={option.key}
                type="button"
                onClick={() => props.speedSetting?.onChange(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div class="slippage-setting">
        <div class="setting-copy">
          <h3>{t('Max slippage')}</h3>
        </div>
        <div class="slippage-control" role="group" aria-label={t('Max slippage')}>
          {props.onAutoSlippageChange ? (
            <button
              class={`slippage-option${autoSlippageChecked ? ' active' : ''}`}
              type="button"
              onClick={() => props.onAutoSlippageChange?.(true)}
            >
              {t('Auto')}
            </button>
          ) : null}
          {presetSlippageBps.map((bps) => (
            <button
              class={`slippage-option${activePreset === bps ? ' active' : ''}`}
              key={bps}
              type="button"
              onClick={() => {
                props.onAutoSlippageChange?.(false);
                props.onSlippage(bps);
              }}
            >
              {formatSlippagePercent(bps)}%
            </button>
          ))}
          <label class={`slippage-custom${customActive ? ' active' : ''}`}>
            <span class="sr-only">{t('Custom slippage')}</span>
            <input
              ref={customInputRef}
              inputMode="decimal"
              min="0"
              max={String(maxSlippagePercent)}
              type="text"
              value={customValue}
              aria-label={t('Custom slippage')}
              placeholder={t('Custom')}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellcheck={false}
              onFocus={() => {
                props.onAutoSlippageChange?.(false);
                setCustomEditing(true);
                if (autoSlippageChecked || isPreset) setCustomValue('');
              }}
              onBlur={() => setCustomEditing(false)}
              onInput={(event) => {
                props.onAutoSlippageChange?.(false);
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
            {t('Maximum slippage is {{max}}%.', { max: maxSlippagePercent })}
          </p>
        ) : highRisk ? (
          <p class="slippage-hint warning" role="status">
            {t('Slippage is above {{threshold}}%. Make sure you can accept large price movement.', {
              threshold: highRiskSlippagePercent,
            })}
          </p>
        ) : null}
      </div>
      <div class="theme-setting">
        <div class="setting-copy">
          <h3>{t('Dark mode')}</h3>
        </div>
        <button
          class={`theme-switch${isDarkMode ? ' dark' : ''}`}
          type="button"
          role="switch"
          aria-checked={isDarkMode}
          aria-label={t('Dark mode')}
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
      {props.gasSavingSetting ? (
        <div
          class={`gas-saving-setting${props.gasSavingSetting.disabled ? ' disabled' : ''}`}
          aria-disabled={props.gasSavingSetting.disabled ? 'true' : undefined}
        >
          <div class="setting-copy">
            <h3 class="gas-saving-title">
              <span>{t('Save Gas')}</span>
              <Tooltip
                className="gas-saving-help"
                label={t('Save Gas info')}
                content={t(
                  'Based on the EIP-7702 standard, approvals and trades are merged into one transaction request.\n\nYou only pay gas once instead of multiple times, saving gas.',
                )}
              >
                <HelpCircleIcon />
              </Tooltip>
              {props.gasSavingSetting.unsupported ? (
                <span class="gas-saving-unsupported">{t('Current wallet environment is unsupported')}</span>
              ) : null}
            </h3>
          </div>
          <button
            class={`setting-switch${gasSavingChecked ? ' active' : ''}`}
            type="button"
            role="switch"
            disabled={props.gasSavingSetting.disabled}
            aria-checked={gasSavingChecked}
            aria-label={t('Save Gas')}
            onClick={() => {
              if (props.gasSavingSetting?.disabled) return;
              props.gasSavingSetting?.onChange?.(!gasSavingChecked);
            }}
          >
            <span class="setting-switch-thumb" aria-hidden="true" />
          </button>
        </div>
      ) : null}
      {props.fastModeSetting ? (
        <div class="fast-swap-setting">
          <div class="setting-copy">
            <h3 class="fast-swap-title">
              <span>{t('Fast mode')}</span>
              <Tooltip
                className="fast-swap-help"
                label={t('Fast mode info')}
                content={t(
                  'When enabled, swaps by input amount let the contract reselect the current best route on-chain. The page still shows an estimated amount and route first, but the executed route may differ and gas may be slightly higher. Swaps by output amount do not use fast mode yet.',
                )}
              >
                <HelpCircleIcon />
              </Tooltip>
            </h3>
          </div>
          <button
            class={`setting-switch${fastModeChecked ? ' active' : ''}`}
            type="button"
            role="switch"
            aria-checked={fastModeChecked}
            aria-label={t('Fast mode')}
            onClick={() => props.fastModeSetting?.onChange?.(!fastModeChecked)}
          >
            <span class="setting-switch-thumb" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </BaseDialog>
  );
}
