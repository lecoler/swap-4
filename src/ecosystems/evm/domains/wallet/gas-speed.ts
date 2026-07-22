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

const fallbackGasSpeedPresets: readonly GasSpeedPreset[] = [
  { key: 'lowest', labelKey: 'Lowest', gwei: '0.05' },
  { key: 'standard', labelKey: 'Standard', gwei: '5' },
  { key: 'fast', labelKey: 'Fast', gwei: '6' },
  { key: 'instant', labelKey: 'Instant', gwei: '7' },
];

const gasSpeedPresetsByChain: Partial<Record<number, readonly GasSpeedPreset[]>> = {
  8453: [
    { key: 'standard', labelKey: 'Standard', gwei: '0.01' },
    { key: 'fast', labelKey: 'Fast', gwei: '0.1' },
    { key: 'instant', labelKey: 'Instant', gwei: '0.5' },
  ],
};
const GWEI_WEI_SCALE = 1_000_000_000n;

function resolveStorage(storage?: GasSpeedStorage): GasSpeedStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

function isGasSpeedKey(value: string | null | undefined): value is GasSpeedKey {
  return value === 'default' || value === 'lowest' || value === 'standard' || value === 'fast' || value === 'instant';
}

function getGasSpeedPresets(chainId: number): readonly GasSpeedPreset[] {
  return gasSpeedPresetsByChain[chainId] ?? fallbackGasSpeedPresets;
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

function formatWeiToGwei(value: bigint): string {
  const whole = value / GWEI_WEI_SCALE;
  const fraction = value % GWEI_WEI_SCALE;
  if (fraction === 0n) return whole.toString();
  return `${whole}.${fraction.toString().padStart(9, '0').replace(/0+$/, '')}`;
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

export function getGasSpeedOptions(chainId: number, defaultGasPriceWei?: string): GasSpeedOption[] {
  const defaultOption = {
    key: DEFAULT_GAS_SPEED_KEY,
    labelKey: 'Default',
    gasPriceWei: defaultGasPriceWei,
    valueGwei: defaultGasPriceWei ? formatWeiToGwei(BigInt(defaultGasPriceWei)) : undefined,
  };
  const options = [
    defaultOption,
    ...getGasSpeedPresets(chainId).map((preset) => ({
      key: preset.key,
      labelKey: preset.labelKey,
      gasPriceWei: parseGweiToWei(preset.gwei).toString(),
      valueGwei: preset.gwei,
    })),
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
import { readUserPreferences, updateUserPreferences } from '../../../../shared/preferences/user-preferences';
