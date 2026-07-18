import { type GasSpeedKey, getGasSpeedOptions } from './gas-speed';

export interface GasSpeedSelection {
  chainId: number;
  selectedGasSpeed: GasSpeedKey;
  defaultGasPriceWei?: string;
}

export interface GasSpeedOverrides {
  gasPrice?: string;
}

interface FeeFields {
  gasPrice?: string;
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
}

export function resolveGasSpeedOverrides(selection: GasSpeedSelection): GasSpeedOverrides {
  if (selection.selectedGasSpeed === 'default') {
    // 默认 gas 查询失败时返回空对象，交易层不主动传 gas 参数，交给钱包/RPC 估算。
    return selection.defaultGasPriceWei ? { gasPrice: selection.defaultGasPriceWei } : {};
  }
  const option = getGasSpeedOptions(selection.chainId).find((item) => item.key === selection.selectedGasSpeed);
  return option?.gasPriceWei ? { gasPrice: option.gasPriceWei } : {};
}

export function resolveGasPriceWei(selection: GasSpeedSelection): string | undefined {
  return resolveGasSpeedOverrides(selection).gasPrice;
}

export function applyGasOverridesToTx<T extends FeeFields>(tx: T, overrides: GasSpeedOverrides): T {
  if (!overrides.gasPrice) return tx;
  const { maxFeePerGas, maxPriorityFeePerGas, ...rest } = tx;
  void maxFeePerGas;
  void maxPriorityFeePerGas;
  return {
    ...rest,
    gasPrice: overrides.gasPrice,
  } as T;
}
