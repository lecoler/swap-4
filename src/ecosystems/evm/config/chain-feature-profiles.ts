import { loadEvmChainRegistration, preloadEvmChainProfileChunk } from './chain-registry';
import type {
  EvmChainRegistration,
  EvmCoreProfile,
  EvmGasProfile,
  EvmHandlerProfile,
  EvmInternalMarketAggregatorProfile,
  EvmLiquidityProfile,
  EvmRouteFiProfile,
  EvmUnifiedSwapProfile,
  EvmTokenProfile,
} from './chain-registration';

export type EvmFeatureProfileKey =
  | 'tokens'
  | 'gas'
  | 'routeFi'
  | 'unified'
  | 'internalMarketAggregator'
  | 'handlerProfile'
  | 'liquidity';

export interface EvmLoadedFeatureProfiles {
  readonly tokens?: EvmTokenProfile;
  readonly gas?: EvmGasProfile;
  readonly routeFi?: EvmRouteFiProfile;
  readonly unified?: EvmUnifiedSwapProfile;
  readonly internalMarketAggregator?: EvmInternalMarketAggregatorProfile;
  readonly handlerProfile?: EvmHandlerProfile;
  readonly liquidity?: EvmLiquidityProfile;
}

const coreProfiles = new Map<number, EvmCoreProfile<number>>();
const featureProfiles = new Map<number, EvmLoadedFeatureProfiles>();
const featureProfilePromises = new Map<string, Promise<void>>();

function installFeatureProfile(
  chainId: number,
  key: EvmFeatureProfileKey,
  profile: EvmLoadedFeatureProfiles[EvmFeatureProfileKey],
): void {
  if (!profile || profile.chainId !== chainId) {
    throw new Error(`Invalid ${key} profile for chain ${chainId}`);
  }
  featureProfiles.set(chainId, { ...featureProfiles.get(chainId), [key]: profile });
}

async function loadFeatureProfile(
  registration: EvmChainRegistration<number>,
  key: EvmFeatureProfileKey,
): Promise<void> {
  const chainId = registration.core.descriptor.chainId;
  const cacheKey = `${chainId}:${key}`;
  let promise = featureProfilePromises.get(cacheKey);
  if (!promise) {
    const loader = registration.loaders[key];
    if (!loader) throw new Error(`Missing ${key} profile loader for chain ${chainId}`);
    promise = loader()
      .then((profile) => installFeatureProfile(chainId, key, profile))
      .catch((error) => {
        featureProfilePromises.delete(cacheKey);
        throw error;
      });
    featureProfilePromises.set(cacheKey, promise);
  }
  await promise;
}

export async function loadEvmChainFeatureProfiles(
  chainId: number,
  keys: readonly EvmFeatureProfileKey[],
): Promise<EvmLoadedFeatureProfiles> {
  const registrationPromise = loadEvmChainRegistration(chainId);
  // Registration 与链级 Profile chunk 独立，必须同步起步，避免高延迟网络上
  // 先等 Registration 再请求同链 Profile 的额外 RTT；实际 Profile 仍由
  // Registration loader 安装并校验，预取失败也不会吞掉正式 loader 错误。
  void preloadEvmChainProfileChunk(chainId).catch(() => undefined);
  const registration = await registrationPromise;
  coreProfiles.set(chainId, registration.core);
  await Promise.all(keys.map((key) => loadFeatureProfile(registration, key)));
  return featureProfiles.get(chainId) ?? {};
}

export function getLoadedEvmCoreProfile(chainId: number): EvmCoreProfile<number> | undefined {
  return coreProfiles.get(chainId);
}

export function getLoadedEvmFeatureProfiles(chainId: number): EvmLoadedFeatureProfiles {
  return featureProfiles.get(chainId) ?? {};
}

export function installEvmChainProfilesForTest(
  registration: EvmChainRegistration<number>,
  profiles: EvmLoadedFeatureProfiles,
): void {
  const chainId = registration.core.descriptor.chainId;
  coreProfiles.set(chainId, registration.core);
  for (const key of Object.keys(profiles) as EvmFeatureProfileKey[]) {
    installFeatureProfile(chainId, key, profiles[key]);
  }
}
