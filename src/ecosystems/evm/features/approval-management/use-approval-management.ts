import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../../../shared/i18n';
import type { Token } from '../../domains/routefi/types';
import type { ApprovalSpenderDescriptor } from '../../domains/wallet/approval-spender-registry';
import {
  filterApprovalRecords,
  mergeApprovalRecords,
  type ApprovalDisplayRecord,
  type ApprovalRiskFilter,
  type ApprovalScopeFilter,
  type ExternalApprovalCandidate,
  type ExternalApprovalVerification,
} from './approval-management-model';
import type { ApprovalScanResult } from './approval-management-runtime';
import type { ApprovalManagementDialogProps } from './approval-management-view-types';

type LoadStatus = 'loading' | 'ready' | 'failed';
type ExternalLoadStatus = LoadStatus | 'unsupported';

export const PAGE_SIZE = 10;

const EMPTY_RESULT: ApprovalScanResult = {
  records: [],
  failedCount: 0,
  totalCount: 0,
  invalidSpenderCount: 0,
  spenderValidationFailedCount: 0,
};

export function useApprovalManagement(props: ApprovalManagementDialogProps) {
  const [result, setResult] = useState<ApprovalScanResult>(EMPTY_RESULT);
  const [registry, setRegistry] = useState<{
    tokens: Token[];
    spenders: ApprovalSpenderDescriptor[];
  }>();
  const [builtinStatus, setBuiltinStatus] = useState<LoadStatus>('loading');
  const [externalStatus, setExternalStatus] = useState<ExternalLoadStatus>('loading');
  const [externalCandidates, setExternalCandidates] = useState<ExternalApprovalCandidate[]>([]);
  const [externalVerifications, setExternalVerifications] = useState<Map<string, ExternalApprovalVerification>>(
    new Map(),
  );
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<ApprovalScopeFilter>('all');
  const [risk, setRisk] = useState<ApprovalRiskFilter>('all');
  const [page, setPage] = useState(1);
  const [refreshRevision, setRefreshRevision] = useState(0);
  const [confirmRecord, setConfirmRecord] = useState<ApprovalDisplayRecord>();
  const [revokeLoading, setRevokeLoading] = useState(false);
  const [revokeMessage, setRevokeMessage] = useState('');
  const requestIdRef = useRef(0);
  const forceExternalRefreshRef = useRef(false);

  useEffect(() => {
    if (!props.open) return;
    const requestId = ++requestIdRef.current;
    const forceExternalRefresh = forceExternalRefreshRef.current;
    forceExternalRefreshRef.current = false;
    let active = true;
    const isActive = () => active && requestIdRef.current === requestId;
    const controller = new AbortController();
    setBuiltinStatus('loading');
    setExternalStatus('loading');
    setExternalCandidates([]);
    setExternalVerifications(new Map());
    setResult(EMPTY_RESULT);
    setRegistry(undefined);
    setProgress({ completed: 0, total: 0 });

    void import('./approval-management-runtime').then(async (runtime) => {
      const loaded = await runtime.loadApprovalManagementRegistry(props.chainId);
      if (!isActive()) return;
      const cachedTokens = await runtime.loadApprovalManagementCachedTokens(props.chainId).catch(() => []);
      if (!isActive()) return;
      let currentTokens = cachedTokens.length
        ? runtime.mergeApprovalTokens(loaded.tokens, cachedTokens).tokens
        : loaded.tokens;
      setRegistry({ ...loaded, tokens: currentTokens });
      const initial = await runtime.scanApprovalAllowances({
        chainId: props.chainId,
        account: props.wallet.account,
        tokens: currentTokens,
        spenders: loaded.spenders,
        isActive,
        onProgress: (completed, total) => {
          if (isActive()) setProgress({ completed, total });
        },
        onPartialResult: (partial) => {
          if (isActive() && partial.records.length >= PAGE_SIZE) setResult(partial);
        },
      });
      if (!isActive()) return;
      setResult(initial);
      setBuiltinStatus('ready');

      try {
        const applyTokenRevision = async (nextTokens: Token[]) => {
          const reconciled = runtime.mergeApprovalTokens(currentTokens, nextTokens);
          currentTokens = reconciled.tokens;
          const validKeys = new Set(reconciled.tokens.map((token) => (
            `${token.chainId}:${token.address.toLowerCase()}`
          )));
          const tokenByKey = new Map(reconciled.tokens.map((token) => [
            `${token.chainId}:${token.address.toLowerCase()}`,
            token,
          ]));
          setRegistry({ ...loaded, tokens: reconciled.tokens });
          setResult((current) => ({
            ...current,
            records: current.records.flatMap((record) => {
              const key = `${record.token.chainId}:${record.token.address.toLowerCase()}`;
              if (!validKeys.has(key)) return [];
              return [{ ...record, token: tokenByKey.get(key) ?? record.token }];
            }),
          }));
          if (!reconciled.added.length) return;
          const incremental = await runtime.scanApprovalAllowances({
            chainId: props.chainId,
            account: props.wallet.account,
            tokens: reconciled.added,
            spenders: loaded.spenders,
            isActive,
          });
          if (!isActive()) return;
          setResult((current) => ({
            records: [...current.records, ...incremental.records],
            failedCount: current.failedCount + incremental.failedCount,
            totalCount: current.totalCount + incremental.totalCount,
            invalidSpenderCount: Math.max(current.invalidSpenderCount, incremental.invalidSpenderCount),
            spenderValidationFailedCount: Math.max(
              current.spenderValidationFailedCount,
              incremental.spenderValidationFailedCount,
            ),
          }));
        };
        await applyTokenRevision(await runtime.refreshApprovalManagementTokens(
          props.chainId,
          controller.signal,
        ));
      } catch {
        // Common/custom/cached token coverage remains usable when remote token refresh fails.
      }
    }).catch(() => {
      if (isActive()) setBuiltinStatus('failed');
    });

    void import('./approval-external-runtime').then((runtime) => runtime.loadExternalApprovalDiscovery({
      chainId: props.chainId,
      account: props.wallet.account,
      signal: controller.signal,
      force: forceExternalRefresh,
      onStaleCache: (data) => {
        if (!isActive()) return;
        setExternalCandidates(data.candidates);
        setExternalStatus('ready');
      },
    })).then((loaded) => {
      if (!isActive()) return;
      if (!loaded) {
        setExternalStatus('unsupported');
        return;
      }
      setExternalCandidates(loaded.data.candidates);
      setExternalStatus('ready');
    }).catch(() => {
      if (isActive() && !controller.signal.aborted) setExternalStatus('failed');
    });

    void import('./approval-revoke-runtime')
      .then((runtime) => runtime.restorePendingApprovalRevocations({
        wallet: props.wallet,
        onSettled: () => {
          if (isActive()) setRefreshRevision((value) => value + 1);
        },
      }))
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, [props.chainId, props.open, props.wallet.account, refreshRevision]);

  const records = useMemo(() => mergeApprovalRecords(
    result.records,
    externalCandidates,
    externalVerifications,
  ), [externalCandidates, externalVerifications, result.records]);
  const filtered = useMemo(() => filterApprovalRecords(records, {
    query,
    scope,
    risk,
  }), [query, records, risk, scope]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const pendingVisible = visible.filter((record): record is ApprovalDisplayRecord & { source: 'external' } => (
    record.verificationStatus === 'pending' && record.source === 'external'
  ));
  const pendingVerificationKey = pendingVisible.map((record) => record.key).join('|');

  useEffect(() => setPage(1), [query, risk, scope]);
  useEffect(() => {
    if (externalStatus !== 'ready' && risk !== 'all') setRisk('all');
  }, [externalStatus, risk]);

  useEffect(() => {
    if (!props.open || !pendingVisible.length) return;
    const requestId = requestIdRef.current;
    let active = true;
    const isActive = () => active && requestIdRef.current === requestId;
    void import('./approval-management-runtime').then((runtime) => (
      runtime.verifyExternalApprovalCandidates({
        chainId: props.chainId,
        account: props.wallet.account,
        candidates: pendingVisible,
        isActive,
      })
    )).then((verified) => {
      if (!isActive()) return;
      setExternalVerifications((current) => new Map([...current, ...verified]));
    }).catch(() => {
      if (!isActive()) return;
      setExternalVerifications((current) => {
        const next = new Map(current);
        pendingVisible.forEach((record) => next.set(record.key, { status: 'failed' }));
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [pendingVerificationKey, props.chainId, props.open, props.wallet.account]);

  const confirmRevoke = async () => {
    if (confirmRecord?.allowance === undefined) return;
    setRevokeLoading(true);
    setRevokeMessage('');
    try {
      const runtime = await import('./approval-revoke-runtime');
      const outcome = await runtime.revokeApproval({
        wallet: props.wallet,
        chainId: props.chainId,
        token: confirmRecord.token.address,
        spender: confirmRecord.spender.address,
        expectedAllowance: confirmRecord.allowance,
        registry: registry?.spenders ?? [],
        allowUnregisteredSpender: confirmRecord.source === 'external',
        gasOverrides: props.gasOverrides,
        onTradeRecorded: props.onTradeRecorded,
      });
      if (outcome.status === 'changed') {
        setConfirmRecord({ ...confirmRecord, allowance: outcome.allowance });
        setRevokeMessage(t('Allowance changed. Review the new amount and confirm again.'));
        return;
      }
      if (outcome.status === 'already-revoked' || (outcome.status === 'confirmed' && outcome.allowance === 0n)) {
        setResult((current) => ({
          ...current,
          records: current.records.filter((record) => record.key !== confirmRecord.key),
        }));
        setExternalVerifications((current) => new Map([...current, [confirmRecord.key, { status: 'zero' }]]));
        setConfirmRecord(undefined);
        return;
      }
      if (outcome.status === 'confirmed') {
        setResult((current) => ({
          ...current,
          records: current.records.map((record) => (
            record.key === confirmRecord.key ? { ...record, allowance: outcome.allowance } : record
          )),
        }));
        setExternalVerifications((current) => new Map([
          ...current,
          [confirmRecord.key, { status: 'ready', allowance: outcome.allowance }],
        ]));
        setRevokeMessage(t('The revoke transaction was confirmed, but the on-chain allowance is still non-zero.'));
        return;
      }
      setRevokeMessage(outcome.status === 'reverted'
        ? t('The revoke transaction reverted.')
        : t('The revoke transaction was submitted. Its final status is pending.'));
    } catch {
      setRevokeMessage(t('Failed to revoke approval. Please retry.'));
    } finally {
      setRevokeLoading(false);
    }
  };

  const refreshApprovals = () => {
    forceExternalRefreshRef.current = true;
    setRefreshRevision((value) => value + 1);
  };
  return {
    query,
    setQuery,
    scope,
    setScope,
    risk,
    setRisk,
    progress,
    records,
    filtered,
    visible,
    pageCount,
    currentPage,
    setPage,
    builtinStatus,
    externalStatus,
    confirmRecord,
    setConfirmRecord,
    revokeLoading,
    revokeMessage,
    setRevokeMessage,
    confirmRevoke,
    refreshApprovals,
  };
}
