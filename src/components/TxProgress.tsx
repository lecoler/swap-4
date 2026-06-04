import { getBlockExplorerTxUrl } from '../config/chains';
import { t } from '../i18n';
import { compactAddress } from '../tokens/address-format';
import { ExplorerIcon } from './ExplorerIcon';

export function TxProgress({ status, hash, chainId }: { status?: string; hash?: string; chainId: number }) {
  if (!status && !hash) return null;
  const explorerUrl = hash ? getBlockExplorerTxUrl(chainId, hash) : undefined;
  return (
    <div class="success">
      <strong>{status}</strong>
      {hash && explorerUrl ? (
        <a class="tx-hash-link" href={explorerUrl} target="_blank" rel="noreferrer" aria-label={t('common.viewTxOnExplorer')}>
          <span>{compactAddress(hash)}</span>
          <ExplorerIcon />
        </a>
      ) : hash ? (
        <div class="muted">{compactAddress(hash)}</div>
      ) : null}
    </div>
  );
}
