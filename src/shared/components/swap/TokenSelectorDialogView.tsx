import type { ComponentChildren, RefObject, TargetedKeyboardEvent } from 'preact';
import { useId } from 'preact/hooks';
import { t } from '../../i18n';
import { BaseDialog } from '../BaseDialog';
import { BrandLoader } from '../BrandLoader';
import { LoadingInline } from '../LoadingInline';
import { SettingsIcon } from '../SettingsIcon';

export interface TokenSelectorTokenRowView {
  id: string;
  symbol: string;
  avatar?: ComponentChildren;
  addressLine?: ComponentChildren;
  imported?: boolean;
  internalListing?: boolean;
  selected?: boolean;
  balance?: string;
  balanceLoading?: boolean;
  onSelect: () => void;
}

export type TokenImportPreviewView =
  | { status: 'hidden' | 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message?: string }
  | {
      status: 'resolved';
      token: TokenSelectorTokenRowView;
      saving?: boolean;
      errorMessage?: string;
      onImport: () => void;
    };

export interface TokenSelectorSectionTabView {
  id: string;
  label: string;
}

export interface TokenSelectorSectionTabsView {
  activeId: string;
  items: readonly TokenSelectorSectionTabView[];
  onSelect: (id: string) => void;
}

interface TokenSelectorDialogViewProps {
  open: boolean;
  embedded?: boolean;
  title: string;
  query: string;
  searchRef?: RefObject<HTMLInputElement>;
  commonTokens: TokenSelectorTokenRowView[];
  quickTabs?: TokenSelectorSectionTabsView;
  tokens: TokenSelectorTokenRowView[];
  importPreview: TokenImportPreviewView;
  sectionTabs?: TokenSelectorSectionTabsView;
  noResults?: boolean;
  noResultsMessage?: string;
  onQuery: (value: string) => void;
  onClose: () => void;
  onManage: () => void;
}

function TokenSymbolLine(props: { token: TokenSelectorTokenRowView }) {
  return (
    <span class="token-symbol-line">
      <strong>{props.token.symbol}</strong>
      {props.token.imported ? <span class="token-badge">{t('Custom')}</span> : null}
      {props.token.internalListing ? <span class="token-badge">{t('Internal listing')}</span> : null}
    </span>
  );
}

function renderTokenRow(token: TokenSelectorTokenRowView) {
  return (
    <button
      class={`token-row${token.selected ? ' selected' : ''}`}
      key={token.id}
      type="button"
      aria-pressed={Boolean(token.selected)}
      onClick={token.onSelect}
    >
      {token.avatar}
      <span class="token-meta">
        <TokenSymbolLine token={token} />
        {token.addressLine}
      </span>
      <span class="token-row-side">
        {token.selected ? <span class="token-selected">{t('Selected')}</span> : null}
        {token.balance !== undefined || token.balanceLoading ? (
          <span class="token-balance">
            {token.balanceLoading ? <LoadingInline label={t('Loading balance')} /> : token.balance}
          </span>
        ) : null}
      </span>
    </button>
  );
}

function renderImportPreview(importPreview: TokenImportPreviewView) {
  if (importPreview.status === 'hidden' || importPreview.status === 'idle') return null;
  if (importPreview.status === 'loading') {
    return (
      <div class="token-import-row import-loading">
        <BrandLoader size={36} ariaLabel={t('Loading token')} />
      </div>
    );
  }
  if (importPreview.status === 'error') {
    return <div class="empty-state import-empty">{importPreview.message ?? t('No importable token found')}</div>;
  }
  if (importPreview.status !== 'resolved') return null;
  return (
    <>
      <div class="token-import-row">
        {importPreview.token.avatar}
        <span class="token-meta">
          <strong>{importPreview.token.symbol}</strong>
          {importPreview.token.addressLine}
        </span>
        <span class="token-import-actions">
          {importPreview.token.balance !== undefined || importPreview.token.balanceLoading ? (
            <span class="token-balance">
              {importPreview.token.balanceLoading ? <LoadingInline label={t('Loading balance')} /> : importPreview.token.balance}
            </span>
          ) : null}
          <button
            class="button primary token-row-action"
            type="button"
            disabled={importPreview.saving}
            onClick={importPreview.onImport}
          >
            {importPreview.saving ? t('Saving...') : t('Import')}
          </button>
        </span>
      </div>
      {importPreview.errorMessage ? (
        <div class="token-import-error" role="alert">{importPreview.errorMessage}</div>
      ) : null}
    </>
  );
}

