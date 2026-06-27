import { BSC_HANDLER_CHAIN_ID, isHandlerSupportedChain } from './handler-config';
import { createPublicReadClient } from '../rpc/public-read-client';

export function createHandlerPublicClient(chainId = BSC_HANDLER_CHAIN_ID) {
  if (!isHandlerSupportedChain(chainId)) {
    throw new Error(`Handler is not configured for chain ${chainId}`);
  }

  return createPublicReadClient(chainId);
}
