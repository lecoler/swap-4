import { Connection } from '@solana/web3.js';
import { SOLANA_RPC_URL } from './config';

export function createSolanaConnection(endpoint = SOLANA_RPC_URL): Connection {
  return new Connection(endpoint, 'confirmed');
}
