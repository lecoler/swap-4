export const addr = (n) => `0x${n.toString(16).padStart(40, '0')}`;
export const token = (n) => ({ address: addr(n), decimals: 18, symbol: 'DROP_SYMBOL' });
export const pancakeInput = { chainId: 56, addressA: addr(0), addressB: addr(2) };
export const pancakeQuery = (extra = {}) => new URLSearchParams({ ...pancakeInput, ...extra });
export function pancakeFixture(chainId = 56) {
  const reserve0 = { currency: token(1), value: '123456789012345678901234567890' };
  const reserve1 = { currency: token(2), value: '0' };
  const cl = { type: 3, chainId, id: `0x${'a'.repeat(64)}`, poolManager: addr(10),
    currency0: token(0), currency1: token(2), hooks: addr(3), hooksRegistrationBitmap: '0x00c2',
    fee: 0, dynamic: true, protocolFee: 0, tickSpacing: 50, liquidity: '123456789012345678901',
    sqrtRatioX96: '79228162514264337593543950336', tick: 0, ticks: [{ index: 0, liquidityNet: '1' }] };
  return { lastUpdated: 1791870452391, data: [
    { type: 0, address: addr(11), reserve0, reserve1 },
    { type: 1, address: addr(12), token0: token(1), token1: token(2), reserve0, reserve1,
      fee: 1234, liquidity: '0', sqrtRatioX96: '79228162514264337593543950336', tick: -1,
      ticks: [{ index: 1, liquidityGross: '1', liquidityNet: '-1' }] },
    cl,
    // Matches the live Base BIN serialization: optional hooks/bitmap/reserve0/1 absent.
    { type: 4, chainId, id: `0x${'b'.repeat(64)}`, poolManager: addr(20), currency0: token(0), currency1: token(2),
      fee: 201, dynamic: false, protocolFee: 401506, binStep: 10, activeId: 8369064,
      reserveOfBin: { 8369064: { reserveX: '11944520210321', reserveY: '1' },
        8369065: { reserveX: '11932067683560', reserveY: '0' } } },
  ] };
}
