export {
  PGP_BTCD_ADDRESS,
  PGP_FIST_ADDRESS,
  PGP_MULTICALL3_ADDRESS,
  PGP_WPGA_ADDRESS,
} from '../../chain-addresses';

export const PGP_CHAIN_ID = 860621;

// User-provided closed-source RouteFi deployment with runtime pinned by the plan.
// Explorer source: https://pgp.elastos.io/address/0x432A4BA28D7330317423A7F6f908557b6cFFDF1b
export const PGP_ROUTEFI_QUOTE_ENGINE_ADDRESS =
  '0x432A4BA28D7330317423A7F6f908557b6cFFDF1b';
// User-confirmed SwapExecutor and ERC-20 approval spender.
// Explorer source: https://pgp.elastos.io/address/0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e
export const PGP_ROUTEFI_SWAP_EXECUTOR_ADDRESS =
  '0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e';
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
