import type { AssetInfo } from '../../../shared/assets/asset-manifest';

const poolAssets: Record<string, AssetInfo> = {
  metric: { label: 'Metric', src: '/assets/pools/metric.webp' },
  pancakev2: { label: 'PancakeSwap V2', src: '/assets/pools/pancakev2.webp' },
  pancakev3: { label: 'PancakeSwap V3', src: '/assets/pools/pancakev3.webp' },
  pancakeInfinity: { label: 'Pancake Infinity CL', src: '/assets/pools/pancake-infinity.webp' },
  uniswapv2: { label: 'Uniswap V2', src: '/assets/pools/uniswapv2.webp' },
  uniswapv3: { label: 'Uniswap V3', src: '/assets/pools/uniswapv3.webp' },
  uniswapv4: { label: 'Uniswap V4', src: '/assets/pools/uniswapv4.webp' },
  fstswap: { label: 'FSTSwap', src: '/assets/pools/fstswap.webp' },
  openfour: { label: 'OpenFour', src: '/assets/pools/fourmemev2.webp' },
  cubepeg: { label: 'Cubepeg', src: '/assets/pools/cubepeg.webp' },
  goplusCreatorIncentives: { label: 'Goplus Creator Incentives', src: '/assets/pools/goplus-creator-incentives.webp' },
  goplusSkillRoyalty: { label: 'Goplus SkillRoyalty', src: '/assets/pools/goplus-skill-royalty.webp' },
  likwidDex: { label: 'Likwid Dex', src: '/assets/pools/likwid-dex.webp' },
  fourmeme: { label: 'FourMeme', src: '/assets/pools/fourmemev2.webp' },
  flap: { label: 'Flap', src: '/assets/pools/flap.png' },
  flapRobinhood: { label: 'Flap（Robinhood）', src: '/assets/pools/flap-robinhood.webp' },
  flapTax: { label: 'Flap Tax', src: '/assets/pools/flap-tax.webp' },
  ponsv1: { label: 'Pons V1', src: '/assets/pools/pons-v1.webp' },
  ponsv2: { label: 'Pons V2', src: '/assets/pools/pons-v2.webp' },
  longxyz: { label: 'Long.xyz', src: '/assets/pools/long-xyz.webp' },
  poolsInstant: { label: 'Pools Instant', src: '/assets/pools/pools-instant.webp' },
  bankr: { label: 'Bankr', src: '/assets/pools/bankr.webp' },
  cheese: { label: 'Cheese', src: '/assets/pools/cheesepad.webp' },
  geniusfun: { label: 'Genius.fun', src: '/assets/pools/geniusfun.webp' },
  pgpswap: { label: 'PGPSwap V2', src: '/assets/pools/pgpswap.webp' },
  potatoswap: { label: 'PotatoSwap V2', src: '/assets/pools/potatoswap.webp' },
  dyorswap: { label: 'DYORSwap V2', src: '/assets/pools/dyorswap.webp' },
  xls: { label: 'XLS V2', src: '/assets/pools/xls.webp' },
  okie: { label: 'OKIE V2', src: '/assets/pools/okiev2.webp' },
  quickswap: { label: 'QuickSwap Algebra V3', src: '/assets/pools/quickswap.webp' },
};

export function getPoolAsset(label: string | undefined): AssetInfo | undefined {
  if (!label) return undefined;
  const normalized = label.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normalized === 'metric') return poolAssets.metric;
  // evm-v2-child 暂未提供可验证的 DEX 品牌，只在视觉层复用 PancakeSwap V2 图标。
  // 协议 title/aria 仍保留中性的 V2，不把占位图标当作 Router 品牌事实。
  if (normalized === 'v2') return poolAssets.pancakev2;
  // 模式提供已确认市场的标签；品牌图标优先于标签中的底层 Uniswap 版本。
  if (normalized.startsWith('ponsv1')) return poolAssets.ponsv1;
  if (normalized.startsWith('ponsv2')) return poolAssets.ponsv2;
  if (normalized.startsWith('longxyz')) return poolAssets.longxyz;
  if (normalized.startsWith('poolsinstant')) return poolAssets.poolsInstant;
  if (normalized.startsWith('bankr')) return poolAssets.bankr;
  if (normalized.startsWith('geniusfun')) return poolAssets.geniusfun;
  if (normalized.startsWith('flaptax')) return poolAssets.flapTax;
  if (normalized.startsWith('flaprobinhood')) return poolAssets.flapRobinhood;
  if (normalized.includes('pancake') && normalized.includes('infinity')) return poolAssets.pancakeInfinity;
  if (normalized.includes('pancake') && normalized.includes('v3')) return poolAssets.pancakev3;
  if (normalized.includes('pancake')) return poolAssets.pancakev2;
  if (normalized.includes('fstswap') || normalized === 'fst') return poolAssets.fstswap;
  if (normalized.includes('cubepeg')) return poolAssets.cubepeg;
  if (normalized.includes('gopluscreatorincentives') || normalized.includes('creatorincentives')) {
    return poolAssets.goplusCreatorIncentives;
  }
  if (normalized.includes('goplusskillroyalty') || normalized.includes('skillroyalty')) {
    return poolAssets.goplusSkillRoyalty;
  }
  if (normalized.includes('likwiddex') || normalized.includes('likwid')) return poolAssets.likwidDex;
  if (normalized.includes('openfour')) return poolAssets.openfour;
  if (normalized.includes('cheese')) return poolAssets.cheese;
  if (normalized.includes('four') || normalized.includes('fourmeme')) return poolAssets.fourmeme;
  if (normalized.includes('flap')) return poolAssets.flap;
  if (normalized.includes('pgpswap')) return poolAssets.pgpswap;
  if (normalized.includes('potatoswap')) return poolAssets.potatoswap;
  if (normalized.includes('dyorswap')) return poolAssets.dyorswap;
  if (normalized === 'xls' || normalized.startsWith('xlsv2')) return poolAssets.xls;
  if (normalized.includes('okie')) return poolAssets.okie;
  if (normalized.includes('quickswap') || normalized.includes('algebra')) return poolAssets.quickswap;
  if (normalized.includes('uniswap') && normalized.includes('v4')) return poolAssets.uniswapv4;
  if (normalized.includes('uniswap') && normalized.includes('v3')) return poolAssets.uniswapv3;
  if (normalized.includes('uniswap')) return poolAssets.uniswapv2;
  return undefined;
}
