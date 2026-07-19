import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Token } from '../domains/routefi/types';
import { isHexAddress } from '../domains/tokens/address-format';
import { DexProtocolIcon } from './DexProtocolIcon';
import { RouteTokenSymbol } from './RouteTokenSymbol';

type ResolveTokenMetadataBatch = typeof import('../domains/tokens/token-metadata').resolveTokenMetadataBatch;

interface RoutePathProps {
  chainId?: number;
  path?: string[];
  tokenIn?: Token;
  tokenOut?: Token;
  tokens?: Token[];
  protocols?: string[];
  resolveTokens?: ResolveTokenMetadataBatch;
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

function tokenHints(item: string | undefined, token: Token | undefined): string[] {
  return [item, token?.symbol, token?.name].filter((value): value is string => Boolean(value));
}

function RouteHopArrow() {
  return (
    <svg class="route-hop-arrow-svg" viewBox="0 0 64 24" aria-hidden="true" focusable="false">
      <path d="M3 12H50" />
      <path d="M42 4C48 8 53 10 60 12C53 14 48 16 42 20" />
    </svg>
  );
}

const resolveRouteTokenMetadata: ResolveTokenMetadataBatch = async (...args) => {
  // 路径里出现未知合约地址时才加载 token metadata 读取逻辑，避免普通首屏把该模块打入主包。
  const { resolveTokenMetadataBatch } = await import('../domains/tokens/token-metadata');
  return resolveTokenMetadataBatch(...args);
};

export function RoutePath({
  chainId,
  path,
  tokenIn,
  tokenOut,
  tokens,
  protocols,
  resolveTokens = resolveRouteTokenMetadata,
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

  const resolveDisplayToken = (item: string): Token | undefined => {
    if (!isHexAddress(item)) return undefined;
    const normalized = item.toLowerCase();
    return knownByAddress.get(normalized) ?? resolvedTokens[normalized];
  };

  // 没有每跳协议时保留纯文本路径，避免影响没有 DEX 明细的报价来源。
  if (!protocols?.some(Boolean)) {
    return (
      <span class="route-path">
        {display.map((item, index) => {
          const normalized = isHexAddress(item) ? item.toLowerCase() : item;
          return (
            <span class="route-path-segment" key={`${item}-${index}`}>
              {index > 0 ? ' -> ' : null}
              <span class="route-token-node">
                <RouteTokenSymbol
                  value={item}
                  token={isHexAddress(item) ? knownByAddress.get(normalized) ?? resolvedTokens[normalized] : undefined}
                  loading={isHexAddress(item) && loadingAddresses.has(normalized)}
                />
              </span>
            </span>
          );
        })}
      </span>
    );
  }

  return (
    <span class="route-path route-path-with-hops">
      {display.map((item, index) => {
        const normalized = isHexAddress(item) ? item.toLowerCase() : item;
        return (
          <span class="route-path-segment" key={`${item}-${index}`}>
            {index > 0 ? (
              <span class="route-hop">
                <RouteHopArrow />
                <DexProtocolIcon
                  protocol={protocols[index - 1]}
                  wrapperClassName="route-hop-badge"
                  assetHints={[
                    ...tokenHints(display[index - 1], resolveDisplayToken(display[index - 1])),
                    ...tokenHints(item, resolveDisplayToken(item)),
                  ]}
                />
              </span>
            ) : null}
            <span class="route-token-node">
              <RouteTokenSymbol
                value={item}
                token={isHexAddress(item) ? knownByAddress.get(normalized) ?? resolvedTokens[normalized] : undefined}
                loading={isHexAddress(item) && loadingAddresses.has(normalized)}
              />
            </span>
          </span>
        );
      })}
    </span>
  );
}
