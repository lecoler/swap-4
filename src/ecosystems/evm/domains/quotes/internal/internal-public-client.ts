import { createPublicReadClient } from '../../rpc/public-read-client';

export function createInternalPublicClient(chainId: number) {
  return createPublicReadClient(chainId);
}
