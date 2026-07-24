import { getLoadedEvmFeatureProfiles } from '../../config/chain-feature-profiles';
import { readUserPreferences, updateUserPreferences } from '../../../../shared/preferences/user-preferences';

export type GasSpeedKey = 'default' | 'lowest' | 'standard' | 'fast' | 'instant';

export type FixedGasSpeedKey = Exclude<GasSpeedKey, 'default'>;

export interface GasSpeedPreset {
  key: FixedGasSpeedKey;
  labelKey: string;
  gwei: string;
}

export interface GasSpeedOption {
  key: GasSpeedKey;
  labelKey: string;
  label: string;
  gasPriceWei?: string;
  valueGwei?: string;
  disabled?: boolean;
  unavailableReason?: 'minimum-loading' | 'below-minimum';
}

type GasSpeedOptionInput = Omit<GasSpeedOption, 'label'>;

type GasSpeedStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const DEFAULT_GAS_SPEED_KEY: GasSpeedKey = 'default';

const gasSpeedLabelFallback: Record<GasSpeedKey, string> = {
  default: '默认',
  lowest: '最低',
  standard: '标准',
  fast: '快速',
  instant: '即时',
};

const GWEI_WEI_SCALE = 1_000_000_000n;
const DEFAULT_GAS_DISPLAY_SCALE = 1_000_000n;
const DEFAULT_GAS_DISPLAY_FRACTION = 1_000n;

function resolveStorage(storage?: GasSpeedStorage): GasSpeedStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

function isGasSpeedKey(value: string | null | undefined): value is GasSpeedKey {
  return value === 'default' || value === 'lowest' || value === 'standard' || value === 'fast' || value === 'instant';
}

function getGasSpeedPresets(chainId: number): readonly GasSpeedPreset[] {
  return getLoadedEvmFeatureProfiles(chainId).gas?.presets ?? [];
}

function isGasSpeedAvailable(chainId: number, key: GasSpeedKey): boolean {
  return key === DEFAULT_GAS_SPEED_KEY || getGasSpeedPresets(chainId).some((preset) => preset.key === key);
}

function parseGweiToWei(value: string): bigint {
  const normalized = value.trim();
  if (!/^\d+(?:\.\d{1,9})?$/.test(normalized)) {
    throw new Error(`Invalid GWEI value: ${value}`);
  }
  const [whole, fraction = ''] = normalized.split('.');
  return BigInt(whole) * GWEI_WEI_SCALE + BigInt(fraction.padEnd(9, '0'));
}

function formatDefaultGasPriceGwei(value: bigint): string {
  const roundedMilliGwei = (value + DEFAULT_GAS_DISPLAY_SCALE / 2n) / DEFAULT_GAS_DISPLAY_SCALE;
  const whole = roundedMilliGwei / DEFAULT_GAS_DISPLAY_FRACTION;
  const fraction = roundedMilliGwei % DEFAULT_GAS_DISPLAY_FRACTION;
  if (fraction === 0n) return whole.toString();
  return `${whole}.${fraction.toString().padStart(3, '0').replace(/0+$/, '')}`;
}

export function getStoredGasSpeedKey(chainId: number, storage?: Pick<Storage, 'getItem'>): GasSpeedKey {
  const targetStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const stored = readUserPreferences(targetStorage).chainSettings[String(chainId)]?.gasSpeed;
  return isGasSpeedKey(stored) && isGasSpeedAvailable(chainId, stored) ? stored : DEFAULT_GAS_SPEED_KEY;
}

export function storeGasSpeedKey(chainId: number, key: GasSpeedKey, storage?: GasSpeedStorage): void {
  updateUserPreferences((preferences) => {
    preferences.chainSettings[String(chainId)] = { gasSpeed: key };
  }, resolveStorage(storage));
}

export function getGasSpeedOptions(
  chainId: number,
  defaultGasPriceWei?: string,
  minimumGasPriceWei?: string,
): GasSpeedOption[] {
  const requiresMinimum = getLoadedEvmFeatureProfiles(chainId).gas?.fixedPriceMinimum
    === 'latest-block-base-fee';
  const defaultOption = {
    key: DEFAULT_GAS_SPEED_KEY,
    labelKey: 'Default',
    gasPriceWei: defaultGasPriceWei,
    valueGwei: defaultGasPriceWei ? formatDefaultGasPriceGwei(BigInt(defaultGasPriceWei)) : undefined,
  };
  const options = [
    defaultOption,
    ...getGasSpeedPresets(chainId).map((preset) => {
      const gasPriceWei = parseGweiToWei(preset.gwei).toString();
      const unavailableReason = requiresMinimum
        ? minimumGasPriceWei === undefined
          ? 'minimum-loading'
          : BigInt(gasPriceWei) < BigInt(minimumGasPriceWei)
            ? 'below-minimum'
            : undefined
        : undefined;
      return {
        key: preset.key,
        labelKey: preset.labelKey,
        gasPriceWei,
        valueGwei: preset.gwei,
        disabled: Boolean(unavailableReason),
        unavailableReason,
      };
    }),
  ];
  return options.map((option) => ({ ...option, label: formatGasSpeedOptionLabel(option) }));
}

export function formatGasSpeedOptionLabel(
  option: GasSpeedOptionInput,
  translate: (key: string) => string = (key) => gasSpeedLabelFallback[option.key] ?? key,
): string {
  const label = translate(option.labelKey);
  return option.valueGwei ? `${label} (${option.valueGwei})` : label;
}
