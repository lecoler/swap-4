import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GAS_SPEED_KEY,
  formatGasSpeedOptionLabel,
  getGasSpeedOptions,
  getStoredGasSpeedKey,
  storeGasSpeedKey,
} from '../../src/ecosystems/evm/domains/wallet/gas-speed';

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

describe('gas speed settings', () => {
  it('builds default and fixed gas speed options', () => {
    const options = getGasSpeedOptions(56, '100000000');

    expect(options.map((option) => option.key)).toEqual(['default', 'lowest', 'standard', 'fast', 'instant']);
    expect(formatGasSpeedOptionLabel(options[0])).toBe('默认 (0.1)');
    expect(formatGasSpeedOptionLabel(options[1])).toBe('最低 (0.05)');
    expect(formatGasSpeedOptionLabel(options[2])).toBe('标准 (5)');
    expect(formatGasSpeedOptionLabel(options[3])).toBe('快速 (6)');
    expect(formatGasSpeedOptionLabel(options[4])).toBe('即时 (7)');
    expect(options[1].gasPriceWei).toBe('50000000');
    expect(options[2].gasPriceWei).toBe('5000000000');
  });

  it('omits the default gas value when node query failed', () => {
    const [defaultOption] = getGasSpeedOptions(56);

    expect(defaultOption.key).toBe(DEFAULT_GAS_SPEED_KEY);
    expect(defaultOption.gasPriceWei).toBeUndefined();
    expect(formatGasSpeedOptionLabel(defaultOption)).toBe('默认');
  });

  it('uses Base presets without the lowest option', () => {
    const options = getGasSpeedOptions(8453, '5000000');

    expect(options.map((option) => option.key)).toEqual(['default', 'standard', 'fast', 'instant']);
    expect(options.map((option) => option.valueGwei)).toEqual(['0.005', '0.01', '0.1', '0.5']);
    expect(options.map((option) => option.gasPriceWei)).toEqual([
      '5000000',
      '10000000',
      '100000000',
      '500000000',
    ]);
  });

  it('stores gas speed selection per chain', () => {
    const storage = memoryStorage();

    storeGasSpeedKey(56, 'fast', storage);
    storeGasSpeedKey(1, 'lowest', storage);

    expect(getStoredGasSpeedKey(56, storage)).toBe('fast');
    expect(getStoredGasSpeedKey(1, storage)).toBe(DEFAULT_GAS_SPEED_KEY);
  });

  it('falls back to default for invalid stored values', () => {
    const storage = memoryStorage();
    storage.setItem('w.gasSpeed.v1:56', 'turbo');

    expect(getStoredGasSpeedKey(56, storage)).toBe(DEFAULT_GAS_SPEED_KEY);
  });

  it('falls back when a stored gas speed is not available on Base', () => {
    const storage = memoryStorage();
    storeGasSpeedKey(8453, 'lowest', storage);

    expect(getStoredGasSpeedKey(8453, storage)).toBe(DEFAULT_GAS_SPEED_KEY);
  });
});
