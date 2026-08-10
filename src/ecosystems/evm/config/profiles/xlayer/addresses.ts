export const X_LAYER_CHAIN_ID = 196 as const;

export {
  X_LAYER_USDC_ADDRESS,
  X_LAYER_USDT0_ADDRESS,
  X_LAYER_USDT_ADDRESS,
  X_LAYER_WETH_ADDRESS,
  X_LAYER_WOKB_ADDRESS,
} from '../../chain-addresses';
// User-provided RouteFi QuoteEngine. Verified on X Layer chain 196 through
// https://web3.okx.com/zh-hans/explorer/x-layer/evm/address/0xbbFD4A75e1248618aA80005C901dbA91C02f4354
// and X Layer/OKX RPC endpoints near block 67598767: 13,777-byte runtime,
// empty EIP-1967 proxy slots, Exact Input/Output and route hashing all passed.
export const X_LAYER_ROUTEFI_QUOTE_ENGINE_ADDRESS =
  '0xbbFD4A75e1248618aA80005C901dbA91C02f4354' as const;
export const X_LAYER_ROUTEFI_SWAP_EXECUTOR_ADDRESS =
  '0xADf8b491D43E0Fce4596927427c51d263D4B61cb' as const;
// Verified on X Layer:
// https://web3.okx.com/zh-hans/explorer/x-layer/evm/address/0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17
export const X_LAYER_HANDLER_ADDRESS =
  '0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17' as const;
export const X_LAYER_POTATOSWAP_VENUE_KEY =
  '0xe1fff7275702fb7bdb38dec4d3e55fae9e8bcc7a7f1da9e828819f75bee600cb' as const;
// Verified from the X Layer QuoteEngine route at block 66190226:
// the returned pool factory matches X_LAYER_DYORSWAP_V2_FACTORY_ADDRESS.
export const X_LAYER_DYORSWAP_VENUE_KEY =
  '0x4d54bdd82a67337865f543b126a788ce9b0fdfc11131e8a56134692fda52f854' as const;
export const X_LAYER_QUICKSWAP_VENUE_KEY =
  '0xad0169d2ea53723b98b9d3998b523211cae89c519e3f0fc844f90e906f457b99' as const;
// Verified from the X Layer QuoteEngine UNISWAP_V3 route at block 67430000.
export const X_LAYER_UNISWAP_V3_VENUE_KEY =
  '0x3e1ba2b70880de8835e37b2821b3ca56e07c15ae583bf7dfa6888e3bd39bb5ca' as const;

// Official Uniswap V3 X Layer deployment:
// https://developers.uniswap.org/docs/protocols/v3/deployments/v3-xlayer-deployments
export const X_LAYER_UNISWAP_V3_FACTORY_ADDRESS =
  '0x4B2ab38DBF28D31D467aA8993f6c2585981D6804' as const;
export const X_LAYER_UNISWAP_V3_ROUTER_ADDRESS =
  '0x4f0C28f5926AFDA16bf2506D5D9e57Ea190f9bcA' as const;
export const X_LAYER_UNISWAP_V3_QUOTER_ADDRESS =
  '0xD1b797D92d87B688193A2B976eFc8D577D204343' as const;
export const X_LAYER_UNISWAP_V3_POSITION_MANAGER_ADDRESS =
  '0x315e413A11AB0df498eF83873012430ca36638Ae' as const;

// RouteFi-specific adapter supplied for the official X Layer Uniswap V3 deployment
// and verified from both Exact Input and Exact Output routes at block 67430000:
// https://www.oklink.com/x-layer/address/0x9e097dCE445dA9F267993789252Df48cfBffADc6
export const X_LAYER_UNISWAP_V3_ADAPTER_ADDRESS =
  '0x9e097dCE445dA9F267993789252Df48cfBffADc6' as const;

export const X_LAYER_UNISWAP_V2_FACTORY_ADDRESS =
  '0xDf38F24fE153761634Be942F9d859f3DBA857E95' as const;
export const X_LAYER_UNISWAP_V2_ROUTER_ADDRESS =
  '0x182a927119D56008d921126764bF884221b10f59' as const;

export const X_LAYER_POTATOSWAP_V2_FACTORY_ADDRESS =
  '0x630DB8E822805c82Ca40a54daE02dd5aC31f7fcF' as const;
export const X_LAYER_POTATOSWAP_V2_ROUTER_ADDRESS =
  '0xEFeeC38B53895D8228e2D63AE6e467C0AD6cd629' as const;

export const X_LAYER_DYORSWAP_V2_FACTORY_ADDRESS =
  '0x2CcaDb1e437AA9cDc741574bDa154686B1F04C09' as const;
export const X_LAYER_DYORSWAP_V2_ROUTER_ADDRESS =
  '0x7cCc1e278aCA552a1280af2fd44920C645caad35' as const;

export const X_LAYER_XLS_V2_FACTORY_ADDRESS =
  '0x717Ab5dE152bcB2F42BA10a6a087373db1A79F84' as const;
export const X_LAYER_XLS_V2_ROUTER_ADDRESS =
  '0x8c3ceaBeBc63294704Eca5E6Db025C7495A3Fac1' as const;

export const X_LAYER_OKIE_V2_FACTORY_ADDRESS =
  '0xF1cBfB1b12408dEDbA6Dcd7BB57730bAef6584fB' as const;
export const X_LAYER_OKIE_V2_ROUTER_ADDRESS =
  '0x5B378bF43f63D6Bd1623D28d984549240EB7422e' as const;
