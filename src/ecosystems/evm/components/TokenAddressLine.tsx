import { getAddress } from 'viem';
import { t } from '../../../shared/i18n';
import { ZERO_ADDRESS } from '../config/chains';
import { compactAddress } from '../domains/tokens/address-format';
import { TokenAddressLineView } from '../../../shared/components/TokenAddressLineView';

interface TokenAddressLineProps {
  address: string;
  nativeLabel?: string;
}

export function TokenAddressLine(props: TokenAddressLineProps) {
  const isNative = props.address.toLowerCase() === ZERO_ADDRESS;
  const address = isNative ? props.address : getAddress(props.address);

  return (
    <TokenAddressLineView
      address={address}
      compactAddress={compactAddress(address)}
      nativeLabel={props.nativeLabel}
      isNative={isNative}
      copyLabel={t('Copy contract address')}
    />
  );
}
