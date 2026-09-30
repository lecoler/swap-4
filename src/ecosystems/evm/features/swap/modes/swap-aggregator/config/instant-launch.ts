import type { InstantSource } from '../instant-launch-evidence';
// Official append-only registry: github.com/Uniswap/sdks/.../liquidity-launcher-sdk/src/addresses.ts
// Zero is a conservative search floor, not an asserted deployment block.
export const ROBINHOOD_INSTANT_SOURCES:readonly InstantSource[] = [
  ['0x23f8209572b4a1c2ad88a42749e830791fb027f1', 25], ['0xad44d55e7f8337c3ce113fbb591486e85be104b2', 25],
  ['0x7c48dde3b447381f4d986334679b3afc7f2d35c2', 25], ['0xc9566675b1ea42861546f3c5b74ace2c79c49572', 25],
  ['0x60d73b21cdf2ea846ab3d58699bbbb8f29d72491', 60], ['0xfce92c70f1fc017b72f6dd7a00d9e38725c7fbd1', 60],
  ['0xce57498d3474dcc244dfb6710ffbe6d4441cd2b2', 60], ['0x583a7903152b95831e82fff534448dee081754ec', 60],
  ['0x9f67b864b565966dfcc2e0c6ba2483b2d5ff4b00', 60], ['0x16b63f1c8415fd68591c31fb3c6796a333dd640c', 60],
  ['0x3f556b542105d5efbbefe7c766a4919c76b960fb', 60], ['0x36bdb859518c89f764337cd5c24762d2aa650f3c', 60],
].map(([strategy, tickSpacing]) => ({ strategy: strategy as `0x${string}`, tickSpacing: Number(tickSpacing), manager: '0x8366a39cc670b4001a1121b8f6a443a643e40951', fromBlock: 0n }));
