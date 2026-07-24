import type { EvmLiquidityProfile } from '../../chain-registration';
import {
  X_LAYER_CHAIN_ID,
  X_LAYER_DYORSWAP_V2_FACTORY_ADDRESS,
  X_LAYER_DYORSWAP_V2_ROUTER_ADDRESS,
  X_LAYER_OKIE_V2_FACTORY_ADDRESS,
  X_LAYER_OKIE_V2_ROUTER_ADDRESS,
  X_LAYER_POTATOSWAP_V2_FACTORY_ADDRESS,
  X_LAYER_POTATOSWAP_V2_ROUTER_ADDRESS,
  X_LAYER_UNISWAP_V2_FACTORY_ADDRESS,
  X_LAYER_UNISWAP_V2_ROUTER_ADDRESS,
  X_LAYER_WOKB_ADDRESS,
  X_LAYER_XLS_V2_FACTORY_ADDRESS,
  X_LAYER_XLS_V2_ROUTER_ADDRESS,
} from './addresses';

export const X_LAYER_LIQUIDITY_PROFILE = {
  chainId: X_LAYER_CHAIN_ID,
  estimateContractGasBeforeSubmit: true,
  dexConfigs: [
    {
      dexType: 'uniswap-v2',
      chainId: X_LAYER_CHAIN_ID,
      label: 'Uniswap V2',
      enabled: true,
      factory: X_LAYER_UNISWAP_V2_FACTORY_ADDRESS,
      router: X_LAYER_UNISWAP_V2_ROUTER_ADDRESS,
      wrappedNative: X_LAYER_WOKB_ADDRESS,
      swapFeeBps: 30,
      sourceUrl:
        'https://www.oklink.com/x-layer/evm/address/0x182a927119d56008d921126764bf884221b10f59',
      verifiedAt: '2026-07-25',
    },
    {
      dexType: 'potatoswap-v2',
      chainId: X_LAYER_CHAIN_ID,
      label: 'PotatoSwap V2',
      enabled: true,
      factory: X_LAYER_POTATOSWAP_V2_FACTORY_ADDRESS,
      router: X_LAYER_POTATOSWAP_V2_ROUTER_ADDRESS,
      wrappedNative: X_LAYER_WOKB_ADDRESS,
      swapFeeBps: 25,
      sourceUrl:
        'https://www.oklink.com/x-layer/evm/address/0xefeec38b53895d8228e2d63ae6e467c0ad6cd629',
      verifiedAt: '2026-07-25',
    },
    {
      dexType: 'dyorswap-v2',
      chainId: X_LAYER_CHAIN_ID,
      label: 'DYORSwap V2',
      enabled: true,
      factory: X_LAYER_DYORSWAP_V2_FACTORY_ADDRESS,
      router: X_LAYER_DYORSWAP_V2_ROUTER_ADDRESS,
      wrappedNative: X_LAYER_WOKB_ADDRESS,
      swapFeeBps: 30,
      sourceUrl:
        'https://www.oklink.com/x-layer/evm/address/0x7ccc1e278aca552a1280af2fd44920c645caad35',
      verifiedAt: '2026-07-25',
    },
    {
      dexType: 'xls-v2',
      chainId: X_LAYER_CHAIN_ID,
      label: 'XLS V2',
      enabled: true,
      factory: X_LAYER_XLS_V2_FACTORY_ADDRESS,
      router: X_LAYER_XLS_V2_ROUTER_ADDRESS,
      wrappedNative: X_LAYER_WOKB_ADDRESS,
      swapFeeBps: 25,
      sourceUrl:
        'https://www.oklink.com/x-layer/evm/address/0x8c3ceabebc63294704eca5e6db025c7495a3fac1',
      verifiedAt: '2026-07-25',
    },
    {
      dexType: 'okie-v2',
      chainId: X_LAYER_CHAIN_ID,
      label: 'OKIE V2',
      enabled: true,
      factory: X_LAYER_OKIE_V2_FACTORY_ADDRESS,
      router: X_LAYER_OKIE_V2_ROUTER_ADDRESS,
      wrappedNative: X_LAYER_WOKB_ADDRESS,
      swapFeeBps: 25,
      sourceUrl:
        'https://www.oklink.com/x-layer/evm/address/0x5b378bf43f63d6bd1623d28d984549240eb7422e',
      verifiedAt: '2026-07-25',
    },
  ],
} as const satisfies EvmLiquidityProfile<typeof X_LAYER_CHAIN_ID>;
