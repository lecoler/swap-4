import { t } from '../../../shared/i18n';
import { ZERO_ADDRESS } from '../config/chains';
import { compactAddress } from '../domains/tokens/address-format';
import { CopyIconButton } from './CopyIconButton';

interface TokenAddressLineProps {
  address: string;
  nativeLabel?: string;
}

export function TokenAddressLine(props: TokenAddressLineProps) {
  if (props.address.toLowerCase() === ZERO_ADDRESS) {
    return <span class="token-address-line">{props.nativeLabel}</span>;
  }

  return (
    <span class="token-address-line">
      <span>{compactAddress(props.address)}</span>
      <CopyIconButton value={props.address} ariaLabel={t('Copy contract address')} />
    </span>
  );
}
