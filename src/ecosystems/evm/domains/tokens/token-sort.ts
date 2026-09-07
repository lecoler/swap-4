import type { Token } from '../trading/types';
import type { TokenBalanceInfo } from '../wallet/token-balances';
import { tokenKey } from './token-selector-model';

export function sortTokensForSelector(
  tokens: Token[],
  balances: Record<string, TokenBalanceInfo>,
): Token[] {
  const indexed = tokens.map((token, index) => ({ token, index, balance: balances[tokenKey(token)]?.raw ?? 0n }));
  const withBalance = indexed
    .filter((item) => item.balance > 0n)
    .sort((left, right) => {
      if (left.balance === right.balance) return left.index - right.index;
      return left.balance > right.balance ? -1 : 1;
    });
  const balancedKeys = new Set(withBalance.map((item) => tokenKey(item.token)));
  // 选择器排序分三段：先余额、再自定义、最后后端原顺序，避免余额请求改变后端 token 的稳定顺序。
  const imported = indexed
    .filter((item) => item.token.imported && !balancedKeys.has(tokenKey(item.token)))
    .sort((left, right) => {
      const leftTime = left.token.importedAt ?? left.index;
      const rightTime = right.token.importedAt ?? right.index;
      return rightTime - leftTime;
    });
  const importedKeys = new Set(imported.map((item) => tokenKey(item.token)));
  const backend = indexed.filter(
    (item) => !balancedKeys.has(tokenKey(item.token)) && !importedKeys.has(tokenKey(item.token)),
  );

  return [...withBalance, ...imported, ...backend].map((item) => item.token);
}
