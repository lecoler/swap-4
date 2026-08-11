export {
  PGP_BTCD_ADDRESS,
  PGP_FIST_ADDRESS,
  PGP_MULTICALL3_ADDRESS,
  PGP_WPGA_ADDRESS,
} from '../../chain-addresses';

export const PGP_CHAIN_ID = 860621;

// User-provided and user-verified RouteFi deployment. Per the migration request,
// this replacement is intentionally not re-verified onchain in this repository.
export const PGP_ROUTEFI_QUOTE_ENGINE_ADDRESS =
  '0x297322d895026FAEf94f3C0d2581685cBA470a8A';
// SwapExecutor is also the ERC-20 approval spender.
export const PGP_ROUTEFI_SWAP_EXECUTOR_ADDRESS =
  '0x4e5F22A5f904DA446113D6F489169fc488F523D4';
// Verified PGPSwap V2 deployment.
// Explorer source: https://pgp.elastos.io/address/0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681
export const PGP_V2_FACTORY_ADDRESS = '0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681';
// Explorer source: https://pgp.elastos.io/address/0x3F67bDFB5003723e70bf18C7F6239814a2437bA8
export const PGP_V2_ROUTER_ADDRESS = '0x3F67bDFB5003723e70bf18C7F6239814a2437bA8';
// Factory getPair(WPGA, FIST) verification target; never used for local pair derivation.
// Explorer source: https://pgp.elastos.io/address/0x9e30E95C73df41d26a21609bbfD387A7b84759Cc
export const PGP_WPGA_FIST_PAIR_ADDRESS =
  '0x9e30E95C73df41d26a21609bbfD387A7b84759Cc';
// Funded production Handler verified against local creation/runtime and three PGP RPCs.
// Explorer source: https://pgp.elastos.io/address/0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17
export const PGP_HANDLER_ADDRESS = '0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17';
