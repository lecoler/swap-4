import { describe, expect, it } from 'vitest';
import {
  calculateFirstQuoteDurations,
  findOverlappingBackgroundFeatures,
  summarizeMeasuredRequestWindow,
} from '../../scripts/performance/first-quote-measurement.mjs';

describe('first quote measurement helpers', () => {
  it('calculates quote milestones relative to the valid amount input', () => {
    expect(calculateFirstQuoteDurations({
      inputStartMs: 1_000,
      firstLocalScriptStartMs: 1_025,
      firstRpcStartMs: 1_140,
      quoteDisplayedMs: 1_900,
      actionReadyMs: 2_050,
    })).toEqual({
      inputToFirstLocalScriptMs: 25,
      inputToFirstRpcMs: 140,
      inputToQuoteDisplayedMs: 900,
      inputToActionReadyMs: 1_050,
      quoteDisplayedToActionReadyMs: 150,
    });
  });

  it('summarizes only requests that start inside the selected window', () => {
    const summary = summarizeMeasuredRequestWindow([
      {
        atMs: 90,
        isLocal: true,
        isRpc: false,
        isHttpApi: false,
        resourceType: 'script',
        encodedBodySize: 100,
      },
      {
        atMs: 120,
        isLocal: true,
        isRpc: false,
        isHttpApi: false,
        resourceType: 'script',
        encodedBodySize: 250,
      },
      {
        atMs: 140,
        isLocal: false,
        isRpc: true,
        isHttpApi: false,
        resourceType: 'fetch',
      },
      {
        atMs: 220,
        isLocal: false,
        isRpc: false,
        isHttpApi: true,
        resourceType: 'fetch',
      },
    ], 100, 200);

    expect(summary).toMatchObject({
      total: 2,
      local: 1,
      scripts: 1,
      rpc: 1,
      httpApi: 0,
      encodedLocalScriptBytes: 250,
    });
  });

  it('labels delayed features and full RPC probes that overlap the quote window', () => {
    expect(findOverlappingBackgroundFeatures([
      { url: 'http://localhost/assets/token-ranking-feature.js', rpcCalls: [] },
      { url: 'https://rpc.example', rpcCalls: [{ method: 'eth_blockNumber' }] },
      { url: 'http://localhost/assets/swap-refresh-runtime.js', rpcCalls: [] },
    ])).toEqual(['full-rpc-probe', 'ranking']);
  });
});
