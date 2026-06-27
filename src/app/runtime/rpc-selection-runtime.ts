import { startRpcSelection } from '../../domains/rpc/rpc-selector';

export function startAppRpcSelection(input: { chainId: number }): ReturnType<typeof startRpcSelection> {
  return startRpcSelection(input);
}
