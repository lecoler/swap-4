import { decodeFunctionData } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  buildPermit2AllowanceArgs,
  buildPermit2ApproveCalldata,
  buildPermit2PermitCalldata,
  buildPermit2TypedData,
  MAX_PERMIT2_AMOUNT,
  MAX_PERMIT2_EXPIRATION,
  permit2Abi,
} from '../liquidity/adapters/v4/v4-permit2';

const owner = '0x1111111111111111111111111111111111111111' as const;
const token = '0x2222222222222222222222222222222222222222' as const;
const spender = '0x3333333333333333333333333333333333333333' as const;
const permit2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3' as const;

describe('V4 Permit2 helpers', () => {
  it('builds allowance read arguments in Permit2 order', () => {
    expect(buildPermit2AllowanceArgs(owner, token, spender)).toEqual([owner, token, spender]);
  });

  it('builds Permit2 approve calldata with max defaults', () => {
    const calldata = buildPermit2ApproveCalldata(token, spender);

    expect(decodeFunctionData({ abi: permit2Abi, data: calldata })).toEqual({
      functionName: 'approve',
      args: [token, spender, MAX_PERMIT2_AMOUNT, MAX_PERMIT2_EXPIRATION],
    });
  });

  it('builds Permit2 permit calldata', () => {
    const permit = {
      details: {
        token,
        amount: 123n,
        expiration: 456,
        nonce: 7,
      },
      spender,
      sigDeadline: 999n,
    };
    const calldata = buildPermit2PermitCalldata(owner, permit, '0x1234');

    expect(decodeFunctionData({ abi: permit2Abi, data: calldata })).toEqual({
      functionName: 'permit',
      args: [
        owner,
        {
          ...permit,
          details: {
            ...permit.details,
            expiration: permit.details.expiration,
            nonce: permit.details.nonce,
          },
        },
        '0x1234',
      ],
    });
  });

  it('builds Permit2 EIP-712 typed data', () => {
    const permit = {
      details: {
        token,
        amount: 123n,
        expiration: 456,
        nonce: 7,
      },
      spender,
      sigDeadline: 999n,
    };

    expect(buildPermit2TypedData({ chainId: 56, permit2Address: permit2, permit })).toMatchObject({
      domain: {
        name: 'Permit2',
        chainId: 56,
        verifyingContract: permit2,
      },
      primaryType: 'PermitSingle',
      message: permit,
    });
  });
});