export function TokenSelectorDialogView(props: TokenSelectorDialogViewProps) {
  const normalizedQuery = props.query.trim();
  const tokenListPanelId = useId();
  const activeSectionTab = props.sectionTabs?.items.find((tab) => tab.id === props.sectionTabs?.activeId);
  const showSectionTabs = !normalizedQuery && Boolean(activeSectionTab);

  const selectAdjacentTab = (
    event: TargetedKeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    if (!props.sectionTabs) return;
    const { key } = event;
    const lastIndex = props.sectionTabs.items.length - 1;
    let nextIndex: number | undefined;
    if (key === 'ArrowRight') nextIndex = currentIndex === lastIndex ? 0 : currentIndex + 1;
    if (key === 'ArrowLeft') nextIndex = currentIndex === 0 ? lastIndex : currentIndex - 1;
    if (key === 'Home') nextIndex = 0;
    if (key === 'End') nextIndex = lastIndex;
    if (nextIndex === undefined) return;
    event.preventDefault();
    const nextTab = props.sectionTabs.items[nextIndex];
    if (!nextTab) return;
    props.sectionTabs.onSelect(nextTab.id);
    event.currentTarget.parentElement
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      .item(nextIndex)
      .focus();
  };

  const content = (
    <>
      <label class="token-search">
        <svg class="search-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="M15.4 15.4 21 21" />
        </svg>
        <input
          ref={props.searchRef}
          value={props.query}
          placeholder={t('Search name or contract address')}
          aria-label={t('Search name or contract address')}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellcheck={false}
          onInput={(event) => props.onQuery(event.currentTarget.value)}
        />
        {props.query ? (
          <button class="token-search-clear" type="button" aria-label={t('Clear search')} onClick={() => props.onQuery('')}>
            <span class="close-icon" aria-hidden="true" />
          </button>
        ) : null}
      </label>
      {!normalizedQuery && props.commonTokens.length ? (
        <section class="token-section">
          {props.quickTabs ? (
            <div class="token-section-tabs" role="tablist" aria-label={t('Common Tokens')}>
              {props.quickTabs.items.map((tab) => {
                const selected = tab.id === props.quickTabs?.activeId;
                return (
                  <button
                    class="token-section-tab"
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => props.quickTabs?.onSelect(tab.id)}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          ) : <h3>{t('Common Tokens')}</h3>}
          <div class="common-token-row">
            {props.commonTokens.map((token) => (
              <button class="common-token-chip" key={token.id} type="button" onClick={token.onSelect}>
                {token.avatar}
                <strong>{token.symbol}</strong>
              </button>
            ))}
          </div>
        </section>
      ) : null}
      <section class="token-section">
        {showSectionTabs && props.sectionTabs ? (
          <div class="token-section-tabs" role="tablist" aria-label={props.title}>
            {props.sectionTabs.items.map((tab, index) => {
              const selected = tab.id === props.sectionTabs?.activeId;
              return (
                <button
                  id={`${tokenListPanelId}-${tab.id}`}
                  class="token-section-tab"
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-controls={tokenListPanelId}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => props.sectionTabs?.onSelect(tab.id)}
                  onKeyDown={(event) => selectAdjacentTab(event, index)}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        ) : (
          <h3>{normalizedQuery ? t('Search Results') : t('All Tokens')}</h3>
        )}
        <div
          id={showSectionTabs ? tokenListPanelId : undefined}
          class="token-list"
          role={showSectionTabs ? 'tabpanel' : undefined}
          aria-labelledby={showSectionTabs ? `${tokenListPanelId}-${activeSectionTab?.id}` : undefined}
        >
          {props.tokens.map(renderTokenRow)}
          {props.noResults ? <div class="empty-state">{props.noResultsMessage ?? t('No tokens found')}</div> : null}
          {renderImportPreview(props.importPreview)}
        </div>
      </section>
    </>
  );

  if (props.embedded) return content;

  return (
    <BaseDialog
      open={props.open}
      title={props.title}
      closeLabel={t('Close token selector')}
      panelClassName="token-dialog"
      focusPanelOnOpen
      mobileHeight="tall"
      onClose={props.onClose}
      headerActions={
        <button class="icon-button" type="button" aria-label={t('Manage Tokens')} onClick={props.onManage}>
          <SettingsIcon />
        </button>
      }
    >
      {content}
    </BaseDialog>
  );
}
