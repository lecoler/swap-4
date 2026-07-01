import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../../shared/i18n';
import { clampSlippageBps, HIGH_RISK_SLIPPAGE_BPS, MAX_SLIPPAGE_BPS } from '../../../shared/settings/slippage';
import type { ThemeMode } from '../../../shared/theme/theme';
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
  autoSlippageEnabled?: boolean;
  onClose: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  onSlippage: (bps: number) => void;
  onGasSpeedChange: (key: GasSpeedKey) => void;
  onGasSavingChange?: (enabled: boolean) => void;
  onFastSwapChange?: (enabled: boolean) => void;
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

export function SwapSettingsDialog(props: SwapSettingsDialogProps) {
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
  const gasSavingChecked = Boolean(props.gasSavingEnabled && !props.gasSavingDisabled);
  const fastSwapChecked = Boolean(props.fastSwapEnabled);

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
      <div class="gas-speed-setting">
        <div class="setting-copy">
          <h3 class="gas-speed-title">
            <span>{t('Default transaction speed (GWEI)')}</span>
            <Tooltip className="gas-speed-help" label={t('Default transaction speed info')} content={t('Adjust the gas price (on-chain transaction fee) for on-chain actions. Higher GWEI = faster speed = higher cost. Choose Default to use your current blockchain RPC node settings.')}>
              <HelpCircleIcon />
            </Tooltip>
          </h3>
        </div>
        <div class="gas-speed-control" role="group" aria-label={t('Default transaction speed (GWEI)')}>
          {props.gasOptions.map((option) => {
            const label = formatGasSpeedOptionLabel(option, t);
            return (
              <button
                class={`gas-speed-option${props.selectedGasSpeed === option.key ? ' active' : ''}`}
                key={option.key}
                type="button"
                onClick={() => props.onGasSpeedChange(option.key)}
              >
                {option.key === 'default' && props.gasLoading ? t('Default') : label}
              </button>
            );
          })}
        </div>
      </div>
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
            {t('Slippage is above {{threshold}}%. Make sure you can accept large price movement.', { threshold: highRiskSlippagePercent })}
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
      <div class={`gas-saving-setting${props.gasSavingDisabled ? ' disabled' : ''}`} aria-disabled={props.gasSavingDisabled ? 'true' : undefined}>
        <div class="setting-copy">
          <h3 class="gas-saving-title">
            <span>{t('Save Gas')}</span>
            <Tooltip className="gas-saving-help" label={t('Save Gas info')} content={t('Based on the EIP-7702 standard, approvals and trades are merged into one transaction request.\n\nYou only pay gas once instead of multiple times, saving gas.')}>
              <HelpCircleIcon />
            </Tooltip>
            {props.gasSavingUnsupported ? <span class="gas-saving-unsupported">{t('Current wallet environment is unsupported')}</span> : null}
          </h3>
        </div>
        <button
          class={`setting-switch${gasSavingChecked ? ' active' : ''}`}
          type="button"
          role="switch"
          disabled={props.gasSavingDisabled}
          aria-checked={gasSavingChecked}
          aria-label={t('Save Gas')}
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
              <span>{t('Fast mode')}</span>
              <Tooltip className="fast-swap-help" label={t('Fast mode info')} content={t('When enabled, swaps by input amount let the contract reselect the current best route on-chain. The page still shows an estimated amount and route first, but the executed route may differ and gas may be slightly higher. Swaps by output amount do not use fast mode yet.')}>
                <HelpCircleIcon />
              </Tooltip>
            </h3>
          </div>
          <button
            class={`setting-switch${fastSwapChecked ? ' active' : ''}`}
            type="button"
            role="switch"
            aria-checked={fastSwapChecked}
            aria-label={t('Fast mode')}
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
