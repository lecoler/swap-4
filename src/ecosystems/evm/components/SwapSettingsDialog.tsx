import { t } from '../../../shared/i18n';
import '../../../styles/dialog-extras.css';
import type { ThemeMode } from '../../../shared/theme/theme';
import { SwapSettingsDialogView } from '../../../shared/components/swap';
import { HelpCircleIcon } from '../../../shared/components/HelpCircleIcon';
import { Tooltip } from '../../../shared/components/Tooltip';
import { formatGasSpeedOptionLabel, type GasSpeedKey, type GasSpeedOption } from '../domains/wallet/gas-speed';

interface SwapSettingsDialogProps {
  open: boolean;
  themeMode: ThemeMode;
  slippageBps: number;
  gasOptions: GasSpeedOption[];
  selectedGasSpeed: GasSpeedKey;
  gasLoading?: boolean;
  gasSavingEnabled?: boolean;
  gasSavingDisabled?: boolean;
  gasSavingUnsupported?: boolean;
  autoSlippageEnabled?: boolean;
  autoSlippageActive?: boolean;
  expertModeEnabled?: boolean;
  expertModeDisabled?: boolean;
  preciseApprovalEnabled?: boolean;
  preciseApprovalDisabled?: boolean;
  approvalManagementDisabled?: boolean;
  onClose: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  onSlippage: (bps: number) => void;
  onGasSpeedChange: (key: GasSpeedKey) => void;
  onGasSavingChange?: (enabled: boolean) => void;
  onAutoSlippageChange?: (enabled: boolean) => void;
  onExpertModeChange?: (enabled: boolean) => void;
  onPreciseApprovalChange?: (enabled: boolean) => void;
  onOpenApprovalManagement?: () => void;
}

const SETTINGS_BASE_MOBILE_HEIGHT = 349;
const SETTINGS_WRAPPED_SPEED_ROW_HEIGHT = 47;
const SETTINGS_TOGGLE_ROW_HEIGHT = 46;
const SETTINGS_MANAGEMENT_ENTRY_HEIGHT = 42;
const SETTINGS_MAX_MOBILE_HEIGHT = 580;

function getSettingsMobileHeight(props: SwapSettingsDialogProps): number {
  const wrappedSpeedRowHeight = props.gasOptions.length > 4
    ? SETTINGS_WRAPPED_SPEED_ROW_HEIGHT
    : 0;
  const toggleRowCount = Number(Boolean(props.onGasSavingChange))
    + Number(Boolean(props.onExpertModeChange))
    + Number(Boolean(props.onPreciseApprovalChange));
  const managementEntryHeight = props.onOpenApprovalManagement
    ? SETTINGS_MANAGEMENT_ENTRY_HEIGHT
    : 0;

  return Math.min(
    SETTINGS_MAX_MOBILE_HEIGHT,
    SETTINGS_BASE_MOBILE_HEIGHT
      + wrappedSpeedRowHeight
      + toggleRowCount * SETTINGS_TOGGLE_ROW_HEIGHT
      + managementEntryHeight,
  );
}

export function SwapSettingsDialog(props: SwapSettingsDialogProps) {
  const preciseApprovalChecked = props.preciseApprovalEnabled !== false;
  return (
    <SwapSettingsDialogView
      open={props.open}
      mobileHeight={getSettingsMobileHeight(props)}
      themeMode={props.themeMode}
      slippageBps={props.slippageBps}
      autoSlippageEnabled={props.autoSlippageEnabled}
      autoSlippageActive={props.autoSlippageActive}
      speedSetting={{
        title: t('Default transaction speed (GWEI)'),
        ariaLabel: t('Default transaction speed (GWEI)'),
        helpLabel: t('Default transaction speed info'),
        helpContent: t(
          'Adjust the gas price (on-chain transaction fee) for on-chain actions. Higher GWEI = faster speed = higher cost. Choose Default to use your current blockchain RPC node settings.',
        ),
        options: props.gasOptions.map((option) => ({
          key: option.key,
          label: `${option.key === 'default' && props.gasLoading ? t('Default') : formatGasSpeedOptionLabel(option, t)}${
            option.disabled ? ` · ${t('Unavailable')}` : ''
          }`,
          disabled: option.disabled,
          title: option.disabled
            ? t('The configured gas price is below the current network requirement.')
            : undefined,
        })),
        selectedKey: props.selectedGasSpeed,
        onChange: (key) => props.onGasSpeedChange(key as GasSpeedKey),
      }}
      gasSavingSetting={
        props.onGasSavingChange
          ? {
              enabled: props.gasSavingEnabled,
              disabled: props.gasSavingDisabled,
              unsupported: props.gasSavingUnsupported,
              onChange: props.onGasSavingChange,
            }
          : undefined
      }
      expertModeSetting={props.onExpertModeChange ? {
        enabled: props.expertModeEnabled,
        disabled: props.expertModeDisabled,
        onChange: props.onExpertModeChange,
      } : undefined}
      footer={(
        <>
          {props.onPreciseApprovalChange ? (
            <div class={`gas-saving-setting${props.preciseApprovalDisabled ? ' disabled' : ''}`}>
              <div class="setting-copy">
                <h3 class="gas-saving-title">
                  <span>{t('Precise approval')}</span>
                  <Tooltip
                    className="gas-saving-help"
                    label={t('Precise approval info')}
                    content={t('Enabled: approve exactly the token amount entered for the trade; every trade requires approval;\nDisabled: when trading, approve an unlimited amount once; subsequent trades can reuse the approval without limit.')}
                  >
                    <HelpCircleIcon />
                  </Tooltip>
                </h3>
              </div>
              <button
                class={`setting-switch${preciseApprovalChecked ? ' active' : ''}`}
                type="button"
                role="switch"
                disabled={props.preciseApprovalDisabled}
                aria-checked={preciseApprovalChecked}
                aria-label={t('Precise approval')}
                onClick={() => {
                  if (props.preciseApprovalDisabled) return;
                  props.onPreciseApprovalChange?.(!preciseApprovalChecked);
                }}
              >
                <span class="setting-switch-thumb" aria-hidden="true" />
              </button>
            </div>
          ) : null}
          {props.onOpenApprovalManagement ? (
            <button
              class="approval-management-entry"
              type="button"
              disabled={props.approvalManagementDisabled}
              onClick={props.onOpenApprovalManagement}
            >
              {props.approvalManagementDisabled
                ? t('Connect wallet to view approvals')
                : t('Approval management')}
            </button>
          ) : null}
        </>
      )}
      onClose={props.onClose}
      onThemeChange={props.onThemeChange}
      onSlippage={props.onSlippage}
      onAutoSlippageChange={props.onAutoSlippageChange}
    />
  );
}
