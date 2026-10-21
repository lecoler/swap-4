import type { Address, Hex } from 'viem';
import type { RouteQuote } from './types';
import type { HistoryRoute } from './history-route';

type WireSegment = {
  segment: RouteQuote['plan']['segments'][number]['segment'];
  fundingAmount: string; amountInMax: string; amountOut: string;
};
export type WireQuote = Omit<RouteQuote, 'amountIn' | 'amountOut' | 'feeAmount' | 'plan'> & {
  amountIn: string; amountOut: string; feeAmount: string;
  plan: { feeNode: string; segments: WireSegment[] };
};
type Envelope = { version: 1; requestId: string; sequence: number };
export type QuoteStreamEvent = Envelope & (
  { type: 'quote'; routeId: Hex; quote: WireQuote; quotedAt: number; expiresAt: number; blockNumber?: string }
  | { type: 'history'; routeId: Hex; route: HistoryRoute }
  | { type: 'end'; complete: boolean; sourcesComplete: boolean; evaluationComplete: boolean; hasQuote: boolean }
  | { type: 'error'; code: 'QUOTE_FAILED' | 'SOURCE_PREPARATION_FAILED' }
);
export function encodeQuote(q: RouteQuote): WireQuote {
  return { ...q, amountIn: q.amountIn.toString(), amountOut: q.amountOut.toString(), feeAmount: q.feeAmount.toString(),
    plan: { feeNode: q.plan.feeNode.toString(), segments: q.plan.segments.map(s => ({
      ...s, fundingAmount: s.fundingAmount.toString(), amountInMax: s.amountInMax.toString(), amountOut: s.amountOut.toString(),
    })) } };
}
const uint = (v: unknown): bigint => {
  if (typeof v !== 'string' || !/^(0|[1-9]\d{0,77})$/.test(v) || BigInt(v) >= 1n << 256n) throw Error('QUOTE_STREAM_UINT');
  return BigInt(v);
};
const address = (v: unknown): v is Address => typeof v === 'string' && /^0x[\da-f]{40}$/i.test(v);
const hex = (v: unknown): v is Hex => typeof v === 'string' && /^0x(?:[\da-f]{2})*$/i.test(v) && v.length <= 16386;
/** Explicit integer conversion; addresses and arbitrary adapter bytes never pass through a generic reviver. */
export function decodeQuote(q: WireQuote): RouteQuote {
  if (!q || !address(q.feeToken) || !q.plan || !Array.isArray(q.plan.segments)
    || q.plan.segments.length < 1 || q.plan.segments.length > 8) throw Error('QUOTE_STREAM_PLAN');
  return { amountIn: uint(q.amountIn), amountOut: uint(q.amountOut), feeAmount: uint(q.feeAmount), feeToken: q.feeToken,
    plan: { feeNode: uint(q.plan.feeNode), segments: q.plan.segments.map(s => {
      const p = s?.segment?.params;
      if (!s?.segment || !address(s.segment.adapter) || !p || !Array.isArray(p.tokens) || p.tokens.length < 2 || p.tokens.length > 9
        || !p.tokens.every(address) || !Array.isArray(p.hopData) || p.hopData.length !== p.tokens.length - 1
        || !p.hopData.every(hex) || !address(p.recipient) || !hex(p.context)) throw Error('QUOTE_STREAM_PLAN');
      return { segment: s.segment, fundingAmount: uint(s.fundingAmount), amountInMax: uint(s.amountInMax), amountOut: uint(s.amountOut) };
    }) } };
}
