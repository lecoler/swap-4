import { formatGwei, parseGwei } from 'viem';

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

const GAS_SPEED_STORAGE_PREFIX = 'momoswap.gasSpeed.v1';

const gasSpeedLabelFallback: Record<GasSpeedKey, string> = {
  default: '默认',
  lowest: '最低',
  standard: '标准',
  fast: '快速',
  instant: '即时',
};

export const fallbackGasSpeedPresets: readonly GasSpeedPreset[] = [
  { key: 'lowest', labelKey: 'settings.gasLowest', gwei: '0.05' },
  { key: 'standard', labelKey: 'settings.gasStandard', gwei: '5' },
  { key: 'fast', labelKey: 'settings.gasFast', gwei: '6' },
  { key: 'instant', labelKey: 'settings.gasInstant', gwei: '7' },
];

// 后续拿到不同链的真实建议值后，只需要在这里按 chainId 覆盖固定档位。
const gasSpeedPresetsByChain: Partial<Record<number, readonly GasSpeedPreset[]>> = {};

function resolveStorage(storage?: GasSpeedStorage): GasSpeedStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

function storageKey(chainId: number): string {
  return `${GAS_SPEED_STORAGE_PREFIX}:${chainId}`;
}

function isGasSpeedKey(value: string | null | undefined): value is GasSpeedKey {
  return value === 'default' || value === 'lowest' || value === 'standard' || value === 'fast' || value === 'instant';
}

function getGasSpeedPresets(chainId: number): readonly GasSpeedPreset[] {
  return gasSpeedPresetsByChain[chainId] ?? fallbackGasSpeedPresets;
}

export function getStoredGasSpeedKey(chainId: number, storage?: Pick<Storage, 'getItem'>): GasSpeedKey {
  const targetStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const stored = targetStorage?.getItem(storageKey(chainId));
  return isGasSpeedKey(stored) ? stored : DEFAULT_GAS_SPEED_KEY;
}

export function storeGasSpeedKey(chainId: number, key: GasSpeedKey, storage?: GasSpeedStorage): void {
  resolveStorage(storage)?.setItem(storageKey(chainId), key);
}

export function getGasSpeedOptions(chainId: number, defaultGasPriceWei?: string): GasSpeedOption[] {
  const defaultOption = {
    key: DEFAULT_GAS_SPEED_KEY,
    labelKey: 'settings.gasDefault',
    gasPriceWei: defaultGasPriceWei,
    valueGwei: defaultGasPriceWei ? formatGwei(BigInt(defaultGasPriceWei)) : undefined,
  };
  const options = [
    defaultOption,
    ...getGasSpeedPresets(chainId).map((preset) => ({
      key: preset.key,
      labelKey: preset.labelKey,
      gasPriceWei: parseGwei(preset.gwei).toString(),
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
