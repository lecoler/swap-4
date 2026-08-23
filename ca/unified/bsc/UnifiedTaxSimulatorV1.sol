// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {
    IERC20Minimal,
    IUnifiedV7Executor,
    IUnifiedV7QuoteFacade,
    SafeTokenV1,
    UnifiedV7Types
} from "./UnifiedV7Types.sol";

/// @notice BSC Exact-Input residual path-tax simulator. Every simulation deliberately reverts with its result.
contract UnifiedTaxSimulatorV1 {
    using SafeTokenV1 for address;

    enum FundingMode { STANDARD, CHILD }

    struct PathTaxRequest {
        address quoteFacade;
        address executor;
        address tokenIn;
        address tokenOut;
        uint16 slippageBps;
        FundingMode fundingMode;
        UnifiedV7Types.ExecutionPlan fundingSeedPlan;
        UnifiedV7Types.ChildRoutingHint[] fundingHints;
        UnifiedV7Types.ExecutionPlan pathSeedPlan;
        uint256 attemptGasLimit;
    }

    struct TransferTaxRequest {
        address quoteFacade;
        address executor;
        address token;
        address recipient;
        uint16 slippageBps;
        FundingMode fundingMode;
        UnifiedV7Types.ExecutionPlan fundingSeedPlan;
        UnifiedV7Types.ChildRoutingHint[] fundingHints;
        uint256 attemptGasLimit;
    }

    address private constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;
    uint256 public constant NATIVE_SAMPLE_AMOUNT = 0.001 ether;
    uint256 public constant TRANSFER_SAMPLE_BPS = 1000;
    uint256 private constant MAX_RETURN_BYTES = 131_072;
    uint256 private constant DEFAULT_ATTEMPT_GAS = 6_000_000;
    bytes32 private constant NATIVE_WRAP_ROUTE_HASH = keccak256("BSC_NATIVE_WRAP");

    address public immutable owner;

    error Unauthorized();
    error RescueFailed();
    error InvalidRequest();
    error SimulationUnavailable(uint8 stage, bytes4 failureSelector, bytes32 failureHash);
    error PathTaxSimulationResult(
        uint256 expectedUserAmountOut,
        uint256 actualUserAmountOut,
        uint256 uncoveredPathTaxBps,
        uint256 actualAmountInA,
        bytes32 fundingRouteHash,
        bytes32 pathRouteHash
    );
    error TransferTaxSimulationResult(
        uint256 transferSent,
        uint256 transferReceived,
        uint256 transferTaxBps,
        uint256 actualAmountInA,
        bytes32 fundingRouteHash,
        address recipient
    );

    constructor() { owner = msg.sender; }
    receive() external payable {}

    function rescueNative(address payable recipient, uint256 amount) external {
        if (msg.sender != owner) revert Unauthorized();
        if (recipient == address(0)) revert InvalidRequest();
        (bool ok,) = recipient.call{value: amount}("");
        if (!ok) revert RescueFailed();
    }

    function rescueToken(address token, address recipient, uint256 amount) external {
        if (msg.sender != owner) revert Unauthorized();
        if (token == address(0) || recipient == address(0) || !token.safeTransfer(recipient, amount)) revert RescueFailed();
    }

    function simulatePathTax(PathTaxRequest calldata request) external {
        _validateDependencies(request.quoteFacade, request.executor);
        if (
            request.tokenIn == address(0) || request.tokenOut == address(0)
                || request.tokenIn == request.tokenOut || request.pathSeedPlan.mainRoute.legs.length == 0
        ) revert InvalidRequest();

        (uint256 actualA, bytes32 fundingRouteHash) = _fundToken(
            request.quoteFacade,
            request.executor,
            request.tokenIn,
            request.slippageBps,
            request.fundingMode,
            request.fundingSeedPlan,
            request.fundingHints,
            request.attemptGasLimit
        );

        UnifiedV7Types.ExactInputRequest memory pathRequest = UnifiedV7Types.ExactInputRequest({
            tokenIn: request.tokenIn,
            tokenOut: request.tokenOut,
            amountIn: actualA,
            slippageBps: request.slippageBps
        });
        (bool ok, UnifiedV7Types.ExecutionPlan memory pathPlan) = _quoteCached(
            request.quoteFacade,
            pathRequest,
            request.pathSeedPlan
        );
        if (
            !ok || pathPlan.expectedUserAmountOut == 0
                || pathPlan.mainRoute.routeHash == bytes32(0)
                || pathPlan.mainRoute.routeHash != request.pathSeedPlan.mainRoute.routeHash
        ) revert SimulationUnavailable(2, bytes4(0), bytes32(0));

        if (!_forceApprove(request.tokenIn, request.executor, actualA)) revert SimulationUnavailable(3, bytes4(0), bytes32(0));
        uint256 beforeOut = _balanceOf(request.tokenOut, address(this));
        (bool swapOk, bytes4 failureSelector, bytes32 failureHash) = _execute(
            request.executor,
            pathRequest,
            pathPlan,
            address(this),
            1,
            _attemptGas(request.attemptGasLimit),
            0
        );
        uint256 afterOut = _balanceOf(request.tokenOut, address(this));
        if (!swapOk || afterOut <= beforeOut) revert SimulationUnavailable(3, failureSelector, failureHash);
        uint256 actualOut = afterOut - beforeOut;
        uint256 expectedOut = pathPlan.expectedUserAmountOut;
        uint256 residualBps = actualOut >= expectedOut
            ? 0
            : _ceilDiv((expectedOut - actualOut) * 10_000, expectedOut);
        if (residualBps > 10_000) residualBps = 10_000;

        revert PathTaxSimulationResult(
            expectedOut,
            actualOut,
            residualBps,
            actualA,
            fundingRouteHash,
            pathPlan.mainRoute.routeHash
        );
    }

    function simulateTransferTax(TransferTaxRequest calldata request) external {
        _validateDependencies(request.quoteFacade, request.executor);
        if (request.token == address(0) || request.recipient == address(0) || request.recipient == address(this)) {
            revert InvalidRequest();
        }

        (uint256 actualA, bytes32 fundingRouteHash) = _fundToken(
            request.quoteFacade,
            request.executor,
            request.token,
            request.slippageBps,
            request.fundingMode,
            request.fundingSeedPlan,
            request.fundingHints,
            request.attemptGasLimit
        );
        uint256 transferAmount = actualA * TRANSFER_SAMPLE_BPS / 10_000;
        if (transferAmount == 0) revert SimulationUnavailable(4, bytes4(0), bytes32(0));
        uint256 beforeBalance = _balanceOf(request.token, request.recipient);
        if (!request.token.safeTransfer(request.recipient, transferAmount)) revert SimulationUnavailable(4, bytes4(0), bytes32(0));
        uint256 afterBalance = _balanceOf(request.token, request.recipient);
        if (afterBalance < beforeBalance) revert SimulationUnavailable(4, bytes4(0), bytes32(0));
        uint256 received = afterBalance - beforeBalance;
        uint256 taxBps = received >= transferAmount
            ? 0
            : _ceilDiv((transferAmount - received) * 10_000, transferAmount);
        if (taxBps > 10_000) taxBps = 10_000;
        revert TransferTaxSimulationResult(
            transferAmount,
            received,
            taxBps,
            actualA,
            fundingRouteHash,
            request.recipient
        );
    }

    function _fundToken(
        address quoteFacade,
        address executor,
        address token,
        uint16 slippageBps,
        FundingMode fundingMode,
        UnifiedV7Types.ExecutionPlan calldata seedPlan,
        UnifiedV7Types.ChildRoutingHint[] calldata hints,
        uint256 attemptGasLimit
    ) private returns (uint256 actualAmount, bytes32 routeHash) {
        if (address(this).balance < NATIVE_SAMPLE_AMOUNT) revert SimulationUnavailable(1, bytes4(0), bytes32(0));
        if (token == WBNB) {
            uint256 beforeWrapped = _balanceOf(WBNB, address(this));
            (bool wrapped,) = WBNB.call{value: NATIVE_SAMPLE_AMOUNT}(abi.encodeWithSignature("deposit()"));
            uint256 afterWrapped = _balanceOf(WBNB, address(this));
            if (!wrapped || afterWrapped <= beforeWrapped) revert SimulationUnavailable(1, bytes4(0), bytes32(0));
            return (afterWrapped - beforeWrapped, NATIVE_WRAP_ROUTE_HASH);
        }
        UnifiedV7Types.ExactInputRequest memory fundingRequest = UnifiedV7Types.ExactInputRequest({
            tokenIn: address(0),
            tokenOut: token,
            amountIn: NATIVE_SAMPLE_AMOUNT,
            slippageBps: slippageBps
        });
        bool quoteOk;
        UnifiedV7Types.ExecutionPlan memory fundingPlan;
        if (seedPlan.mainRoute.legs.length != 0) {
            (quoteOk, fundingPlan) = _quoteCached(quoteFacade, fundingRequest, seedPlan);
        } else if (fundingMode == FundingMode.CHILD) {
            (quoteOk, fundingPlan) = _quoteChild(quoteFacade, fundingRequest, hints);
        } else {
            (quoteOk, fundingPlan) = _quoteBest(quoteFacade, fundingRequest);
        }
        if (!quoteOk || fundingPlan.expectedUserAmountOut == 0 || fundingPlan.mainRoute.routeHash == bytes32(0)) {
            revert SimulationUnavailable(1, bytes4(0), bytes32(0));
        }
        uint256 beforeBalance = _balanceOf(token, address(this));
        (bool swapOk, bytes4 failureSelector, bytes32 failureHash) = _execute(
            executor,
            fundingRequest,
            fundingPlan,
            address(this),
            1,
            _attemptGas(attemptGasLimit),
            NATIVE_SAMPLE_AMOUNT
        );
        uint256 afterBalance = _balanceOf(token, address(this));
        if (!swapOk || afterBalance <= beforeBalance) revert SimulationUnavailable(1, failureSelector, failureHash);
        actualAmount = afterBalance - beforeBalance;
        routeHash = fundingPlan.mainRoute.routeHash;
    }

    function _quoteBest(address facade, UnifiedV7Types.ExactInputRequest memory request)
        private returns (bool, UnifiedV7Types.ExecutionPlan memory plan)
    {
        (bool ok, bytes memory data) = facade.call(
            abi.encodeWithSelector(IUnifiedV7QuoteFacade.quoteBestExactInputV7.selector, request)
        );
        return _decodeQuote(ok, data);
    }

    function _quoteCached(
        address facade,
        UnifiedV7Types.ExactInputRequest memory request,
        UnifiedV7Types.ExecutionPlan memory seed
    ) private returns (bool, UnifiedV7Types.ExecutionPlan memory plan) {
        (bool ok, bytes memory data) = facade.call(
            abi.encodeWithSelector(IUnifiedV7QuoteFacade.quoteCachedExactInputV7.selector, request, seed)
        );
        return _decodeQuote(ok, data);
    }

    function _quoteChild(
        address facade,
        UnifiedV7Types.ExactInputRequest memory request,
        UnifiedV7Types.ChildRoutingHint[] calldata hints
    ) private returns (bool, UnifiedV7Types.ExecutionPlan memory plan) {
        if (hints.length == 0) return (false, plan);
        (bool ok, bytes memory data) = facade.call(
            abi.encodeWithSelector(IUnifiedV7QuoteFacade.quoteChildExactInputV7.selector, request, hints)
        );
        return _decodeQuote(ok, data);
    }

    function _decodeQuote(bool callOk, bytes memory data)
        private pure returns (bool, UnifiedV7Types.ExecutionPlan memory plan)
    {
        if (!callOk || data.length == 0 || data.length > MAX_RETURN_BYTES) return (false, plan);
        bool quoteOk;
        bytes32 reason;
        (quoteOk, plan, reason) = abi.decode(data, (bool, UnifiedV7Types.ExecutionPlan, bytes32));
        return (quoteOk && reason == bytes32(0), plan);
    }

    function _execute(
        address executor,
        UnifiedV7Types.ExactInputRequest memory request,
        UnifiedV7Types.ExecutionPlan memory plan,
        address recipient,
        uint256 userMinOut,
        uint256 attemptGasLimit,
        uint256 value
    ) private returns (bool ok, bytes4 failureSelector, bytes32 failureHash) {
        bytes memory data;
        (ok, data) = executor.call{value: value}(
            abi.encodeWithSelector(
                IUnifiedV7Executor.swapExactInputV7.selector,
                request,
                plan,
                recipient,
                userMinOut,
                attemptGasLimit
            )
        );
        if (ok && data.length >= 32 && abi.decode(data, (uint256)) != 0) return (true, bytes4(0), bytes32(0));
        if (data.length >= 4) {
            assembly { failureSelector := mload(add(data, 32)) }
            if (failureSelector == bytes4(keccak256("PlanExecutionFailed(bytes4,bytes32)")) && data.length >= 68) {
                assembly { failureSelector := mload(add(data, 36)) }
            }
            failureHash = keccak256(data);
        }
        return (false, failureSelector, failureHash);
    }

    function _forceApprove(address token, address spender, uint256 amount) private returns (bool) {
        uint256 current;
        try IERC20Minimal(token).allowance(address(this), spender) returns (uint256 value) { current = value; }
        catch { return false; }
        if (current >= amount) return true;
        if (current != 0 && !token.safeApprove(spender, 0)) return false;
        return token.safeApprove(spender, amount);
    }

    function _validateDependencies(address quoteFacade, address executor) private view {
        if (quoteFacade == address(0) || executor == address(0) || quoteFacade.code.length == 0 || executor.code.length == 0) {
            revert InvalidRequest();
        }
    }

    function _balanceOf(address token, address account) private view returns (uint256) {
        if (token == address(0)) return account.balance;
        try IERC20Minimal(token).balanceOf(account) returns (uint256 value) { return value; }
        catch { return 0; }
    }

    function _attemptGas(uint256 value) private pure returns (uint256) { return value == 0 ? DEFAULT_ATTEMPT_GAS : value; }
    function _ceilDiv(uint256 numerator, uint256 denominator) private pure returns (uint256) {
        return numerator == 0 ? 0 : (numerator - 1) / denominator + 1;
    }
}
