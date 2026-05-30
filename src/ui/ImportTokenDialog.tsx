import { useState } from 'preact/hooks';
import type { Token } from '../routefi/types';
import { resolveTokenMetadata } from '../tokens/token-metadata';

interface ImportTokenDialogProps {
  chainId: number;
  open: boolean;
  onClose: () => void;
  onImported: (token: Token) => void;
}

export function ImportTokenDialog(props: ImportTokenDialogProps) {
  const [address, setAddress] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  if (!props.open) return null;

  const importToken = async () => {
    setPending(true);
    setError('');
    try {
      const token = await resolveTokenMetadata(props.chainId, address);
      props.onImported(token);
      setAddress('');
      props.onClose();
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : '导入失败');
    } finally {
      setPending(false);
    }
  };

  return (
    <div class="dialog-backdrop" role="dialog" aria-label="导入代币">
      <div class="dialog">
        <div class="dialog-header">
          <h2>导入代币</h2>
          <button class="icon-button" type="button" onClick={props.onClose}>
            x
          </button>
        </div>
        <label class="field">
          <span class="muted">合约地址</span>
          <input
            value={address}
            placeholder="0x..."
            onInput={(event) => setAddress(event.currentTarget.value)}
          />
        </label>
        <div class="error">自定义代币风险自担。只有 RouteFi 预览报价成功时才允许交易。</div>
        {error ? <div class="error">{error}</div> : null}
        <button class="button primary" type="button" disabled={pending} onClick={importToken}>
          {pending ? '读取中' : '确认导入'}
        </button>
      </div>
    </div>
  );
}
