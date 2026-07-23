// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

struct RouteFiContracts {
    address quoteEngine;
    address swapExecutor;
}

struct QuoteParams {
    address tokenIn;
    address tokenOut;
    uint256 amountIn;
    uint256 amountOut;
    uint8 feeMode;
}

struct RouteFiLeg {
    uint8 protocolType;
    bytes32 venueKey;
    address adapter;
    address tokenIn;
    address tokenOut;
    address pool;
    uint24 fee;
    bytes adapterData;
    uint8 poolHops;
}

struct RouteFiRoute {
    RouteFiLeg[] legs;
    uint8 poolHopCount;
    bytes32 routeHash;
}

struct QuoteResult {
    bool ok;
    RouteFiRoute route;
    uint256 amountIn;
    uint256 amountOut;
    uint256 amountOutMin;
    uint256 requiredAmountIn;
    uint256 maxAmountIn;
    uint256 feeAmount;
    address feeToken;
    uint256 candidateCount;
    uint256 failedCandidateCount;
    bytes32 reason;
}

struct RoutedPriceRequest {
    address token;
    QuoteParams params;
    RouteFiRoute route;
    uint256 quotedAmountOut;
}

struct TaxSimulationRequest {
    QuoteParams buyParams;
    QuoteParams sellParams;
    uint256 buyMinOut;
    uint256 sellMinOut;
    uint256 transferBps;
    address transferProbe;
    uint8 flags;
    uint256 deadline;
}

struct RoutedTaxSimulationRequest {
    TaxSimulationRequest base;
    RouteFiRoute buyRoute;
    RouteFiRoute sellRoute;
    uint256 buyExpectedOut;
}

interface IRouteFiRouteHasher {
    function hashRoute(RouteFiRoute calldata route)
        external
        pure
        returns (bytes32);
}

