import '../../../styles/dialog-extras.css';
import { SwapSettingsDialogView } from '../../../shared/components/swap';
import { t } from '../../../shared/i18n';
import type { ThemeMode } from '../../../shared/theme/theme';
import type { SolanaPriorityLevel } from '../domains/types';

interface SolanaSettingsDialogProps {
  open: boolean;
  themeMode: ThemeMode;
  slippageBps: number;
  autoSlippageEnabled?: boolean;
  priorityLevel: SolanaPriorityLevel;
  onClose: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  onSlippage: (bps: number) => void;
  onAutoSlippageChange: (enabled: boolean) => void;
  onPriorityLevel: (level: SolanaPriorityLevel) => void;
}

const priorityOptions: Array<{ key: SolanaPriorityLevel; label: string }> = [
  { key: 'auto', label: 'auto' },
  { key: 'medium', label: 'medium' },
  { key: 'high', label: 'high' },
  { key: 'veryHigh', label: 'veryHigh' },
];

const SOLANA_SETTINGS_MOBILE_HEIGHT = 350;

export function SolanaSettingsDialog(props: SolanaSettingsDialogProps) {
  return (
    <SwapSettingsDialogView
      open={props.open}
      mobileHeight={SOLANA_SETTINGS_MOBILE_HEIGHT}
      themeMode={props.themeMode}
      slippageBps={props.slippageBps}
      autoSlippageEnabled={props.autoSlippageEnabled}
      speedSetting={{
        title: t('Priority fee'),
        ariaLabel: t('Priority fee'),
        helpLabel: t('Priority fee info'),
        helpContent: t('Priority fees add a small tip to Solana validators to improve transaction landing speed during network congestion. Auto lets the swap service choose a suitable level for the current route.'),
        options: priorityOptions.map((option) => ({
          key: option.key,
          label: option.key === 'auto'
            ? t('Auto')
            : option.key === 'medium'
              ? t('Medium')
              : option.key === 'high'
                ? t('High')
                : t('Very high'),
        })),
        selectedKey: props.priorityLevel,
        onChange: (key) => props.onPriorityLevel(key as SolanaPriorityLevel),
      }}
      onClose={props.onClose}
      onThemeChange={props.onThemeChange}
      onSlippage={props.onSlippage}
      onAutoSlippageChange={props.onAutoSlippageChange}
    />
  );
}
