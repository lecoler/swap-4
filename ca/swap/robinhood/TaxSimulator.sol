// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T} from "./SwapTypes.sol";
import {SwapAssets} from "./SwapAssets.sol";

interface ITaxExecutor {
    function swapExactInput(T.SwapRequest calldata request) external payable returns (T.SwapResult memory);
    function swapExactOutput(T.SwapRequest calldata request) external payable returns (T.SwapResult memory);
}
interface ITaxQuoter {
    function executor() external view returns (address);
    function requoteFixedExactInput(T.ExecutionPlan calldata plan, uint256 amount, T.QuoteContext calldata context)
        external returns (T.RouteQuote memory);
    function requoteFixedExactOutput(T.ExecutionPlan calldata plan, uint256 amount, T.QuoteContext calldata context)
        external returns (T.RouteQuote memory);
}

/// @notice Independent sample measurements. Every public probe reverts, including successful probes.
/// Account-specific EI/EO validation still uses the executor directly with the user's actual request.
contract TaxSimulator {
    struct Funding {
        uint256 nativeAmount;
        T.ExecutionPlan plan; // Native -> input token; empty only for native input.
    }
    struct PathRequest {
        address tokenIn;
        address tokenOut;
        Funding funding;
        T.ExecutionPlan plan;
        bool exactOutput;
        uint256 amountOut; // EO target; ignored for EI, which spends the acquired sample.
        uint256 gasLimit;
    }
    struct TransferRequest {
        address token;
        address recipient;
        Funding funding;
        uint256 gasLimit;
    }
    struct PathResult {
        uint256 expectedInput;
        uint256 expectedOutput;
        T.SwapResult actual;
        uint256 deductionBps; // EI: output shortfall; EO: extra input. Not a token buy/sell tax.
    }
    struct TransferResult {
        uint256 acquired;
        uint256 sent;
        uint256 received;
        uint256 taxBps;
    }

    error Unauthorized();
    error InvalidProbe();
    error ProbeFailed(uint8 stage);
    error SimulationUnavailable(bytes4 selector, bytes32 reasonHash);
    error PathTaxResult(bytes32 requestHash, PathResult result);
    error TransferTaxResult(bytes32 requestHash, TransferResult result);

    address public immutable owner;
    address public immutable executor;
    address public immutable quoter;
    uint256 public constant MAX_PROBE_GAS = 20_000_000;
    uint256 private constant MAX_RESULT_BYTES = 32768;

    constructor(address owner_, address executor_, address quoter_) payable {
        if (owner_ == address(0) || executor_.code.length == 0 || quoter_.code.length == 0
            || ITaxQuoter(quoter_).executor() != executor_) revert InvalidProbe();
        owner = owner_; executor = executor_; quoter = quoter_;
    }
    receive() external payable {}

    function rescue(address token, address recipient, uint256 amount) external {
        if (msg.sender != owner) revert Unauthorized();
        if (recipient == address(0) || recipient == address(this)) revert InvalidProbe();
        SwapAssets.send(token, recipient, amount);
    }

    function simulatePathTax(PathRequest calldata request) external {
        bytes memory result = _attempt(abi.encodeCall(this.runPath, (request)), request.gasLimit);
        revert PathTaxResult(keccak256(abi.encode(request)), abi.decode(result, (PathResult)));
    }
    function simulateTransferTax(TransferRequest calldata request) external {
        bytes memory result = _attempt(abi.encodeCall(this.runTransfer, (request)), request.gasLimit);
        revert TransferTaxResult(keccak256(abi.encode(request)), abi.decode(result, (TransferResult)));
    }

    // Self-call boundary prevents a protocol's forged result error from becoming valid probe evidence.
    function _attempt(bytes memory data, uint256 budget) private returns (bytes memory result) {
        if (budget == 0 || budget > MAX_PROBE_GAS || gasleft() < budget + budget / 63 + 150000) revert InvalidProbe();
        bool ok; uint256 size; address target = address(this);
        assembly ("memory-safe") {
            ok := call(budget, target, 0, add(data, 32), mload(data), 0, 0)
            size := returndatasize()
        }
        if (size > MAX_RESULT_BYTES) revert SimulationUnavailable(bytes4(0), bytes32(size));
        result = new bytes(size);
        assembly ("memory-safe") { returndatacopy(add(result, 32), 0, size) }
        if (!ok) revert SimulationUnavailable(size >= 4 ? bytes4(result) : bytes4(0), keccak256(result));
    }

    function runPath(PathRequest calldata request) external returns (PathResult memory result) {
        if (msg.sender != address(this)) revert Unauthorized();
        if (request.tokenIn == request.tokenOut || request.plan.segments.length == 0) revert InvalidProbe();
        uint256 acquired = _fund(request.tokenIn, request.funding);
        T.RouteQuote memory quote = _quote(request.plan, request.exactOutput ? request.amountOut : acquired, request.exactOutput);
        if (quote.amountIn == 0 || quote.amountOut == 0 || quote.amountIn > acquired) revert ProbeFailed(2);
        _endpoints(quote.plan, request.tokenIn, request.tokenOut);
        if (request.tokenIn != address(0)) SwapAssets.approve(request.tokenIn, executor, acquired);
        T.SwapRequest memory swap = T.SwapRequest(request.tokenIn, request.tokenOut, address(this),
            request.exactOutput ? request.amountOut : acquired, request.exactOutput ? acquired : 1, quote.plan);
        result.expectedInput = quote.amountIn; result.expectedOutput = quote.amountOut;
        result.actual = _swap(swap, request.exactOutput);
        if (result.actual.amountOutReceived == 0 || result.actual.inputDebited > acquired
            || result.actual.inputRefundReceived > result.actual.inputDebited
            || result.actual.amountInSpent != result.actual.inputDebited - result.actual.inputRefundReceived) revert ProbeFailed(3);
        if (request.exactOutput) {
            if (result.actual.amountOutReceived < request.amountOut) revert ProbeFailed(3);
            result.deductionBps = _extra(result.actual.amountInSpent, quote.amountIn);
        } else result.deductionBps = _shortfall(result.actual.amountOutReceived, quote.amountOut);
    }

    function runTransfer(TransferRequest calldata request) external returns (TransferResult memory result) {
        if (msg.sender != address(this)) revert Unauthorized();
        if (request.token == address(0) || request.recipient == address(0) || request.recipient == address(this)) revert InvalidProbe();
        result.acquired = _fund(request.token, request.funding);
        result.sent = result.acquired / 10;
        if (result.sent == 0) revert ProbeFailed(4);
        uint256 beforeBalance = SwapAssets.balance(request.token, request.recipient);
        SwapAssets.send(request.token, request.recipient, result.sent);
        uint256 afterBalance = SwapAssets.balance(request.token, request.recipient);
        if (afterBalance < beforeBalance) revert ProbeFailed(4);
        result.received = afterBalance - beforeBalance;
        result.taxBps = _shortfall(result.received, result.sent);
    }

    function _fund(address token, Funding calldata funding) private returns (uint256 acquired) {
        if (funding.nativeAmount == 0 || funding.nativeAmount > address(this).balance) revert ProbeFailed(1);
        if (token == address(0)) {
            if (funding.plan.segments.length != 0) revert InvalidProbe();
            return funding.nativeAmount;
        }
        _endpoints(funding.plan, address(0), token);
        uint256 beforeBalance = SwapAssets.balance(token, address(this));
        T.RouteQuote memory quote = _quote(funding.plan, funding.nativeAmount, false);
        _swap(T.SwapRequest(address(0), token, address(this), funding.nativeAmount, 1, quote.plan), false);
        uint256 afterBalance = SwapAssets.balance(token, address(this));
        if (afterBalance <= beforeBalance) revert ProbeFailed(1);
        return afterBalance - beforeBalance;
    }
    function _quote(T.ExecutionPlan calldata plan, uint256 amount, bool eo) private returns (T.RouteQuote memory) {
        T.QuoteContext memory context = T.QuoteContext(address(this), 0, 0, 0);
        return eo ? ITaxQuoter(quoter).requoteFixedExactOutput(plan, amount, context)
            : ITaxQuoter(quoter).requoteFixedExactInput(plan, amount, context);
    }
    function _swap(T.SwapRequest memory request, bool eo) private returns (T.SwapResult memory) {
        uint256 value = request.tokenIn == address(0) ? (eo ? request.limit : request.amount) : 0;
        return eo ? ITaxExecutor(executor).swapExactOutput{value: value}(request)
            : ITaxExecutor(executor).swapExactInput{value: value}(request);
    }
    function _endpoints(T.ExecutionPlan memory plan, address tokenIn, address tokenOut) private pure {
        uint256 n = plan.segments.length;
        if (n == 0) revert InvalidProbe();
        address[] memory first = plan.segments[0].segment.params.tokens;
        address[] memory last = plan.segments[n - 1].segment.params.tokens;
        if (first.length < 2 || last.length < 2 || first[0] != tokenIn || last[last.length - 1] != tokenOut) revert InvalidProbe();
    }
    function _extra(uint256 actual, uint256 expected) private pure returns (uint256) {
        if (actual <= expected) return 0;
        uint256 difference = actual - expected;
        // Difference/expected is allowed to exceed 100%; do not clamp EO cost to a token tax.
        return difference / expected * 10000 + ((difference % expected) * 10000 + expected - 1) / expected;
    }
    function _shortfall(uint256 actual, uint256 expected) private pure returns (uint256) {
        if (actual >= expected) return 0;
        uint256 loss = expected - actual;
        return (loss * 10000 + expected - 1) / expected;
    }
}