/// @title Handler
/// @notice Base-only RouteFi 现价与模拟测税辅助合约。价格只用于前端展示。
contract Handler {
    enum PriceStatus {
        UNAVAILABLE,
        OK,
        INVALID_REQUEST,
        INVALID_ROUTE,
        UNSUPPORTED_ROUTE,
        ORACLE_UNAVAILABLE,
        POOL_READ_FAILED,
        QUALITY_REJECTED
    }

    struct PriceResult {
        PriceStatus status;
        int256 priceUsdX18;
        uint256 quoteSpotDeviationBps;
    }

    struct TaxExecutionPlan {
        bool providedRoutes;
        RouteFiRoute buyRoute;
        RouteFiRoute sellRoute;
        uint256 buyExpectedOut;
    }

    struct TaxState {
        uint8 statusBits;
        uint8 failedStage;
        uint256 actualBuyOut;
        uint256 expectedSellOut;
        uint256 actualSellOut;
        uint256 transferSent;
        uint256 transferReceived;
    }

    struct PancakeInfinityPool {
        bytes32 poolId;
        bytes32 venueKey;
        address poolManager;
        address currency0;
        address currency1;
        address hooks;
        uint24 fee;
        int24 tickSpacing;
        bytes32 parameters;
        bytes hookData;
        bytes32 hookDataHash;
        bool quoteEnabled;
        bool swapEnabled;
        uint8 hookStatus;
        bytes extraData;
    }

    struct UniV4Pool {
        bytes32 poolId;
        bytes32 venueKey;
        address poolManager;
        address currency0;
        address currency1;
        uint24 fee;
        int24 tickSpacing;
        address hooks;
        bytes hookData;
        bytes32 hookDataHash;
        bool quoteEnabled;
        bool swapEnabled;
        uint8 hookStatus;
        bytes extraData;
    }

    error TooManyBatchItems();
    error OnlySelf();
    error InvalidTaxRequest();
    error InvalidTaxRoute(uint8 stage);
    error InvalidQuoteEngine();
    error InvalidSwapExecutor();
    error Unauthorized();
    error NoNativeToWithdraw();
    error NativeTransferFailed();
    error InvalidToken();
    error NoTokenToWithdraw();
    error TokenTransferFailed();
    error TaxSimulationResult(
        uint8 statusBits,
        uint8 failedStage,
        uint256 expectedBuyOut,
        uint256 actualBuyOut,
        uint256 expectedSellOut,
        uint256 actualSellOut,
        uint256 transferSent,
        uint256 transferReceived
    );

    event NativeWithdrawn(address indexed recipient, uint256 amount);
    event TokenWithdrawn(
        address indexed token,
        address indexed recipient,
        uint256 amount
    );

    address private constant ZERO_ADDRESS = address(0);

    // Base official WETH predeploy:
    // https://docs.base.org/base-chain/network-information/base-contracts
    address private constant WETH =
        0x4200000000000000000000000000000000000006;

    // Chainlink ETH/USD on Base:
    // https://docs.chain.link/data-feeds/price-feeds/addresses?network=base
    address private constant ETH_USD_ORACLE =
        0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70;

    // Uniswap V4 Base StateView:
    // https://developers.uniswap.org/docs/protocols/v4/deployments
    address private constant UNISWAP_V4_STATE_VIEW =
        0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71;

    uint8 private constant FEE_MODE_FROM_INPUT = 0;
    uint8 private constant FEE_MODE_FROM_OUTPUT = 1;
    uint8 private constant PROTOCOL_V2_LIKE = 0;
    uint8 private constant PROTOCOL_V3_LIKE = 1;
    uint8 private constant PROTOCOL_INFINITY = 2;
    uint8 private constant PROTOCOL_UNISWAP_V4 = 4;
    uint8 private constant PROTOCOL_NATIVE_BRIDGE = 5;
    uint8 private constant TAX_BUY = 1;
    uint8 private constant TAX_SELL = 2;
    uint8 private constant TAX_TRANSFER = 4;
    uint8 private constant STAGE_NONE = 0;
    uint8 private constant STAGE_BUY = 1;
    uint8 private constant STAGE_SELL = 2;
    uint8 private constant STAGE_TRANSFER = 3;

    uint256 private constant ONE_X18 = 1e18;
    uint256 private constant Q96 = 0x1000000000000000000000000;
    uint256 private constant PREFUNDED_TAX_SIMULATION_AMOUNT = 0.0001 ether;
    uint256 private constant MAX_ORACLE_STALE_SECONDS = 3600;
    uint256 private constant MAX_BATCH_SIZE = 20;
    uint256 private constant MAX_ROUTE_LEGS = 4;
    uint256 private constant MAX_QUOTE_SPOT_DEVIATION_BPS = 3000;
    uint16 private constant DEFAULT_SLIPPAGE_BPS = 100;

    bytes4 private constant QUOTE_BEST_EXACT_INPUT_SELECTOR =
        bytes4(
            keccak256(
                "quoteBestExactInput((address,address,uint256,uint256,uint8),uint16)"
            )
        );
    bytes4 private constant QUOTE_ROUTE_EXACT_INPUT_SELECTOR =
        bytes4(
            keccak256(
                "quoteRouteExactInput((address,address,uint256,uint256,uint8),((uint8,bytes32,address,address,address,address,uint24,bytes,uint8)[],uint8,bytes32),uint16)"
            )
        );
    bytes4 private constant SWAP_EXACT_INPUT_WITH_ROUTE_SELECTOR =
        bytes4(
            keccak256(
                "swapExactInputWithRoute((address,address,uint256,uint256,uint8),((uint8,bytes32,address,address,address,address,uint24,bytes,uint8)[],uint8,bytes32),uint256,address,uint256)"
            )
        );
    bytes4 private constant TOKEN0_SELECTOR =
        bytes4(keccak256("token0()"));
    bytes4 private constant TOKEN1_SELECTOR =
        bytes4(keccak256("token1()"));
    bytes4 private constant DECIMALS_SELECTOR =
        bytes4(keccak256("decimals()"));
    bytes4 private constant GET_RESERVES_SELECTOR =
        bytes4(keccak256("getReserves()"));
    bytes4 private constant SLOT0_SELECTOR = bytes4(keccak256("slot0()"));
    bytes4 private constant LIQUIDITY_SELECTOR =
        bytes4(keccak256("liquidity()"));
    bytes4 private constant GET_SLOT0_SELECTOR =
        bytes4(keccak256("getSlot0(bytes32)"));
    bytes4 private constant GET_LIQUIDITY_SELECTOR =
        bytes4(keccak256("getLiquidity(bytes32)"));
    bytes4 private constant LATEST_ROUND_DATA_SELECTOR =
        bytes4(keccak256("latestRoundData()"));
    bytes4 private constant BALANCE_OF_SELECTOR =
        bytes4(keccak256("balanceOf(address)"));
    bytes4 private constant TRANSFER_SELECTOR =
        bytes4(keccak256("transfer(address,uint256)"));
    bytes4 private constant APPROVE_SELECTOR =
        bytes4(keccak256("approve(address,uint256)"));

    address public immutable owner;

    constructor() {
        owner = msg.sender;
    }

    receive() external payable {}

    function withdrawAllNative() external {
        if (msg.sender != owner) revert Unauthorized();
        uint256 amount = address(this).balance;
        if (amount == 0) revert NoNativeToWithdraw();

        (bool ok,) = payable(owner).call{ value: amount }("");
        if (!ok) revert NativeTransferFailed();
        emit NativeWithdrawn(owner, amount);
    }

    function withdrawAllToken(address token) external {
        if (msg.sender != owner) revert Unauthorized();
        if (token == ZERO_ADDRESS || token.code.length == 0) {
            revert InvalidToken();
        }
        uint256 amount = _balanceOf(token, address(this));
        if (amount == 0) revert NoTokenToWithdraw();
        if (
            !_callOptionalBool(
                token,
                abi.encodeWithSelector(TRANSFER_SELECTOR, owner, amount)
            )
        ) {
            revert TokenTransferFailed();
        }
        emit TokenWithdrawn(token, owner, amount);
    }

    function getTokenPricesWithRoutes(
        RouteFiContracts calldata routeFi,
        RoutedPriceRequest[] calldata requests
    ) external view returns (PriceResult[] memory results) {
        _validateRouteFiContracts(routeFi);
        if (requests.length > MAX_BATCH_SIZE) revert TooManyBatchItems();

        results = new PriceResult[](requests.length);
        if (requests.length == 0) return results;
        (bool oracleOk, uint256 ethUsdX18) = _readEthUsdX18();
        for (uint256 i = 0; i < requests.length; i += 1) {
            results[i] = _priceOf(
                routeFi.quoteEngine,
                requests[i],
                oracleOk,
                ethUsdX18
            );
        }
    }

    function simulateTokenTaxes(
        RouteFiContracts calldata routeFi,
        TaxSimulationRequest calldata request
    ) external payable {
        _validateRouteFiContracts(routeFi);
        _validateTaxRequest(request);
        TaxExecutionPlan memory plan;
        _simulateTokenTaxes(routeFi, request, plan);
    }

    function simulateTokenTaxesWithRoutes(
        RouteFiContracts calldata routeFi,
        RoutedTaxSimulationRequest calldata request
    ) external payable {
        _validateRouteFiContracts(routeFi);
        _validateTaxRequest(request.base);
        if (
            request.buyExpectedOut == 0
                || !_isValidTaxRoute(
                    request.buyRoute,
                    request.base.buyParams
                )
                || !_hasValidRouteHash(
                    routeFi.quoteEngine,
                    request.buyRoute
                )
        ) {
            revert InvalidTaxRoute(STAGE_BUY);
        }
        if (
            (request.base.flags & TAX_SELL) != 0
                && (
                    !_isValidTaxRoute(
                        request.sellRoute,
                        request.base.sellParams
                    )
                        || !_hasValidRouteHash(
                            routeFi.quoteEngine,
                            request.sellRoute
                        )
                )
        ) {
            revert InvalidTaxRoute(STAGE_SELL);
        }

        TaxExecutionPlan memory plan = TaxExecutionPlan({
            providedRoutes: true,
            buyRoute: request.buyRoute,
            sellRoute: request.sellRoute,
            buyExpectedOut: request.buyExpectedOut
        });
        _simulateTokenTaxes(routeFi, request.base, plan);
    }

    function __decodeInfinity(
        bytes calldata data
    ) external view returns (PancakeInfinityPool memory pool, bool zeroForOne) {
        if (msg.sender != address(this)) revert OnlySelf();
        return abi.decode(data, (PancakeInfinityPool, bool));
    }

    function __decodeUniV4(
        bytes calldata data
    ) external view returns (UniV4Pool memory pool, bool zeroForOne) {
        if (msg.sender != address(this)) revert OnlySelf();
        return abi.decode(data, (UniV4Pool, bool));
    }

    function _priceOf(
        address quoteEngine,
        RoutedPriceRequest calldata request,
        bool oracleOk,
        uint256 ethUsdX18
    ) private view returns (PriceResult memory) {
        if (!oracleOk) {
            return _result(PriceStatus.ORACLE_UNAVAILABLE, 0, 0);
        }
        if (request.token == ZERO_ADDRESS || request.token == WETH) {
            return _result(PriceStatus.OK, ethUsdX18, 0);
        }
        if (
            request.params.tokenIn != WETH
                || request.params.tokenOut != request.token
                || request.params.amountIn == 0
                || request.params.amountOut != 0
                || request.params.feeMode != FEE_MODE_FROM_INPUT
                || request.quotedAmountOut == 0
        ) {
            return _result(PriceStatus.INVALID_REQUEST, 0, 0);
        }
        if (
            !_hasValidStructure(request.route, WETH, request.token)
                || !_hasValidRouteHash(quoteEngine, request.route)
        ) {
            return _result(PriceStatus.INVALID_ROUTE, 0, 0);
        }

        uint256 anchorToTokenX18 = ONE_X18;
        for (uint256 i = 0; i < request.route.legs.length; i += 1) {
            (PriceStatus status, uint256 legOutPerInX18) =
                _spotOutPerIn(request.route.legs[i]);
            if (status != PriceStatus.OK) {
                return _result(status, 0, 0);
            }
            anchorToTokenX18 = _mulDiv(
                anchorToTokenX18,
                legOutPerInX18,
                ONE_X18
            );
            if (anchorToTokenX18 == 0) {
                return _result(PriceStatus.POOL_READ_FAILED, 0, 0);
            }
        }

        (bool decimalsOk, uint8 tokenDecimals) =
            _readDecimals(request.token);
        if (!decimalsOk) {
            return _result(PriceStatus.POOL_READ_FAILED, 0, 0);
        }
        uint256 quoteOutPerInX18 = _amountOutPerInX18(
            request.params.amountIn,
            request.quotedAmountOut,
            18,
            tokenDecimals
        );
        if (quoteOutPerInX18 == 0) {
            return _result(PriceStatus.INVALID_REQUEST, 0, 0);
        }

        uint256 deviationBps =
            _absDiffBps(anchorToTokenX18, quoteOutPerInX18);
        if (deviationBps > MAX_QUOTE_SPOT_DEVIATION_BPS) {
            return _result(
                PriceStatus.QUALITY_REJECTED,
                0,
                deviationBps
            );
        }

        uint256 priceUsdX18 =
            _mulDiv(ethUsdX18, ONE_X18, anchorToTokenX18);
        if (priceUsdX18 == 0 || priceUsdX18 > uint256(type(int256).max)) {
            return _result(
                PriceStatus.POOL_READ_FAILED,
                0,
                deviationBps
            );
        }
        return _result(PriceStatus.OK, priceUsdX18, deviationBps);
    }

    function _simulateTokenTaxes(
        RouteFiContracts calldata routeFi,
        TaxSimulationRequest calldata request,
        TaxExecutionPlan memory plan
    ) private {
        TaxState memory state;
        QuoteParams memory buyParams = request.buyParams;
        uint256 sampleAmountIn;
        if (msg.value > 0) {
            if (msg.value != buyParams.amountIn) {
                revert InvalidTaxRequest();
            }
            sampleAmountIn = msg.value;
        } else {
            sampleAmountIn = PREFUNDED_TAX_SIMULATION_AMOUNT;
        }
        buyParams.amountIn = sampleAmountIn;

        RouteFiRoute memory buyRoute;
        uint256 expectedBuyOut;
        if (plan.providedRoutes) {
            buyRoute = plan.buyRoute;
            expectedBuyOut = plan.buyExpectedOut;
        } else {
            QuoteResult memory buyQuote =
                _quoteBestExactInput(routeFi.quoteEngine, buyParams);
            if (
                !buyQuote.ok
                    || buyQuote.amountOut == 0
                    || !_isValidTaxRoute(buyQuote.route, buyParams)
                    || !_hasValidRouteHash(
                        routeFi.quoteEngine,
                        buyQuote.route
                    )
            ) {
                _revertTaxResult(state, STAGE_BUY, 0);
            }
            buyRoute = buyQuote.route;
            expectedBuyOut = buyQuote.amountOut;
        }

        (bool buyOk, uint256 amountOut) = _simulateBuy(
            routeFi.swapExecutor,
            request,
            buyParams,
            buyRoute,
            sampleAmountIn
        );
        if (!buyOk || amountOut == 0) {
            _revertTaxResult(state, STAGE_BUY, expectedBuyOut);
        }
        state.statusBits |= TAX_BUY;
        state.actualBuyOut = amountOut;

        if ((request.flags & TAX_TRANSFER) != 0) {
            _simulateTransfer(request, buyParams.tokenOut, state);
        }
        if ((request.flags & TAX_SELL) != 0) {
            _simulateSell(routeFi, request, buyParams.tokenOut, plan, state);
        }
        _revertTaxResult(state, state.failedStage, expectedBuyOut);
    }

    function _simulateBuy(
        address swapExecutor,
        TaxSimulationRequest calldata request,
        QuoteParams memory buyParams,
        RouteFiRoute memory buyRoute,
        uint256 sampleAmountIn
    ) private returns (bool, uint256) {
        uint256 beforeBalance = _balanceOf(
            buyParams.tokenOut,
            address(this)
        );
        (bool ok,) = _callSwapExactInputWithRoute(
            swapExecutor,
            buyParams,
            buyRoute,
            request.buyMinOut,
            address(this),
            request.deadline,
            sampleAmountIn
        );
        uint256 afterBalance = _balanceOf(
            buyParams.tokenOut,
            address(this)
        );
        if (!ok || afterBalance <= beforeBalance) return (false, 0);
        return (true, afterBalance - beforeBalance);
    }

    function _simulateTransfer(
        TaxSimulationRequest calldata request,
        address token,
        TaxState memory state
    ) private {
        uint256 balance = _balanceOf(token, address(this));
        uint256 transferBps =
            request.transferBps == 0 ? 1000 : request.transferBps;
        if (transferBps > 10000) transferBps = 10000;
        uint256 transferAmount = _mulDiv(balance, transferBps, 10000);
        if (transferAmount == 0) {
            state.failedStage = STAGE_TRANSFER;
            return;
        }

        address probe = request.transferProbe == ZERO_ADDRESS
            ? 0x000000000000000000000000000000000000dEaD
            : request.transferProbe;
        uint256 beforeBalance = _balanceOf(token, probe);
        bool ok = _callOptionalBool(
            token,
            abi.encodeWithSelector(
                TRANSFER_SELECTOR,
                probe,
                transferAmount
            )
        );
        uint256 afterBalance = _balanceOf(token, probe);
        state.transferSent = transferAmount;
        if (!ok || afterBalance < beforeBalance) {
            state.failedStage = STAGE_TRANSFER;
            return;
        }
        state.transferReceived = afterBalance - beforeBalance;
        state.statusBits |= TAX_TRANSFER;
    }

    function _simulateSell(
        RouteFiContracts calldata routeFi,
        TaxSimulationRequest calldata request,
        address sellToken,
        TaxExecutionPlan memory plan,
        TaxState memory state
    ) private {
        QuoteParams memory sellParams = request.sellParams;
        uint256 sellAmount = _balanceOf(sellToken, address(this));
        if (sellAmount == 0) {
            if (state.failedStage == STAGE_NONE) {
                state.failedStage = STAGE_SELL;
            }
            return;
        }
        sellParams.amountIn = sellAmount;

        RouteFiRoute memory sellRoute;
        QuoteResult memory sellQuote;
        if (plan.providedRoutes) {
            sellRoute = plan.sellRoute;
            sellQuote = _quoteRouteExactInput(
                routeFi.quoteEngine,
                sellParams,
                sellRoute
            );
        } else {
            sellQuote = _quoteBestExactInput(
                routeFi.quoteEngine,
                sellParams
            );
            sellRoute = sellQuote.route;
        }
        if (
            !sellQuote.ok
                || sellQuote.amountOut == 0
                || !_isValidTaxRoute(sellRoute, sellParams)
                || !_hasValidRouteHash(
                    routeFi.quoteEngine,
                    sellRoute
                )
        ) {
            if (state.failedStage == STAGE_NONE) {
                state.failedStage = STAGE_SELL;
            }
            return;
        }
        state.expectedSellOut = sellQuote.amountOut;

        if (!_approveToken(sellToken, routeFi.swapExecutor, sellAmount)) {
            if (state.failedStage == STAGE_NONE) {
                state.failedStage = STAGE_SELL;
            }
            return;
        }

        uint256 beforeOut = _balanceOf(
            sellParams.tokenOut,
            address(this)
        );
        (bool ok, uint256 reportedOut) = _callSwapExactInputWithRoute(
            routeFi.swapExecutor,
            sellParams,
            sellRoute,
            request.sellMinOut,
            address(this),
            request.deadline,
            0
        );
        uint256 afterOut = _balanceOf(
            sellParams.tokenOut,
            address(this)
        );
        uint256 actualOut =
            afterOut > beforeOut ? afterOut - beforeOut : reportedOut;
        if (!ok || actualOut == 0) {
            if (state.failedStage == STAGE_NONE) {
                state.failedStage = STAGE_SELL;
            }
            return;
        }
        state.actualSellOut = actualOut;
        state.statusBits |= TAX_SELL;
    }

    function _revertTaxResult(
        TaxState memory state,
        uint8 failedStage,
        uint256 expectedBuyOut
    ) private pure {
        revert TaxSimulationResult(
            state.statusBits,
            failedStage,
            expectedBuyOut,
            state.actualBuyOut,
            state.expectedSellOut,
            state.actualSellOut,
            state.transferSent,
            state.transferReceived
        );
    }

    function _quoteBestExactInput(
        address quoteEngine,
        QuoteParams memory params
    ) private returns (QuoteResult memory result) {
        (bool success, bytes memory data) = quoteEngine.call(
            abi.encodeWithSelector(
                QUOTE_BEST_EXACT_INPUT_SELECTOR,
                params,
                DEFAULT_SLIPPAGE_BPS
            )
        );
        if (!success || data.length == 0) return result;
        result = abi.decode(data, (QuoteResult));
    }

    function _quoteRouteExactInput(
        address quoteEngine,
        QuoteParams memory params,
        RouteFiRoute memory route
    ) private returns (QuoteResult memory result) {
        (bool success, bytes memory data) = quoteEngine.call(
            abi.encodeWithSelector(
                QUOTE_ROUTE_EXACT_INPUT_SELECTOR,
                params,
                route,
                DEFAULT_SLIPPAGE_BPS
            )
        );
        if (!success || data.length == 0) return result;
        result = abi.decode(data, (QuoteResult));
    }

    function _callSwapExactInputWithRoute(
        address swapExecutor,
        QuoteParams memory params,
        RouteFiRoute memory route,
        uint256 userMinOut,
        address recipient,
        uint256 deadline,
        uint256 value
    ) private returns (bool ok, uint256 amountOut) {
        bytes memory data;
        (ok, data) = swapExecutor.call{ value: value }(
            abi.encodeWithSelector(
                SWAP_EXACT_INPUT_WITH_ROUTE_SELECTOR,
                params,
                route,
                userMinOut,
                recipient,
                deadline
            )
        );
        if (!ok || data.length < 32) return (false, 0);
        amountOut = abi.decode(data, (uint256));
    }

    function _validateTaxRequest(
        TaxSimulationRequest calldata request
    ) private pure {
        if (
            request.buyParams.tokenIn != ZERO_ADDRESS
                || request.buyParams.tokenOut == ZERO_ADDRESS
                || request.buyParams.amountIn
                    != PREFUNDED_TAX_SIMULATION_AMOUNT
                || request.buyParams.amountOut != 0
                || request.buyParams.feeMode != FEE_MODE_FROM_INPUT
                || request.sellParams.tokenIn
                    != request.buyParams.tokenOut
                || request.sellParams.tokenOut != ZERO_ADDRESS
                || request.sellParams.amountOut != 0
                || request.sellParams.feeMode != FEE_MODE_FROM_OUTPUT
                || request.buyMinOut == 0
                || (
                    (request.flags & TAX_SELL) != 0
                        && request.sellMinOut == 0
                )
                || request.flags == 0
                || request.flags > TAX_BUY + TAX_SELL + TAX_TRANSFER
        ) {
            revert InvalidTaxRequest();
        }
    }

    function _validateRouteFiContracts(
        RouteFiContracts calldata routeFi
    ) private view {
        if (
            routeFi.quoteEngine == ZERO_ADDRESS
                || routeFi.quoteEngine.code.length == 0
        ) {
            revert InvalidQuoteEngine();
        }
        if (
            routeFi.swapExecutor == ZERO_ADDRESS
                || routeFi.swapExecutor.code.length == 0
        ) {
            revert InvalidSwapExecutor();
        }
    }

    function _isValidTaxRoute(
        RouteFiRoute memory route,
        QuoteParams memory params
    ) private pure returns (bool) {
        return _hasValidStructure(
            route,
            params.tokenIn,
            params.tokenOut
        );
    }

    function _hasValidStructure(
        RouteFiRoute memory route,
        address expectedTokenIn,
        address expectedTokenOut
    ) private pure returns (bool) {
        uint256 legCount = route.legs.length;
        if (
            legCount == 0
                || legCount > MAX_ROUTE_LEGS
                || route.poolHopCount == 0
                || route.routeHash == bytes32(0)
                || !_matchesRouteToken(
                    route.legs[0].tokenIn,
                    expectedTokenIn
                )
                || !_matchesRouteToken(
                    route.legs[legCount - 1].tokenOut,
                    expectedTokenOut
                )
        ) {
            return false;
        }

        uint256 poolHopCount;
        for (uint256 i = 0; i < legCount; i += 1) {
            RouteFiLeg memory leg = route.legs[i];
            if (leg.poolHops == 0) return false;
            poolHopCount += leg.poolHops;
            if (
                i + 1 < legCount
                    && leg.tokenOut != route.legs[i + 1].tokenIn
            ) {
                return false;
            }
        }
        return poolHopCount == route.poolHopCount;
    }

    function _matchesRouteToken(
        address routeToken,
        address paramsToken
    ) private pure returns (bool) {
        if (paramsToken == ZERO_ADDRESS) {
            return routeToken == ZERO_ADDRESS || routeToken == WETH;
        }
        return routeToken == paramsToken;
    }

    function _hasValidRouteHash(
        address quoteEngine,
        RouteFiRoute memory route
    ) private pure returns (bool) {
        bytes32 suppliedHash = route.routeHash;
        route.routeHash = bytes32(0);
        try IRouteFiRouteHasher(quoteEngine).hashRoute(route) returns (
            bytes32 calculatedHash
        ) {
            route.routeHash = suppliedHash;
            return calculatedHash == suppliedHash;
        } catch {
            route.routeHash = suppliedHash;
            return false;
        }
    }

    function _spotOutPerIn(
        RouteFiLeg calldata leg
    ) private view returns (PriceStatus, uint256) {
        if (leg.poolHops != 1) {
            return (PriceStatus.UNSUPPORTED_ROUTE, 0);
        }
        if (leg.protocolType == PROTOCOL_V2_LIKE) {
            return _v2SpotOutPerIn(leg);
        }
        if (leg.protocolType == PROTOCOL_V3_LIKE) {
            return _v3SpotOutPerIn(leg);
        }
        if (leg.protocolType == PROTOCOL_INFINITY) {
            return _infinitySpotOutPerIn(leg);
        }
        if (leg.protocolType == PROTOCOL_UNISWAP_V4) {
            return _uniV4SpotOutPerIn(leg);
        }
        if (leg.protocolType == PROTOCOL_NATIVE_BRIDGE) {
            return _nativeBridgeSpotOutPerIn(leg);
        }
        return (PriceStatus.UNSUPPORTED_ROUTE, 0);
    }

    function _nativeBridgeSpotOutPerIn(
        RouteFiLeg calldata leg
    ) private pure returns (PriceStatus, uint256) {
        bool wrap =
            leg.tokenIn == ZERO_ADDRESS && leg.tokenOut == WETH;
        bool unwrap =
            leg.tokenIn == WETH && leg.tokenOut == ZERO_ADDRESS;
        if (!wrap && !unwrap) {
            return (PriceStatus.INVALID_ROUTE, 0);
        }
        return (PriceStatus.OK, ONE_X18);
    }

    function _v2SpotOutPerIn(
        RouteFiLeg calldata leg
    ) private view returns (PriceStatus, uint256) {
        if (leg.pool == ZERO_ADDRESS || leg.pool.code.length == 0) {
            return (PriceStatus.POOL_READ_FAILED, 0);
        }
        (bool token0Ok, address token0) =
            _readAddress(leg.pool, TOKEN0_SELECTOR);
        (bool token1Ok, address token1) =
            _readAddress(leg.pool, TOKEN1_SELECTOR);
        (bool reservesOk, uint256 reserve0, uint256 reserve1) =
            _readReserves(leg.pool);
        if (
            !token0Ok
                || !token1Ok
                || !reservesOk
                || reserve0 == 0
                || reserve1 == 0
        ) {
            return (PriceStatus.POOL_READ_FAILED, 0);
        }

        uint256 spot;
        if (leg.tokenIn == token0 && leg.tokenOut == token1) {
            spot = _reserveOutPerIn(
                reserve0,
                reserve1,
                token0,
                token1
            );
        } else if (leg.tokenIn == token1 && leg.tokenOut == token0) {
            spot = _reserveOutPerIn(
                reserve1,
                reserve0,
                token1,
                token0
            );
        } else {
            return (PriceStatus.INVALID_ROUTE, 0);
        }
        if (spot == 0) return (PriceStatus.POOL_READ_FAILED, 0);
        return (PriceStatus.OK, spot);
    }

    function _v3SpotOutPerIn(
        RouteFiLeg calldata leg
    ) private view returns (PriceStatus, uint256) {
        if (leg.pool == ZERO_ADDRESS || leg.pool.code.length == 0) {
            return (PriceStatus.POOL_READ_FAILED, 0);
        }
        (bool token0Ok, address token0) =
            _readAddress(leg.pool, TOKEN0_SELECTOR);
        (bool token1Ok, address token1) =
            _readAddress(leg.pool, TOKEN1_SELECTOR);
        (bool slot0Ok, uint256 sqrtPriceX96) =
            _readWord(leg.pool, SLOT0_SELECTOR);
        (bool liquidityOk, uint256 liquidity) =
            _readWord(leg.pool, LIQUIDITY_SELECTOR);
        if (
            !token0Ok
                || !token1Ok
                || !slot0Ok
                || !liquidityOk
                || sqrtPriceX96 == 0
                || sqrtPriceX96 > type(uint160).max
                || liquidity == 0
                || liquidity > type(uint128).max
        ) {
            return (PriceStatus.POOL_READ_FAILED, 0);
        }
        if (
            !(
                (leg.tokenIn == token0 && leg.tokenOut == token1)
                    || (
                        leg.tokenIn == token1
                            && leg.tokenOut == token0
                    )
            )
        ) {
            return (PriceStatus.INVALID_ROUTE, 0);
        }

        uint256 spot = _sqrtPriceOutPerIn(
            uint160(sqrtPriceX96),
            token0,
            token1,
            leg.tokenIn
        );
        if (spot == 0) return (PriceStatus.POOL_READ_FAILED, 0);
        return (PriceStatus.OK, spot);
    }

    function _infinitySpotOutPerIn(
        RouteFiLeg calldata leg
    ) private view returns (PriceStatus, uint256) {
        try this.__decodeInfinity(leg.adapterData) returns (
            PancakeInfinityPool memory pool,
            bool
        ) {
            if (
                !pool.quoteEnabled
                    || !pool.swapEnabled
                    || pool.poolManager.code.length == 0
                    || !_matchesPair(
                        pool.currency0,
                        pool.currency1,
                        leg.tokenIn,
                        leg.tokenOut
                    )
            ) {
                return (PriceStatus.INVALID_ROUTE, 0);
            }
            return _v4StateSpot(
                pool.poolManager,
                pool.poolId,
                pool.currency0,
                pool.currency1,
                leg.tokenIn
            );
        } catch {
            return (PriceStatus.INVALID_ROUTE, 0);
        }
    }

    function _uniV4SpotOutPerIn(
        RouteFiLeg calldata leg
    ) private view returns (PriceStatus, uint256) {
        try this.__decodeUniV4(leg.adapterData) returns (
            UniV4Pool memory pool,
            bool
        ) {
            if (
                !pool.quoteEnabled
                    || !pool.swapEnabled
                    || pool.poolManager.code.length == 0
                    || !_matchesPair(
                        pool.currency0,
                        pool.currency1,
                        leg.tokenIn,
                        leg.tokenOut
                    )
                    || pool.poolId
                        != keccak256(
                            abi.encode(
                                pool.currency0,
                                pool.currency1,
                                pool.fee,
                                pool.tickSpacing,
                                pool.hooks
                            )
                        )
            ) {
                return (PriceStatus.INVALID_ROUTE, 0);
            }
            return _v4StateSpot(
                UNISWAP_V4_STATE_VIEW,
                pool.poolId,
                pool.currency0,
                pool.currency1,
                leg.tokenIn
            );
        } catch {
            return (PriceStatus.INVALID_ROUTE, 0);
        }
    }

    function _v4StateSpot(
        address reader,
        bytes32 poolId,
        address token0,
        address token1,
        address tokenIn
    ) private view returns (PriceStatus, uint256) {
        (
            bool stateOk,
            uint160 sqrtPriceX96,
            uint128 liquidity
        ) = _readV4State(reader, poolId);
        if (!stateOk || sqrtPriceX96 == 0 || liquidity == 0) {
            return (PriceStatus.POOL_READ_FAILED, 0);
        }
        uint256 spot = _sqrtPriceOutPerIn(
            sqrtPriceX96,
            token0,
            token1,
            tokenIn
        );
        if (spot == 0) return (PriceStatus.POOL_READ_FAILED, 0);
        return (PriceStatus.OK, spot);
    }

    function _reserveOutPerIn(
        uint256 reserveIn,
        uint256 reserveOut,
        address tokenIn,
        address tokenOut
    ) private view returns (uint256) {
        (bool inOk, uint8 decimalsIn) = _readDecimals(tokenIn);
        (bool outOk, uint8 decimalsOut) = _readDecimals(tokenOut);
        if (!inOk || !outOk || reserveIn == 0) return 0;
        return _amountOutPerInX18(
            reserveIn,
            reserveOut,
            decimalsIn,
            decimalsOut
        );
    }

    function _amountOutPerInX18(
        uint256 amountIn,
        uint256 amountOut,
        uint8 decimalsIn,
        uint8 decimalsOut
    ) private pure returns (uint256) {
        if (amountIn == 0 || amountOut == 0) return 0;
        if (decimalsIn >= decimalsOut) {
            uint256 scale =
                ONE_X18 * _pow10(decimalsIn - decimalsOut);
            return _mulDiv(amountOut, scale, amountIn);
        }
        uint256 denominatorScale =
            _pow10(decimalsOut - decimalsIn);
        if (amountIn > type(uint256).max / denominatorScale) return 0;
        return _mulDiv(
            amountOut,
            ONE_X18,
            amountIn * denominatorScale
        );
    }

    function _sqrtPriceOutPerIn(
        uint160 sqrtPriceX96,
        address token0,
        address token1,
        address tokenIn
    ) private view returns (uint256) {
        (bool ok0, uint8 decimals0) = _readDecimals(token0);
        (bool ok1, uint8 decimals1) = _readDecimals(token1);
        if (!ok0 || !ok1) return 0;

        uint256 ratioX96 = _mulDiv(
            uint256(sqrtPriceX96),
            uint256(sqrtPriceX96),
            Q96
        );
        if (ratioX96 == 0) return 0;

        uint256 forwardX18;
        if (decimals0 >= decimals1) {
            uint256 scale =
                ONE_X18 * _pow10(decimals0 - decimals1);
            forwardX18 = _mulDiv(ratioX96, scale, Q96);
        } else {
            uint256 denominator =
                Q96 * _pow10(decimals1 - decimals0);
            forwardX18 = _mulDiv(
                ratioX96,
                ONE_X18,
                denominator
            );
        }
        if (forwardX18 == 0) return 0;
        if (tokenIn == token0) return forwardX18;
        if (tokenIn == token1) {
            return _mulDiv(ONE_X18, ONE_X18, forwardX18);
        }
        return 0;
    }

    function _readEthUsdX18() private view returns (bool, uint256) {
        (bool roundOk, bytes memory roundData) =
            ETH_USD_ORACLE.staticcall(
                abi.encodeWithSelector(LATEST_ROUND_DATA_SELECTOR)
            );
        if (!roundOk || roundData.length < 160) return (false, 0);
        (
            uint80 roundId,
            int256 answer,
            ,
            uint256 updatedAt,
            uint80 answeredInRound
        ) = abi.decode(
            roundData,
            (uint80, int256, uint256, uint256, uint80)
        );
        if (
            answer <= 0
                || updatedAt == 0
                || updatedAt > block.timestamp
                || block.timestamp - updatedAt > MAX_ORACLE_STALE_SECONDS
                || answeredInRound < roundId
        ) {
            return (false, 0);
        }

        (bool decimalsOk, uint256 decimalsWord) =
            _readWord(ETH_USD_ORACLE, DECIMALS_SELECTOR);
        if (!decimalsOk || decimalsWord > 36) return (false, 0);
        uint8 decimals = uint8(decimalsWord);
        uint256 unsignedAnswer = uint256(answer);
        if (decimals == 18) return (true, unsignedAnswer);
        if (decimals < 18) {
            uint256 scaled =
                _mulDiv(unsignedAnswer, _pow10(18 - decimals), 1);
            return (scaled > 0, scaled);
        }
        return (
            true,
            unsignedAnswer / _pow10(decimals - 18)
        );
    }

    function _readV4State(
        address reader,
        bytes32 poolId
    ) private view returns (bool, uint160, uint128) {
        (bool slotOk, bytes memory slotData) = reader.staticcall(
            abi.encodeWithSelector(GET_SLOT0_SELECTOR, poolId)
        );
        (bool liquidityOk, bytes memory liquidityData) =
            reader.staticcall(
                abi.encodeWithSelector(GET_LIQUIDITY_SELECTOR, poolId)
            );
        if (
            !slotOk
                || !liquidityOk
                || slotData.length < 128
                || liquidityData.length < 32
        ) {
            return (false, 0, 0);
        }
        uint256 sqrtPriceWord;
        uint256 liquidityWord;
        assembly {
            sqrtPriceWord := mload(add(slotData, 32))
            liquidityWord := mload(add(liquidityData, 32))
        }
        if (
            sqrtPriceWord > type(uint160).max
                || liquidityWord > type(uint128).max
        ) {
            return (false, 0, 0);
        }
        return (
            true,
            uint160(sqrtPriceWord),
            uint128(liquidityWord)
        );
    }

    function _readDecimals(
        address token
    ) private view returns (bool, uint8) {
        if (token == ZERO_ADDRESS) return (true, 18);
        (bool ok, uint256 value) =
            _readWord(token, DECIMALS_SELECTOR);
        if (!ok || value > 36) return (false, 0);
        return (true, uint8(value));
    }

    function _readAddress(
        address target,
        bytes4 selector
    ) private view returns (bool, address value) {
        (bool ok, bytes memory data) =
            target.staticcall(abi.encodeWithSelector(selector));
        if (!ok || data.length < 32) return (false, ZERO_ADDRESS);
        uint256 word;
        assembly {
            word := mload(add(data, 32))
        }
        if (word > type(uint160).max) return (false, ZERO_ADDRESS);
        return (true, address(uint160(word)));
    }

    function _readWord(
        address target,
        bytes4 selector
    ) private view returns (bool, uint256 value) {
        (bool ok, bytes memory data) =
            target.staticcall(abi.encodeWithSelector(selector));
        if (!ok || data.length < 32) return (false, 0);
        assembly {
            value := mload(add(data, 32))
        }
        return (true, value);
    }

    function _readReserves(
        address pool
    ) private view returns (bool, uint256 reserve0, uint256 reserve1) {
        (bool ok, bytes memory data) =
            pool.staticcall(
                abi.encodeWithSelector(GET_RESERVES_SELECTOR)
            );
        if (!ok || data.length < 96) return (false, 0, 0);
        assembly {
            reserve0 := mload(add(data, 32))
            reserve1 := mload(add(data, 64))
        }
        if (
            reserve0 > type(uint112).max
                || reserve1 > type(uint112).max
        ) {
            return (false, 0, 0);
        }
        return (true, reserve0, reserve1);
    }

    function _balanceOf(
        address token,
        address account
    ) private view returns (uint256) {
        if (token == ZERO_ADDRESS) return account.balance;
        (bool ok, bytes memory data) = token.staticcall(
            abi.encodeWithSelector(BALANCE_OF_SELECTOR, account)
        );
        if (!ok || data.length < 32) return 0;
        return abi.decode(data, (uint256));
    }

    function _approveToken(
        address token,
        address spender,
        uint256 amount
    ) private returns (bool) {
        if (
            _callOptionalBool(
                token,
                abi.encodeWithSelector(APPROVE_SELECTOR, spender, amount)
            )
        ) {
            return true;
        }
        if (
            !_callOptionalBool(
                token,
                abi.encodeWithSelector(APPROVE_SELECTOR, spender, 0)
            )
        ) {
            return false;
        }
        return _callOptionalBool(
            token,
            abi.encodeWithSelector(APPROVE_SELECTOR, spender, amount)
        );
    }

    function _callOptionalBool(
        address token,
        bytes memory callData
    ) private returns (bool) {
        (bool ok, bytes memory data) = token.call(callData);
        if (!ok) return false;
        if (data.length == 0) return true;
        if (data.length < 32) return false;
        uint256 value;
        assembly {
            value := mload(add(data, 32))
        }
        return value != 0;
    }

    function _matchesPair(
        address token0,
        address token1,
        address expectedA,
        address expectedB
    ) private pure returns (bool) {
        return (
            token0 == expectedA && token1 == expectedB
        ) || (token0 == expectedB && token1 == expectedA);
    }

    function _result(
        PriceStatus status,
        uint256 priceUsdX18,
        uint256 deviationBps
    ) private pure returns (PriceResult memory) {
        return PriceResult({
            status: status,
            priceUsdX18: int256(priceUsdX18),
            quoteSpotDeviationBps: deviationBps
        });
    }

    function _absDiffBps(
        uint256 a,
        uint256 b
    ) private pure returns (uint256) {
        if (a == 0 && b == 0) return 0;
        uint256 maxValue = a > b ? a : b;
        uint256 diff = a > b ? a - b : b - a;
        return _mulDiv(diff, 10000, maxValue);
    }

    function _pow10(
        uint8 exponent
    ) private pure returns (uint256 result) {
        result = 1;
        for (uint8 i = 0; i < exponent; i += 1) {
            result *= 10;
        }
    }

    /// @dev 512-bit mulDiv，使用 Uniswap FullMath 的同类算法避免平方溢出。
    function _mulDiv(
        uint256 a,
        uint256 b,
        uint256 denominator
    ) private pure returns (uint256 result) {
        if (denominator == 0) return 0;
        uint256 prod0;
        uint256 prod1;
        assembly {
            let mm := mulmod(a, b, not(0))
            prod0 := mul(a, b)
            prod1 := sub(sub(mm, prod0), lt(mm, prod0))
        }
        if (prod1 == 0) return prod0 / denominator;
        if (denominator <= prod1) return 0;

        uint256 remainder;
        assembly {
            remainder := mulmod(a, b, denominator)
            prod1 := sub(prod1, gt(remainder, prod0))
            prod0 := sub(prod0, remainder)
        }

        uint256 twos = denominator & (~denominator + 1);
        assembly {
            denominator := div(denominator, twos)
            prod0 := div(prod0, twos)
            twos := add(div(sub(0, twos), twos), 1)
        }
        prod0 |= prod1 * twos;

        uint256 inverse = (3 * denominator) ^ 2;
        inverse *= 2 - denominator * inverse;
        inverse *= 2 - denominator * inverse;
        inverse *= 2 - denominator * inverse;
        inverse *= 2 - denominator * inverse;
        inverse *= 2 - denominator * inverse;
        inverse *= 2 - denominator * inverse;
        result = prod0 * inverse;
    }
}
