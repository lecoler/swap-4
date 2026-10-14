// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

library SwapTypes {
    enum Protocol { V2, V3, V4, Internal, InfinityCL, InfinityBin }
    enum FundingMode { Prepay, Callback, Native, Approval }
    enum QuoteStatus { SUCCESS, NO_ROUTE, ALL_QUOTES_FAILED, INCOMPLETE }

    struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }
    struct Pool {
        Protocol protocol;
        address source;
        address reader;
        address pool;
        PoolKey key;
        uint256 sourceIndex;
    }
    struct V2Source { address factory; }
    struct V3Source { address factory; uint24[] feeTiers; }
    struct V4Template { uint24 fee; int24 tickSpacing; address hooks; }
    struct V4Source { address manager; address stateView; V4Template[] templates; }
    struct DiscoveryRequest {
        address tokenIn;
        address tokenOut;
        address[] intermediates;
        uint256 maxHops;
        address wrappedNative;
        V2Source[] v2Sources;
        V3Source[] v3Sources;
        V4Source[] v4Sources;
    }
    struct Boundary {
        bool enabled;
        bool internalMarket;
        address tokenIn;
        address tokenOut;
        Pool pool;
        address adapter;
        bytes data;
    }
    struct DiscoveryFailure { address source; address token0; address token1; bytes parameters; bytes reason; }
    struct Candidates {
        Pool[] pools;
        uint256[] depths;
        uint8[] depthStates; // 1 = read, 2 = zero, 3 = read failed (not a measured zero).
        bool liquidityFiltered;
        address tokenIn;
        address tokenOut;
        address[] currencies;
        uint256 maxHops;
        address wrappedNative;
        Boundary first;
        Boundary last;
        bool hasRoute;
        bool discoveryComplete;
        DiscoveryFailure[] failures;
    }
    struct Binding { address adapter; bytes forwardHookData; bytes reverseHookData; bytes forwardContext; bytes reverseContext; }

    struct SegmentParams { address[] tokens; bytes[] hopData; address recipient; bytes context; }
    struct RouteSegment { address adapter; SegmentParams params; }
    struct QuoteEdge { address tokenIn; address tokenOut; address adapter; bytes data; bytes context; Protocol protocol; bytes32 id; bool largest; }
    struct QuoteLeg { address tokenIn; address tokenOut; address adapter; bytes data; bytes context; Protocol protocol; }
    struct AssetAmount { address token; uint256 amount; }
    struct SegmentAmounts { uint256 amountInSpent; uint256 amountOutReceived; AssetAmount[] refunds; }
    struct FundingPlan { FundingMode mode; address target; }
    struct FundingReceipt { uint256 sourceDebit; uint256 received; uint256 targetBaseline; }
    struct SegmentPlan { RouteSegment segment; uint256 fundingAmount; uint256 amountInMax; uint256 amountOut; }
    struct ExecutionPlan { SegmentPlan[] segments; uint256 feeNode; }
    struct SwapRequest {
        address tokenIn;
        address tokenOut;
        address recipient;
        uint256 amount;
        uint256 limit;
        ExecutionPlan plan;
    }
    struct SwapResult {
        uint256 inputDebited;
        uint256 inputRefundReceived;
        uint256 amountInSpent;
        uint256 amountOutReceived;
        address feeToken;
        uint256 feeReceived;
        AssetAmount[] refunds;
    }
    struct FeeConfig { address recipient; uint256 bps; address[] tokens; }
    struct RouteQuote { ExecutionPlan plan; uint256 amountIn; uint256 amountOut; address feeToken; uint256 feeAmount; }
    struct QuoteContext { address recipient; uint16 finalTransferBps; uint16 feeCollectionBps; uint16 feePayoutBps; }

    // Rates describe actual transfers, not pool fees. Each protocol validates
    // which transfers exist; a netted V4 intermediate delta is not a transfer.
    struct TransferLoss { uint16 fundingBps; uint16[] outputBps; uint16[] paymentBps; }
    struct V2Hop { address pair; }
    struct V3Hop { address pool; uint24 fee; }
    struct V4Hop { PoolKey key; bytes hookData; }
}

interface ISwapAdapter {
    function getFundingPlan(SwapTypes.SegmentParams calldata segment, uint256 inputBudget)
        external view returns (SwapTypes.FundingPlan memory);
    function quoteExactInput(SwapTypes.SegmentParams calldata segment, uint256 amountIn)
        external returns (SwapTypes.SegmentAmounts memory);
    function quoteExactOutput(SwapTypes.SegmentParams calldata segment, uint256 amountOut)
        external returns (SwapTypes.SegmentAmounts memory);
    function executeExactInput(SwapTypes.SegmentParams calldata segment, uint256 amountIn, uint256 amountOutMin,
        SwapTypes.FundingReceipt calldata funding) external payable returns (SwapTypes.SegmentAmounts memory);
    function executeExactOutput(SwapTypes.SegmentParams calldata segment, uint256 amountOut, uint256 amountInMax,
        SwapTypes.FundingReceipt calldata funding) external payable returns (SwapTypes.SegmentAmounts memory);
}

interface ISwapFunding {
    function payActiveSegment(uint256 amount) external returns (SwapTypes.FundingReceipt memory);
    function getFeeConfig() external view returns (SwapTypes.FeeConfig memory);
    function wrappedNative() external view returns (address);
}

interface ISwapQuoteScope {
    function getQuoteScope(SwapTypes.SegmentParams calldata segment)
        external view returns (bytes32[] memory poolIds, address[] memory hooks);
}
