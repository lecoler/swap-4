import { encodeAbiParameters, keccak256, parseAbiParameters, toHex, type Address, type Hex } from 'viem';

export interface MarketSource { reader: Address; version: number; registry: Address; config: Hex }
export interface MarketReaders { PonsV1Reader: Address; PonsV2Reader: Address; FlapReader: Address; DopplerReader: Address }
const encode = (types: string, values: readonly unknown[]) => encodeAbiParameters(parseAbiParameters(types), values);
const manager = '0x8366a39cc670b4001a1121b8f6a443a643e40951';
const stateView = '0xf3334192d15450cdd385c8b70e03f9a6bd9e673b';
export const ROBINHOOD_MARKET_REVISION = 'market-lens-v1';

/** Supported deployment sources; no token registry and no dependency on user amounts. */
export function robinhoodMarketSources(readers: MarketReaders): MarketSource[] {
  const source = (reader: Address, registry: Address, config: Hex): MarketSource => ({ reader, version: 1, registry, config });
  return [
    ...['0xa5aab3f0c6eeadf30ef1d3eb997108e976351feb', '0x0c37a24f5d23a486fa692d1500881d698b1f77a4', '0xf4fc0cd27fc8ecf17e55ee4c3f7201897df3eb75'].map((factory) =>
      source(readers.PonsV1Reader, factory as Address, encode('address', ['0x1f7d7550b1b028f7571e69a784071f0205fd2efa']))),
    source(readers.PonsV2Reader, '0x7ed598bcef8bd9edd8c97a195c6d13f40801ec7e', encode('address,address', [manager, stateView])),
    source(readers.FlapReader, '0x26605f322f7ff986f381bb9a6e3f5dab0beaeb09', encode('(uint8,address,address)', [
      [8, '0x8bceaa40b9acdfaedf85adf4ff01f5ad6517937f', '0x0bd7d308f8e1639fab988df18a8011f41eacad73'],
    ])),
    ...[
      ['long-xyz', '0x6f02324d20cc679d0e585290caa6b16bacbc0f77'],
      ['bankr', '0x9982538f41f2ae29ddb9d3d9307010052984fdbb'],
    ].map(([name, hook]) => source(readers.DopplerReader, '0xeb7c034704ef8dcd2d32324c1545f62fb4ad0862', encode('(address,address,bytes32,address,address)', [
      ['0x4e3468951d49f2eea976ed0d6e75ffcb44a9a544', hook, keccak256(toHex(name!)), manager, stateView],
    ]))),
  ];
}
