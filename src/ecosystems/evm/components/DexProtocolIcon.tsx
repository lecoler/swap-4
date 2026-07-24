import type { AssetInfo } from '../assets/asset-manifest';
import { getPoolAsset } from '../assets/pool-asset-manifest';

interface DexProtocolIconProps {
  protocol?: string;
  assetHints?: string[];
  wrapperClassName?: string;
  iconClassName?: string;
}

interface DexProtocolIconGroupProps {
  label?: string;
  className?: string;
}

function isOpenFourProtocol(protocol: string | undefined): boolean {
  return Boolean(protocol && protocol.toLowerCase().replace(/[^a-z0-9]/g, '').includes('openfour'));
}

function splitProtocolLabel(label: string | undefined): string[] {
  if (!label) return [];
  return label
    .split(/\s*(?:->|,|，)\s*/g)
    .map((item) => item.trim())
    .filter(Boolean);
}

function resolveDexProtocolAsset(protocol: string | undefined, assetHints?: string[]): AssetInfo | undefined {
  if (!protocol) return undefined;
  const hintedAsset = isOpenFourProtocol(protocol)
    ? assetHints?.map((hint) => getPoolAsset(hint)).find(Boolean)
    : undefined;
  return hintedAsset ?? getPoolAsset(protocol);
}

export function DexProtocolIcon({
  protocol,
  assetHints,
  wrapperClassName = 'dex-protocol-icon',
  iconClassName = 'asset-icon dex-type-icon',
}: DexProtocolIconProps) {
  const poolAsset = resolveDexProtocolAsset(protocol, assetHints);
  if (!protocol || !poolAsset) return null;
  return (
    <span class={wrapperClassName} title={protocol} aria-label={protocol}>
      {/* DEX 类型在紧凑位置只显示图标，完整名称保留给 title/aria-label。 */}
      <img class={iconClassName} src={poolAsset.src} alt="" />
    </span>
  );
}

export function DexProtocolIconGroup({ label, className = 'dex-protocol-icon-group' }: DexProtocolIconGroupProps) {
  const protocols = splitProtocolLabel(label);
  const visibleProtocols = protocols.filter((protocol) => resolveDexProtocolAsset(protocol));
  if (!label || !visibleProtocols.length) return label ? <span>{label}</span> : null;
  return (
    <span class={className} title={label} aria-label={label}>
      {visibleProtocols.map((protocol, index) => (
        <DexProtocolIcon protocol={protocol} key={`${protocol}-${index}`} wrapperClassName="dex-protocol-icon" />
      ))}
    </span>
  );
}
