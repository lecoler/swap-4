import { useEffect, useMemo, useState } from 'preact/hooks';
import { getPoolAsset } from '../../assets/pool-asset-manifest';
import { getLiquidityDexConfigs } from './config/dex-config';
import { getDexVersionLabel, getFeeTierValue } from './liquidity-page-helpers';
import type { LiquidityDexType } from './types';

export function useLiquidityDexSelection(chainId: number) {
  const dexConfigs = useMemo(() => getLiquidityDexConfigs(chainId), [chainId]);
  const firstEnabled = dexConfigs.find((config) => config.enabled);
  const [dexType, setDexType] = useState<LiquidityDexType | ''>(() => firstEnabled?.dexType ?? '');
  const [feeTier, setFeeTier] = useState<string>(() => firstEnabled?.feeTiers?.[0] ? getFeeTierValue(firstEnabled.feeTiers[0]) : '');
  const selectedConfig = dexConfigs.find((config) => config.dexType === dexType);
  const dexOptions = dexConfigs.filter((config) => config.enabled).map((config) => {
    const asset = getPoolAsset(config.label);
    return {
      value: config.dexType,
      label: getDexVersionLabel(config.dexType),
      ariaLabel: config.label,
      iconAlt: asset?.label,
      iconSrc: asset?.src,
    };
  });
  const feeOptions = selectedConfig?.feeTiers?.map((tier) => ({
    value: getFeeTierValue(tier),
    label: tier.label,
  })) ?? [];
  const selectedDexOption = dexOptions.find((option) => option.value === dexType);
  const selectedFeeTier = selectedConfig?.feeTiers?.find((tier) => getFeeTierValue(tier) === feeTier);

  useEffect(() => {
    const nextFirstEnabled = dexConfigs.find((config) => config.enabled);
    if (!dexType || !dexConfigs.some((config) => config.dexType === dexType && config.enabled)) {
      setDexType(nextFirstEnabled?.dexType ?? '');
    }
  }, [dexConfigs, dexType]);

  useEffect(() => {
    setFeeTier(selectedConfig?.feeTiers?.[0] ? getFeeTierValue(selectedConfig.feeTiers[0]) : '');
  }, [selectedConfig]);

  return {
    dexConfigs,
    dexType,
    setDexType,
    feeTier,
    setFeeTier,
    selectedConfig,
    dexOptions,
    feeOptions,
    selectedDexOption,
    selectedFeeTier,
  };
}
