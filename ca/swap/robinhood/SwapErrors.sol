// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @notice Identifies the V2 call that reverted, preserving the original error bytes.
error LegExecutionFailed(address adapter, address pool, address tokenIn, address tokenOut, bytes reason);
// hopId binds the complete protocol hop data (including PoolKey/hookData), not a segment index.
error SwapLegFailed(address adapter, bytes32 hopId, address tokenIn, address tokenOut, bytes reason);
// Internal callback boundary. The outer adapter unwraps this; it is never pool-failure evidence.
error CallbackPaymentFailed(bytes reason);

error InvalidAddress(bytes32 field, address value);
error InvalidContract(address target);
error InvalidAmount(bytes32 field, uint256 value);
error InvalidNativeValue(uint256 expected, uint256 actual);
error EmptyRoute(uint8 routeKind);
error EmptySegment(uint8 routeKind, uint256 segmentIndex);
error RouteEndpointMismatch(uint8 routeKind, address expectedIn, address actualIn, address expectedOut, address actualOut);
error RouteTokenMismatch(uint8 routeKind, uint256 legIndex, address expectedToken, address actualToken);
error InvalidFeePlan(bytes32 field);
error UnauthorizedCaller(address caller);
error OnlyExecutor(address caller);
error ReentrantCall();
error InvalidCallback(address caller);
error InputLimitExceeded(uint256 amount, uint256 maximum);
error InsufficientOutput(uint256 actual, uint256 minimum);
error TransferAmountMismatch(address adapter, bytes32 segmentId, uint8 boundary, uint256 hop, address token, uint256 sent, uint256 received);
error InvalidBalanceDelta(address token, uint256 beforeBalance, uint256 afterBalance);
error AdapterResultMismatch(address adapter, address token, uint256 reported, uint256 measured);
error AssetBalanceMismatch(address token, uint256 expected, uint256 actual);
error FeeExceedsAmount(address token, uint256 amount, uint256 fee);
error InsufficientFeeReceived(address token, uint256 actual, uint256 minimum);
error ERC20OperationFailed(address token, bytes4 operation);
error NativeTransferFailed(address recipient, uint256 amount);
error InvalidAdapterData();
error UnsupportedMode(uint8 mode);
error UnsupportedAsset(address token);
error QuoteUnavailable(address tokenIn, address tokenOut, uint8 mode);
error InvalidReturnData(address target, bytes4 selector);
