import { decodeErrorResult, type Abi, type Hex } from 'viem';
import { t } from '../../../../shared/i18n';
import {
  STANDARD_ERROR_ABI,
  TOKEN_CUSTOM_ERROR_ABI,
  ERC6093_ERROR_ABI,
  RESTRICTED_TRANSFER_MESSAGE,
  ERROR_CODE_ALIASES,
  ROUTE_ERROR_PATTERN,
  DELTA_ERROR_PATTERN,
  ADAPTER_PREFIX_PATTERN,
  COMMON_ERROR_MESSAGES,
  COMMON_CUSTOM_ERROR_CODES,
} from './contract-error-catalog';

export interface ContractErrorResolution {
  code?: string;
  message: string;
  rawReason?: string;
  selector?: `0x${string}`;
}

interface ContractErrorDefinition {
  abi: Abi;
  messages: Record<string, string>;
  codes: Record<string, string>;
  hashedReasons?: Record<string, string>;
  quoteMessages?: Record<string, string>;
  resolveDecoded?: (name: string, args?: readonly unknown[], data?: Hex) => ContractErrorResolution | undefined;
}

/** Shared traversal and sanitization; each trading mode supplies its own ABI and vocabulary. */
export function createContractErrorDecoder(options: ContractErrorDefinition) {
  const CONTRACT_ERROR_ABI = [...STANDARD_ERROR_ABI, ...TOKEN_CUSTOM_ERROR_ABI, ...ERC6093_ERROR_ABI, ...options.abi];
  const CONTRACT_ERROR_MESSAGES = { ...COMMON_ERROR_MESSAGES, ...options.messages };
  const CUSTOM_ERROR_CODES = { ...COMMON_CUSTOM_ERROR_CODES, ...options.codes };
  const HASHED_QUOTE_REASONS = options.hashedReasons ?? {};
  const quoteMessages = options.quoteMessages ?? {};

  const HEX_DATA_PATTERN = /^0x[0-9a-fA-F]+$/;

  const MAX_REASON_LENGTH = 240;

  function collectValues(
    value: unknown,
    depth = 0,
    seen = new Set<object>()): unknown[] {
    if (depth > 7 || value == null) return [];
    if (typeof value !== 'object') return [value];
    if (seen.has(value)) return [];
    seen.add(value);

    const record = value as Record<string, unknown>;
    const priorityKeys = [
      'cause',
      'error',
      'originalError',
      'rpcError',
      'innerError',
      'data',
      'raw',
      'details',
      'shortMessage',
      'message',
      'reason',
      'errorName',
      'body',
    ];
    const values: unknown[] = [];
    for (const key of priorityKeys) {
      if (key in record) values.push(...collectValues(record[key], depth + 1, seen));
    }
    return values;
  }

  function decodeAsciiBytes32(value: string): string | undefined {
    if (!/^0x(?:[0-9a-fA-F]{2}){1,}$/.test(value)) return undefined;
    let result = '';
    for (let index = 2;index < value.length;index += 2) {
      const byte = Number.parseInt(value.slice(index, index + 2), 16);
      if (byte === 0) break;
      if (byte < 32 || byte > 126) return undefined;
      result += String.fromCharCode(byte);
    }
    return result || undefined;
  }

  function sanitizeReason(value: string): string | undefined {
    const compact = value
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/https?:\/\/\S+/gi, '[RPC]')
      .trim();
    if (!compact || compact.length > MAX_REASON_LENGTH || HEX_DATA_PATTERN.test(compact)) {
      return undefined;
    }
    if (/^(?:error|(?:execution|transaction) reverted|revert(?:ed)?|vm execution (?:error|reverted))[.!]?$/i.test(compact)) {
      return undefined;
    }
    if (/^(?:version\s*:\s*)?(?:viem|wagmi)@[\w.-]+[.!]?$/i.test(compact)) return undefined;
    if (
      /request arguments|signed transaction|raw transaction|(?:^|\s)(?:from|to|data|input|calldata)\s*:\s*0x|0x[0-9a-f]{64,}/i.test(
        compact,
      )
    ) {
      return undefined;
    }
    return compact;
  }

  function getMessageKey(code: string): string | undefined {
    if (code in CONTRACT_ERROR_MESSAGES) {
      return CONTRACT_ERROR_MESSAGES[code as keyof typeof CONTRACT_ERROR_MESSAGES];
    }
    if (ROUTE_ERROR_PATTERN.test(code)) {
      return 'The trading route is outdated or unavailable. Request a fresh quote.';
    }
    if (DELTA_ERROR_PATTERN.test(code)) {
      return RESTRICTED_TRANSFER_MESSAGE;
    }
    return undefined;
  }

  function getQuoteMessageKey(code: string): string | undefined {
    return code in quoteMessages
      ? quoteMessages[code as keyof typeof quoteMessages]
      : undefined;
  }

  function makeResolution(
    code: string,
    messageKey: string,
    rawReason?: string,
    selector?: `0x${string}`,
  ): ContractErrorResolution {
    return {
      code,
      message: t(messageKey),
      ...(rawReason ? { rawReason } : {}),
      ...(selector ? { selector } : {}),
    };
  }

  function normalizeReason(reason: string): string {
    const withoutPrefix = reason.trim().replace(ADAPTER_PREFIX_PATTERN, '');
    const normalized = withoutPrefix.replace(/[\s-]+/g, '_').toUpperCase();
    return ERROR_CODE_ALIASES[normalized] ?? normalized;
  }

  function decodeReason(reason?: string): string | undefined {
    if (!reason) return undefined;
    const trimmed = reason.trim();
    const hashed = HASHED_QUOTE_REASONS[trimmed.toLowerCase()];
    if (hashed) return hashed;

    const decodedAscii = decodeAsciiBytes32(trimmed);
    const candidate = decodedAscii ?? trimmed;
    if (HEX_DATA_PATTERN.test(candidate)) return undefined;
    const code = normalizeReason(candidate);
    return getQuoteMessageKey(code) || getMessageKey(code) ? code : undefined;
  }

  function resolveKnownReason(
    reason: string,
    preferQuoteMessage = false,
  ): ContractErrorResolution | undefined {
    const sanitized = sanitizeReason(reason.replace(/^with reason(?: string)?\s*:\s*/i, ''));
    if (!sanitized) return undefined;

    const pancakeReason = sanitized.toUpperCase();
    if (/INVALID OPCODE/i.test(sanitized)) {
      return {
        code: 'INVALID_OPCODE',
        message: t('The contract executed an invalid opcode and reverted.'),
        rawReason: sanitized,
      };
    }
    if (/Pancake:\s*TRANSFER_FROM_FAILED/i.test(sanitized)) {
      return makeResolution(
        'SAFE_ERC20_TRANSFER_FROM',
        'The DEX could not pull the input token. The token allowance may be insufficient or the token may restrict transfers.',
        sanitized,
      );
    }
    if (/Pancake:\s*TRANSFER_FAILED/i.test(sanitized)) {
      return makeResolution(
        'SAFE_ERC20_TRANSFER',
        'The transaction could not execute correctly. One of the tokens in the swap may have a problem. Try adjusting the slippage limit or swap amount.',
        sanitized,
      );
    }
    if (/^(?:with reason:\s*)?PGA:\s*NOTSTARTED$/i.test(sanitized)) {
      return makeResolution(
        'PGP_PAIR_NOT_STARTED',
        'The selected pair has not started trading yet.',
        sanitized,
      );
    }
    if (/^(?:with reason:\s*)?PGA:\s*K$/i.test(sanitized)) {
      return makeResolution(
        'PGP_POOL_INVARIANT',
        CONTRACT_ERROR_MESSAGES.ZERO_RESERVES,
        sanitized,
      );
    }
    if (/INSUFFICIENT_OUTPUT_AMOUNT|TOO_LITTLE_RECEIVED/i.test(pancakeReason)) {
      return makeResolution('INSUFFICIENT_OUTPUT', CONTRACT_ERROR_MESSAGES.INSUFFICIENT_OUTPUT, sanitized);
    }
    if (/EXCESSIVE_INPUT_AMOUNT|TOO_MUCH_REQUESTED/i.test(pancakeReason)) {
      return makeResolution('MAX_AMOUNT_IN_EXCEEDED', CONTRACT_ERROR_MESSAGES.MAX_AMOUNT_IN_EXCEEDED, sanitized);
    }
    if (/INSUFFICIENT ALLOWANCE|ALLOWANCE EXCEEDED/i.test(pancakeReason)) {
      return makeResolution(
        'TOKEN_ALLOWANCE_INSUFFICIENT',
        CONTRACT_ERROR_MESSAGES.TOKEN_ALLOWANCE_INSUFFICIENT,
        sanitized,
      );
    }

    const withoutDexPrefix = sanitized.replace(/^(?:Pancake|UniswapV2Router):\s*/i, '');
    const decoded = decodeReason(withoutDexPrefix);
    if (!decoded) return undefined;
    const messageKey = !preferQuoteMessage || ADAPTER_PREFIX_PATTERN.test(withoutDexPrefix)
      ? getMessageKey(decoded)
      : getQuoteMessageKey(decoded) ?? getMessageKey(decoded);
    return messageKey ? makeResolution(decoded, messageKey, sanitized) : undefined;
  }

  function decodeRevertData(value: string):
    | { errorName: string; args?: readonly unknown[]; data: Hex; }
    | undefined {
    if (!HEX_DATA_PATTERN.test(value) || value.length < 10 || value.length % 2 !== 0) {
      return undefined;
    }
    try {
      const decoded = decodeErrorResult({ abi: CONTRACT_ERROR_ABI, data: value as Hex });
      return {
        errorName: decoded.errorName,
        args: decoded.args as readonly unknown[] | undefined,
        data: value as Hex,
      };
    } catch {
      return undefined;
    }
  }

  function findContextualRevertData(error: unknown): Hex | undefined {
    const walk = (
      value: unknown,
      context: boolean,
      depth: number,
      seen: Set<object>): Hex | undefined => {
      if (depth > 7 || value == null) return undefined;
      if (typeof value === 'string') {
        return context && HEX_DATA_PATTERN.test(value) && value.length >= 10
          ? (value as Hex)
          : undefined;
      }
      if (typeof value !== 'object' || seen.has(value)) return undefined;
      seen.add(value);

      const record = value as Record<string, unknown>;
      const isRevertContext =
        context ||
        [record.message, record.shortMessage, record.details].some(
          (text) => typeof text === 'string' && /revert|execution error|call exception/i.test(text),
        );
      for (const key of [
        'cause',
        'error',
        'originalError',
        'rpcError',
        'innerError',
        'data',
        'raw',
        'details',
        'body',
      ]) {
        if (!(key in record)) continue;
        const result = walk(record[key], isRevertContext || key === 'data', depth + 1, seen);
        if (result) return result;
      }
      return undefined;
    };

    return walk(error, false, 0, new Set<object>());
  }

  function formatPanicMessage(code: bigint | undefined): string {
    const panicCode = code == null ? 'unknown' : `0x${code.toString(16).padStart(2, '0')}`;
    switch (code) {
      case 0x01n:
        return t('The contract failed an internal assertion (Panic {{code}}).', { code: panicCode });
      case 0x11n:
        return t('The contract encountered an arithmetic overflow or underflow (Panic {{code}}).', {
          code: panicCode,
        });
      case 0x12n:
        return t('The contract attempted to divide by zero (Panic {{code}}).', { code: panicCode });
      case 0x21n:
        return t('The contract converted an invalid value to an enum (Panic {{code}}).', {
          code: panicCode,
        });
      case 0x22n:
        return t('The contract encountered invalid encoded storage data (Panic {{code}}).', {
          code: panicCode,
        });
      case 0x31n:
        return t('The contract attempted to remove an item from an empty array (Panic {{code}}).', {
          code: panicCode,
        });
      case 0x32n:
        return t('The contract accessed an array outside its bounds (Panic {{code}}).', {
          code: panicCode,
        });
      case 0x41n:
        return t('The contract could not allocate the requested memory (Panic {{code}}).', {
          code: panicCode,
        });
      case 0x51n:
        return t('The contract called an uninitialized internal function (Panic {{code}}).', {
          code: panicCode,
        });
      default:
        return t('The contract triggered a Solidity panic ({{code}}).', { code: panicCode });
    }
  }

  function resolveDecodedError(
    errorName: string,
    args: readonly unknown[] | undefined,
    data?: Hex,
  ): ContractErrorResolution | undefined {
    if (errorName === 'Error') {
      const reason = typeof args?.[0] === 'string' ? args[0] : undefined;
      const known = reason ? resolveKnownReason(reason) : undefined;
      if (known) return data ? { ...known, selector: data.slice(0, 10) as `0x${string}` } : known;
      const safeReason = reason ? sanitizeReason(reason) : undefined;
      if (!safeReason) return undefined;
      return {
        code: 'CONTRACT_REVERT',
        message: t('Contract execution reverted: {{reason}}', { reason: safeReason }),
        rawReason: safeReason,
        ...(data ? { selector: data.slice(0, 10) as `0x${string}` } : {}),
      };
    }

    if (errorName === 'Panic') {
      const panicValue = typeof args?.[0] === 'bigint' ? args[0] : undefined;
      const panicCode = panicValue == null ? 'unknown' : `0x${panicValue.toString(16).padStart(2, '0')}`;
      return {
        code: `PANIC_${panicCode}`,
        message: formatPanicMessage(panicValue),
        ...(data ? { selector: data.slice(0, 10) as `0x${string}` } : {}),
      };
    }

    const specific = options.resolveDecoded?.(errorName, args, data);
    if (specific) return specific;

    const code = CUSTOM_ERROR_CODES[errorName];
    if (!code) return undefined;
    const messageKey = getMessageKey(code);
    return messageKey
      ? makeResolution(code, messageKey, errorName, data?.slice(0, 10) as `0x${string}` | undefined)
      : undefined;
  }

  function resolve(
    errorOrReason: unknown,
  ): ContractErrorResolution | undefined {
    if (typeof errorOrReason === 'string') {
      const decodedData = decodeRevertData(errorOrReason);
      if (decodedData) {
        return resolveDecodedError(decodedData.errorName, decodedData.args, decodedData.data);
      }
      const known = resolveKnownReason(errorOrReason, true);
      if (known) return known;
      const reasonMatch = errorOrReason.match(
        /(?:execution reverted|reverted with reason string|reason)[:\s]+["']?([^"'|;]+)/i,
      );
      if (!reasonMatch?.[1] || /^without (?:a )?reason(?: string)?\.?$/i.test(reasonMatch[1].trim())) {
        return undefined;
      }
      const nestedKnown = resolveKnownReason(reasonMatch[1]);
      if (nestedKnown) return nestedKnown;
      const safeReason = sanitizeReason(reasonMatch[1]);
      return safeReason
        ? {
          code: 'CONTRACT_REVERT',
          message: t('Contract execution reverted: {{reason}}', { reason: safeReason }),
          rawReason: safeReason,
        }
        : undefined;
    }

    const values = collectValues(errorOrReason);

    for (const value of values) {
      if (typeof value !== 'string') continue;
      const decodedData = decodeRevertData(value);
      if (!decodedData) continue;
      const resolution = resolveDecodedError(decodedData.errorName, decodedData.args, decodedData.data);
      if (resolution) return resolution;
    }

    for (const value of values) {
      if (typeof value !== 'string') continue;
      if (value in CUSTOM_ERROR_CODES) {
        const resolution = resolveDecodedError(value, undefined);
        if (resolution) return resolution;
      }
    }

    const combinedText = values.filter((value): value is string => typeof value === 'string').join(' | ');
    const reasonMatch = combinedText.match(
      /(?:execution reverted|reverted with reason string|reason)[:\s]+["']?([^"'|;]+)/i,
    );
    if (reasonMatch?.[1]) {
      if (/^without (?:a )?reason(?: string)?\.?$/i.test(reasonMatch[1].trim())) {
        return undefined;
      }
      const known = resolveKnownReason(reasonMatch[1]);
      if (known) return known;
      const safeReason = sanitizeReason(reasonMatch[1]);
      if (safeReason) {
        return {
          code: 'CONTRACT_REVERT',
          message: t('Contract execution reverted: {{reason}}', { reason: safeReason }),
          rawReason: safeReason,
        };
      }
    }

    for (const value of values) {
      if (typeof value !== 'string') continue;
      const known = resolveKnownReason(value, true);
      if (known) return known;
    }

    const revertData = findContextualRevertData(errorOrReason);
    if (revertData && revertData.length >= 10) {
      const selector = revertData.slice(0, 10) as `0x${string}`;
      return {
        code: 'UNKNOWN_CUSTOM_ERROR',
        message: t('The contract reverted with an unknown custom error (selector {{selector}}).', {
          selector,
        }),
        selector,
      };
    }

    return undefined;
  }

  function format(errorOrReason: unknown): string | undefined {
    return resolve(errorOrReason)?.message;
  }

  return { normalizeReason, decodeReason, resolve, format };
}
