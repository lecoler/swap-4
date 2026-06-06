import { encodeFunctionData } from 'viem';

export const MAX_PERMIT2_AMOUNT = (1n << 160n) - 1n;
export const MAX_PERMIT2_EXPIRATION = 2 ** 48 - 1;
export const MAX_PERMIT2_SIG_DEADLINE = (1n << 256n) - 1n;

export const permit2Abi = [
  {
    type: 'function',
    name: 'allowance',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'token', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [
      { name: 'amount', type: 'uint160' },
      { name: 'expiration', type: 'uint48' },
      { name: 'nonce', type: 'uint48' },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'approve',
    inputs: [
      { name: 'token', type: 'address' },
      { name: 'spender', type: 'address' },
      { name: 'amount', type: 'uint160' },
      { name: 'expiration', type: 'uint48' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'permit',
    inputs: [
      { name: 'owner', type: 'address' },
      {
        name: 'permitSingle',
        type: 'tuple',
        components: [
          {
            name: 'details',
            type: 'tuple',
            components: [
              { name: 'token', type: 'address' },
              { name: 'amount', type: 'uint160' },
              { name: 'expiration', type: 'uint48' },
              { name: 'nonce', type: 'uint48' },
            ],
          },
          { name: 'spender', type: 'address' },
          { name: 'sigDeadline', type: 'uint256' },
        ],
      },
      { name: 'signature', type: 'bytes' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
] as const;

export interface Permit2PermitDetails {
  token: `0x${string}`;
  amount: bigint;
  expiration: number;
  nonce: number;
}

export interface Permit2PermitSingle {
  details: Permit2PermitDetails;
  spender: `0x${string}`;
  sigDeadline: bigint;
}

export interface BuildPermit2TypedDataInput {
  chainId: number;
  permit2Address: `0x${string}`;
  permit: Permit2PermitSingle;
}

export function buildPermit2AllowanceArgs(
  owner: `0x${string}`,
  token: `0x${string}`,
  spender: `0x${string}`,
): readonly [`0x${string}`, `0x${string}`, `0x${string}`] {
  return [owner, token, spender] as const;
}

export function buildPermit2ApproveCalldata(
  token: `0x${string}`,
  spender: `0x${string}`,
  amount: bigint = MAX_PERMIT2_AMOUNT,
  expiration: number = MAX_PERMIT2_EXPIRATION,
): `0x${string}` {
  return encodeFunctionData({
    abi: permit2Abi,
    functionName: 'approve',
    args: [token, spender, amount, expiration],
  });
}

export function buildPermit2PermitCalldata(
  owner: `0x${string}`,
  permit: Permit2PermitSingle,
  signature: `0x${string}`,
): `0x${string}` {
  return encodeFunctionData({
    abi: permit2Abi,
    functionName: 'permit',
    args: [owner, permit, signature],
  });
}

export function buildPermit2TypedData(input: BuildPermit2TypedDataInput) {
  // Permit2 使用 EIP-712 签名授权具体 spender，PositionManager 后续用该签名拉取用户代币。
  return {
    domain: {
      name: 'Permit2',
      chainId: input.chainId,
      verifyingContract: input.permit2Address,
    },
    primaryType: 'PermitSingle' as const,
    types: {
      PermitSingle: [
        { name: 'details', type: 'PermitDetails' },
        { name: 'spender', type: 'address' },
        { name: 'sigDeadline', type: 'uint256' },
      ],
      PermitDetails: [
        { name: 'token', type: 'address' },
        { name: 'amount', type: 'uint160' },
        { name: 'expiration', type: 'uint48' },
        { name: 'nonce', type: 'uint48' },
      ],
    },
    message: input.permit,
  };
}
