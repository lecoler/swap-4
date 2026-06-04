import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Token } from '../routefi/types';
import { isHexAddress } from '../tokens/address-format';
import { resolveTokenMetadataBatch } from '../tokens/token-metadata';
import { RouteTokenSymbol } from './RouteTokenSymbol';

interface RoutePathProps {
  chainId?: number;
  path?: string[];
  tokenIn?: Token;
  tokenOut?: Token;
  tokens?: Token[];
  resolveTokens?: typeof resolveTokenMetadataBatch;
}

const EMPTY_TOKENS: Token[] = [];

function tokenMap(tokens: Array<Token | undefined>): Map<string, Token> {
  const result = new Map<string, Token>();
  tokens.forEach((token) => {
    if (token) result.set(token.address.toLowerCase(), token);
  });
  return result;
}

function compactSymbols(tokenIn?: Token, tokenOut?: Token): string[] {
  return [tokenIn?.symbol, tokenOut?.symbol].filter((item): item is string => Boolean(item));
}

export function RoutePath({
  chainId,
  path,
  tokenIn,
  tokenOut,
  tokens,
  resolveTokens = resolveTokenMetadataBatch,
}: RoutePathProps) {
  const routeTokens = tokens ?? EMPTY_TOKENS;
  const knownTokens = useMemo(() => [tokenIn, tokenOut, ...routeTokens].filter(Boolean) as Token[], [tokenIn, tokenOut, routeTokens]);
  const knownByAddress = useMemo(() => tokenMap(knownTokens), [knownTokens]);
  const display: string[] = path?.length ? path : compactSymbols(tokenIn, tokenOut);
  const activeChainId = chainId ?? tokenIn?.chainId ?? tokenOut?.chainId;
  const [resolvedTokens, setResolvedTokens] = useState<Record<string, Token>>({});
  const [loadingAddresses, setLoadingAddresses] = useState<Set<string>>(new Set());
  const unknownAddresses = useMemo(() => {
    if (!activeChainId || !path?.length) return [];
    return Array.from(
      new Set(
        path
          .filter(isHexAddress)
          .map((item) => item.toLowerCase())
          .filter((address) => !knownByAddress.has(address)),
      ),
    );
  }, [activeChainId, knownByAddress, path]);

  useEffect(() => {
    if (!activeChainId || !unknownAddresses.length) {
      setResolvedTokens({});
      setLoadingAddresses(new Set());
      return;
    }

    let ignore = false;
    setResolvedTokens({});
    setLoadingAddresses(new Set(unknownAddresses));
    resolveTokens(activeChainId, unknownAddresses, { knownTokens })
      .then((next) => {
        if (!ignore) setResolvedTokens((current) => ({ ...current, ...next }));
      })
      .catch(() => {
        // 解析失败时由子组件显示省略地址。
      })
      .finally(() => {
        if (!ignore) setLoadingAddresses(new Set());
      });
    return () => {
      ignore = true;
    };
  }, [activeChainId, knownTokens, resolveTokens, unknownAddresses]);

  if (!display.length) return <span>--</span>;

  return (
    <span>
      {display.map((item, index) => {
        const normalized = isHexAddress(item) ? item.toLowerCase() : item;
        return (
          <span key={`${item}-${index}`}>
            {index > 0 ? ' -> ' : null}
            <RouteTokenSymbol
              value={item}
              token={isHexAddress(item) ? knownByAddress.get(normalized) ?? resolvedTokens[normalized] : undefined}
              loading={isHexAddress(item) && loadingAddresses.has(normalized)}
            />
          </span>
        );
      })}
    </span>
  );
}
