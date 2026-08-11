import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { BaseDialog } from '../BaseDialog';
import { BrandLoader } from '../BrandLoader';
import { SettingsIcon } from '../SettingsIcon';

export type TokenDialogMode = 'select' | 'manage';

interface TokenDialogShellProps {
  open: boolean;
  mode: TokenDialogMode;
  title: string;
  loading: boolean;
  managedTokenCount: number;
  children: ComponentChildren;
  onClose: () => void;
  onManage?: () => void;
  onBack?: () => void;
  onClear?: () => void;
}

export function TokenDialogShell(props: TokenDialogShellProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [entryReady, setEntryReady] = useState(false);
  const manageMode = props.mode === 'manage';

  useLayoutEffect(() => {
    if (!props.open) {
      setEntryReady(false);
      return;
    }

    // 旧 WebView 先绘制完整的离屏布局，再通过外边距入场，避开 transform 下复杂子层错位合成。
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => setEntryReady(true));
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      if (secondFrame) cancelAnimationFrame(secondFrame);
    };
  }, [props.open]);

  useLayoutEffect(() => {
    if (!props.open || !bodyRef.current) return;
    // 同一容器切换视图时归零旧滚动位置，保证搜索框和管理标题不会停在可视区外。
    bodyRef.current.scrollTop = 0;
  }, [props.mode, props.open]);

  return (
    <BaseDialog
      open={props.open}
      title={manageMode ? t('Manage Tokens') : props.title}
      closeLabel={t('Close token selector')}
      panelClassName={`token-dialog token-dialog-flow${entryReady ? ' token-dialog-flow-entry-ready' : ''}${manageMode ? ' manage-token-dialog' : ''}`}
      bodyRef={bodyRef}
      focusPanelOnOpen
      onClose={props.onClose}
      leadingAction={
        manageMode && props.onBack ? (
          <button class="icon-button" type="button" aria-label={t('Back to token selector')} onClick={props.onBack}>
            <svg class="back-chevron-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M15 6 9 12l6 6" />
            </svg>
          </button>
        ) : null
      }
      headerActions={
        manageMode ? (
          props.managedTokenCount && props.onClear ? (
            <button class="button ghost dialog-title-action" type="button" onClick={props.onClear}>
              {t('Remove All')}
            </button>
          ) : null
        ) : props.onManage ? (
          <button class="icon-button" type="button" aria-label={t('Manage Tokens')} onClick={props.onManage}>
            <SettingsIcon />
          </button>
        ) : null
      }
    >
      {props.loading ? (
        <div
          class="token-dialog-loading-state"
          style={{
            alignItems: 'center',
            display: 'flex',
            height: 'var(--dialog-sheet-body-max-height, calc(85vh - 96px))',
            justifyContent: 'center',
            minHeight: 0,
          }}
        >
          <BrandLoader size={64} ariaLabel={t('Loading token')} />
        </div>
      ) : props.children}
    </BaseDialog>
  );
}
