import { parseAbi } from 'viem';

export const V2_ROUTING_HANDLER_ABI = parseAbi([
  'function quoteBestV2Route((uint8 quoteKind,address router,address wrappedNative,address tokenIn,address tokenOut,uint256 amountSpecified,uint16 executionSlippageBps,bool nativeIn,bool nativeOut,address[] baseTokens) request) view returns ((uint8 status,(uint8 method,address router,uint256 quotedAmountIn,uint256 quotedAmountOut,uint256 amountIn,uint256 amountOut,uint256 amountOutMin,uint256 amountInMax,address[] path,uint256 value) swap,uint256[] amounts,uint256 candidateCount,uint256 failedCandidateCount) result)',
  'function quoteV2Path((uint8 quoteKind,address router,uint256 amountSpecified,uint16 executionSlippageBps,address[] path) request) view returns ((uint8 status,uint256 quotedAmountIn,uint256 quotedAmountOut,uint256 amountOutMin,uint256 amountInMax,uint256[] amounts) result)',
  'function getV2TokenUsdPrices((address router,(address token,uint8 decimals) targetToken,(address token,uint8 decimals)[] baseTokens)[] requests) view returns ((uint8 status,uint256 priceUsdX18,address[] path)[] results)',
]);

export const V2_ROUTER_SWAP_ABI = parseAbi([
  'function swapExactETHForTokensSupportingFeeOnTransferTokens(uint256 amountOutMin,address[] path,address to,uint256 deadline) payable',
  'function swapExactTokensForETHSupportingFeeOnTransferTokens(uint256 amountIn,uint256 amountOutMin,address[] path,address to,uint256 deadline)',
  'function swapExactTokensForTokensSupportingFeeOnTransferTokens(uint256 amountIn,uint256 amountOutMin,address[] path,address to,uint256 deadline)',
  'function swapETHForExactTokens(uint256 amountOut,address[] path,address to,uint256 deadline) payable returns (uint256[] amounts)',
  'function swapTokensForExactETH(uint256 amountOut,uint256 amountInMax,address[] path,address to,uint256 deadline) returns (uint256[] amounts)',
  'function swapTokensForExactTokens(uint256 amountOut,uint256 amountInMax,address[] path,address to,uint256 deadline) returns (uint256[] amounts)',
]);
