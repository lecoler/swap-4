import { t } from '../i18n';
import { CopyIconButton } from './CopyIconButton';

export interface TokenAddressLineViewProps {
  address: string;
  compactAddress: string;
  nativeLabel?: string;
  isNative?: boolean;
  copyLabel?: string;
}

export function TokenAddressLineView(props: TokenAddressLineViewProps) {
  if (props.isNative) {
    return <span class="token-address-line">{props.nativeLabel}</span>;
  }

  return (
    <span class="token-address-line">
      <span title={props.address}>{props.compactAddress}</span>
      <CopyIconButton value={props.address} ariaLabel={props.copyLabel ?? t('Copy contract address')} />
    </span>
  );
}
