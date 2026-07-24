const HASHED_QUOTE_REASONS: Readonly<Record<string, string>> = {
  '0x43ceea6f992e31816a133068657288eeeaff1b411bf054da0fac97f082e78649':
    'NATIVE_LANE_PAUSED',
  '0xd4d22412d03220aa70219850fa3af5fa5a9d588a080fb1c788eee96f63009872':
    'UNSUPPORTED_EXACT_OUTPUT_PROTOCOL',
  '0xa580c248ace569dffbbb19d9b73358c325d85f76cb45a7719869dac8696e4684':
    'PROVEN_BELOW_FLOOR',
};

const HEX_BYTES32_PATTERN = /^0x[0-9a-f]{64}$/i;
const ADAPTER_PREFIX_PATTERN = /^(?:ONCHAIN_(?:V2_PAIR|V2|V3|UNIV3|INF|UNIV4)):/i;

function decodeAsciiBytes32(value: string): string | undefined {
  if (!HEX_BYTES32_PATTERN.test(value)) return undefined;
  let result = '';
  for (let index = 2; index < value.length; index += 2) {
    const byte = Number.parseInt(value.slice(index, index + 2), 16);
    if (byte === 0) break;
    if (byte < 32 || byte > 126) return undefined;
    result += String.fromCharCode(byte);
  }
  return result || undefined;
}

/**
 * QuoteEngine 的失败 reason 是 bytes32 文本或固定 hash。询价成功热路径只需
 * 做这一层轻量解码，完整 Solidity/custom-error 解析继续由 errors runtime
 * 按失败场景加载，避免 Seed Quote 预热把整套错误字典带入后台加载窗口。
 */
export function decodeQuoteFailureReason(reason?: string): string | undefined {
  if (!reason) return undefined;
  const trimmed = reason.trim();
  const hashed = HASHED_QUOTE_REASONS[trimmed.toLowerCase()];
  if (hashed) return hashed;
  const decoded = decodeAsciiBytes32(trimmed);
  if (!decoded) return undefined;
  return decoded
    .trim()
    .replace(ADAPTER_PREFIX_PATTERN, '')
    .replace(/[\s-]+/g, '_')
    .toUpperCase() || undefined;
}
