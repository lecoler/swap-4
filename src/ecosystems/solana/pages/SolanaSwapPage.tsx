import { useMemo, useState } from 'preact/hooks';
import { t } from '../../../shared/i18n';
import { SwapPanelView, type SwapTokenView } from '../../../shared/components/swap';
import { getSolanaCommonTokens } from '../domains/tokens';

interface SolanaSwapPageProps {
  walletAddress?: string;
  onConnectWallet: () => void;
}

function toTokenView(token: ReturnType<typeof getSolanaCommonTokens>[number]): SwapTokenView {
  return {
    id: token.id,
    symbol: token.symbol,
    name: token.name,
    logoUrl: token.logoUrl,
    addressLabel: token.isNative ? 'Native SOL' : token.mint,
    chainBadge: 'SOL',
  };
}

export function SolanaSwapPage(props: SolanaSwapPageProps) {
  const tokens = useMemo(() => getSolanaCommonTokens(), []);
  const [payToken, setPayToken] = useState(tokens[0]);
  const [receiveToken, setReceiveToken] = useState(tokens[1]);
  const [payAmount, setPayAmount] = useState('');
  const [receiveAmount, setReceiveAmount] = useState('');

  const switchTokens = () => {
    setPayToken(receiveToken);
    setReceiveToken(payToken);
    setPayAmount(receiveAmount);
    setReceiveAmount(payAmount);
  };

  const submitText = props.walletAddress ? t('Swap') : t('Connect wallet first');

  return (
    <section class="swap-layout">
      <SwapPanelView
        title={t('Swap tokens')}
        pay={{
          label: t('Pay'),
          name: 'solana-swap-pay-amount',
          amount: payAmount,
          token: toTokenView(payToken),
          balance: '--',
          onAmount: setPayAmount,
          onToken: () => undefined,
          onQuick: () => undefined,
        }}
        receive={{
          label: t('Receive'),
          name: 'solana-swap-receive-amount',
          amount: receiveAmount,
          token: toTokenView(receiveToken),
          balance: '--',
          readonly: true,
          onAmount: setReceiveAmount,
          onToken: () => undefined,
        }}
        submitText={submitText}
        submitDisabled={!props.walletAddress}
        details={<div class="quote-details compact">{t('Finding the best route')}</div>}
        onSwitchTokens={switchTokens}
        onSubmit={props.walletAddress ? () => undefined : props.onConnectWallet}
      />
    </section>
  );
}
