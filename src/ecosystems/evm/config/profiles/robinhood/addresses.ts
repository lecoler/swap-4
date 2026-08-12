export const ROBINHOOD_CHAIN_ID = 4663 as const;

export {
  ROBINHOOD_USDG_ADDRESS,
  ROBINHOOD_WETH_ADDRESS,
} from '../../chain-addresses';

// User-provided RouteFi deployment, verified on Robinhood Blockscout:
// https://robinhoodchain.blockscout.com/address/0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433
export const ROBINHOOD_ROUTEFI_QUOTE_ENGINE_ADDRESS =
  '0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433' as const;
// User-provided RouteFi deployment and the only RouteFi approval spender:
// https://robinhoodchain.blockscout.com/address/0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f
export const ROBINHOOD_ROUTEFI_SWAP_EXECUTOR_ADDRESS =
  '0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f' as const;

// User-confirmed Handler Price V2 deployment, verified by receipt, runtime
// fingerprint, owner, empty proxy slots, funded balance and Blockscout:
// https://robinhoodchain.blockscout.com/address/0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1
export const ROBINHOOD_HANDLER_ADDRESS =
  '0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1' as const;

// Official Uniswap V2 Robinhood deployment:
// https://developers.uniswap.org/docs/protocols/v2/deployments
export const ROBINHOOD_UNISWAP_V2_FACTORY_ADDRESS =
  '0x8bcEaA40B9AcdfAedF85AdF4FF01F5Ad6517937f' as const;
export const ROBINHOOD_UNISWAP_V2_ROUTER_ADDRESS =
  '0x89e5DB8B5aA49aA85AC63f691524311AEB649eba' as const;

// Official Uniswap V3 Robinhood deployment:
// https://developers.uniswap.org/docs/protocols/v3/deployments/v3-robinhood-chain-deployments
export const ROBINHOOD_UNISWAP_V3_FACTORY_ADDRESS =
  '0x1f7d7550B1b028f7571E69A784071F0205FD2EfA' as const;
export const ROBINHOOD_UNISWAP_V3_ROUTER_ADDRESS =
  '0xCaf681a66D020601342297493863E78C959E5cb2' as const;
export const ROBINHOOD_UNISWAP_V3_POSITION_MANAGER_ADDRESS =
  '0x73991a25C818Bf1f1128dEAaB1492D45638DE0D3' as const;
