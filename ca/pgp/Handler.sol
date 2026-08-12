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
/// @notice PGP-only RouteFi 现价与模拟测税辅助合约。价格只用于前端展示。
/// @dev 价格以用户批准的 1 BTCD = 1 USD 信任锚为基础，不是 Oracle 价格。
contract Handler {
    enum PriceStatus {
        UNAVAILABLE,
        OK,
        INVALID_REQUEST,
        INVALID_ROUTE,
        UNSUPPORTED_ROUTE,
        ORACLE_UNAVAILABLE,
        POOL_READ_FAILED,
        QUALITY_REJECTED,
        SEQUENCER_UNAVAILABLE
    }

    enum PriceSource {
        NONE,
        // ABI-compatible source value. On PGP this means the user-approved
        // TRUSTED_STABLE_ANCHOR, not an independent Oracle.
        ORACLE,
        POOL_SPOT,
        QUOTE_ESTIMATE
    }

    struct PriceResult {
        PriceStatus status;
        PriceSource source;
        int256 priceUsdX18;
        uint256 quoteSpotDeviationBps;
    }

    /// @dev Positive USD prices use normalized scientific notation so values
    /// below 1e-18 USD never collapse to a false zero. For successful results:
    /// priceUsd = priceUsdMantissa * 10 ** priceUsdExponent10.
    struct PriceResultV2 {
        PriceStatus status;
        PriceSource source;
        uint256 priceUsdMantissa;
        int32 priceUsdExponent10;
        uint256 quoteSpotDeviationBps;
    }

    struct TaxExecutionPlan {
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

    error TooManyBatchItems();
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
    error UnsupportedChain(uint256 actualChainId);
    error OnlySelf();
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

    // Verified on PGP explorer and three independent PGP RPC endpoints:
    // https://pgp.elastos.io/address/0x1369a5f999618607bB0bb92892Ef69e2233F88f8
    address private constant WPGA =
        0x1369a5f999618607bB0bb92892Ef69e2233F88f8;
    // User-approved display-only stable anchor. This is a proxy and can be
    // upgraded or minted by its governance; 1 BTCD = 1 USD is a trust boundary.
    // https://pgp.elastos.io/address/0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B
    address private constant BTCD =
        0xF9BF836FEd97a9c9Bfe4D4c28316b9400C59Cc6B;
    // https://pgp.elastos.io/address/0x800E5c441b84a3E809E2ec922BeEE9f32f954B11
    address private constant FIST =
        0x800E5c441b84a3E809E2ec922BeEE9f32f954B11;
    // https://pgp.elastos.io/address/0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681
    address private constant PGP_V2_FACTORY =
        0x0f7A4EBDA3E4b70493Bc7b10E77299E4A0eF8681;
    // Current BTCD proxy dependencies, verified through ProxyAdmin on PGP.
    // https://pgp.elastos.io/address/0x0F0c7369887fB5d87f097803EBd9f73c34239E3a
    address private constant BTCD_IMPLEMENTATION =
        0x0F0c7369887fB5d87f097803EBd9f73c34239E3a;
    // https://pgp.elastos.io/address/0x6dc683EC0259f58E0a7f66D3C97aa01Bc5511BF1
    address private constant BTCD_PROXY_ADMIN =
        0x6dc683EC0259f58E0a7f66D3C97aa01Bc5511BF1;

    uint8 private constant FEE_MODE_FROM_INPUT = 0;
    uint8 private constant FEE_MODE_FROM_OUTPUT = 1;
    uint8 private constant PROTOCOL_V2_LIKE = 0;
    uint8 private constant PROTOCOL_V3_LIKE = 1;
    uint8 private constant TAX_BUY = 1;
    uint8 private constant TAX_SELL = 2;
    uint8 private constant TAX_TRANSFER = 4;
    uint8 private constant STAGE_NONE = 0;
    uint8 private constant STAGE_BUY = 1;
    uint8 private constant STAGE_SELL = 2;
    uint8 private constant STAGE_TRANSFER = 3;

    uint256 private constant ONE_X18 = 1e18;
    uint256 private constant PRICE_MANTISSA_MIN = 1e17;
    uint256 private constant PRICE_MANTISSA_BASE = 1e18;
    uint8 private constant PRICE_MANTISSA_DIGITS = 18;
    uint256 private constant Q96 = 0x1000000000000000000000000;
    uint256 private constant PREFUNDED_TAX_SIMULATION_AMOUNT = 10 ether;
    uint256 private constant PGP_CHAIN_ID = 860621;
    uint256 private constant MIN_BTCD_ANCHOR_RESERVE = 100_000 ether;
    uint256 private constant MAX_ANCHOR_DEVIATION_BPS = 500;
    uint256 private constant MAX_BATCH_SIZE = 20;
    uint256 private constant MAX_ROUTE_LEGS = 4;
    uint256 private constant DEFAULT_PROBE_USD_X18 = 10e18;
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
    bytes4 private constant FACTORY_SELECTOR =
        bytes4(keccak256("factory()"));
    bytes4 private constant GET_PAIR_SELECTOR =
        bytes4(keccak256("getPair(address,address)"));
    bytes4 private constant GET_PROXY_IMPLEMENTATION_SELECTOR =
        bytes4(keccak256("getProxyImplementation(address)"));
    bytes4 private constant GET_PROXY_ADMIN_SELECTOR =
        bytes4(keccak256("getProxyAdmin(address)"));
    bytes4 private constant SLOT0_SELECTOR = bytes4(keccak256("slot0()"));
    bytes4 private constant LIQUIDITY_SELECTOR =
        bytes4(keccak256("liquidity()"));
    bytes4 private constant BALANCE_OF_SELECTOR =
        bytes4(keccak256("balanceOf(address)"));
    bytes4 private constant TRANSFER_SELECTOR =
        bytes4(keccak256("transfer(address,uint256)"));
    bytes4 private constant APPROVE_SELECTOR =
        bytes4(keccak256("approve(address,uint256)"));

    bytes32 private constant BTCD_PROXY_RUNTIME_HASH =
        0x4d9be648c5bf39973670d9f8b481d5d0b971e6a2db2deccc6b98cde21c5dd83e;
    bytes32 private constant BTCD_IMPLEMENTATION_RUNTIME_HASH =
        0xf50260f0c525b3576932d0b425010404587127f47f9650284cc282ddefc10612;
    bytes32 private constant BTCD_PROXY_ADMIN_RUNTIME_HASH =
        0x4e8a5693ecb0da4b8382ea10c4a2de307f3aefc5e894324ea538d420ee085cbc;
    bytes32 private constant PGP_V2_FACTORY_RUNTIME_HASH =
        0x792d12f6b0dea14e408c4bc3678819d7c1474e41784a2d37cbae0ee9ba1fa258;

    address public immutable owner;

    constructor() {
        if (block.chainid != PGP_CHAIN_ID) {
            revert UnsupportedChain(block.chainid);
        }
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

    /// @notice Returns indicative display prices discovered through the
    /// caller-supplied RouteFi QuoteEngine.
    /// @dev QuoteEngine is intentionally not stored in the Handler. The
    /// function is non-view because QuoteEngine cannot run under STATICCALL,
    /// but callers are expected to invoke it through eth_call. Prices are
    /// display-only and must never be used for minOut, authorization, lending,
    /// or liquidation.
    function getTokenPrices(
        address quoteEngine,
        address[] calldata tokens
    ) external returns (PriceResult[] memory results) {
        _validateQuoteEngine(quoteEngine);
        if (tokens.length > MAX_BATCH_SIZE) revert TooManyBatchItems();

        results = new PriceResult[](tokens.length);
        if (tokens.length == 0) return results;
        (bool anchorOk, uint256 pgaUsdX18) = _readStableAnchor();
        for (uint256 i = 0; i < tokens.length; i += 1) {
            results[i] = _toLegacyPriceResult(
                _priceOfV2(
                    quoteEngine,
                    tokens[i],
                    anchorOk,
                    pgaUsdX18
                )
            );
        }
    }

    /// @notice Returns display-only Token/USD prices in normalized scientific
    /// notation while preserving the PGP trusted-stable-anchor model.
    function getTokenPricesV2(
        address quoteEngine,
        address[] calldata tokens
    ) external returns (PriceResultV2[] memory results) {
        _validateQuoteEngine(quoteEngine);
        if (tokens.length > MAX_BATCH_SIZE) revert TooManyBatchItems();

        results = new PriceResultV2[](tokens.length);
        if (tokens.length == 0) return results;
        (bool anchorOk, uint256 pgaUsdX18) = _readStableAnchor();
        for (uint256 i = 0; i < tokens.length; i += 1) {
            results[i] = _priceOfV2(
                quoteEngine,
                tokens[i],
                anchorOk,
                pgaUsdX18
            );
        }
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
                        || !_areDirectReverseRoutes(
                            request.buyRoute,
                            request.sellRoute
                        )
                )
        ) {
            revert InvalidTaxRoute(STAGE_SELL);
        }

        TaxExecutionPlan memory plan = TaxExecutionPlan({
            buyRoute: request.buyRoute,
            sellRoute: request.sellRoute,
            buyExpectedOut: request.buyExpectedOut
        });
        _simulateTokenTaxes(routeFi, request.base, plan);
    }

    function _priceOfV2(
        address quoteEngine,
        address token,
        bool anchorOk,
        uint256 pgaUsdX18
    ) private returns (PriceResultV2 memory) {
        if (!anchorOk) {
            return _resultV2(
                PriceStatus.ORACLE_UNAVAILABLE,
                PriceSource.NONE,
                0,
                0,
                0
            );
        }
        if (token == ZERO_ADDRESS || token == WPGA) {
            (
                bool anchorPriceOk,
                uint256 anchorMantissa,
                int32 anchorExponent10
            ) = _scientificFromInteger(pgaUsdX18, -18);
            if (!anchorPriceOk) {
                return _resultV2(
                    PriceStatus.ORACLE_UNAVAILABLE,
                    PriceSource.NONE,
                    0,
                    0,
                    0
                );
            }
            return _resultV2(
                PriceStatus.OK,
                PriceSource.ORACLE,
                anchorMantissa,
                anchorExponent10,
                0
            );
        }
        if (token == BTCD) {
            (
                bool stablePriceOk,
                uint256 stableMantissa,
                int32 stableExponent10
            ) = _scientificFromInteger(ONE_X18, -18);
            if (!stablePriceOk) {
                return _resultV2(
                    PriceStatus.ORACLE_UNAVAILABLE,
                    PriceSource.NONE,
                    0,
                    0,
                    0
                );
            }
            return _resultV2(
                PriceStatus.OK,
                PriceSource.ORACLE,
                stableMantissa,
                stableExponent10,
                0
            );
        }
        if (token.code.length == 0) {
            return _resultV2(
                PriceStatus.INVALID_REQUEST,
                PriceSource.NONE,
                0,
                0,
                0
            );
        }

        (bool decimalsOk, uint8 tokenDecimals) = _readDecimals(token);
        if (!decimalsOk) {
            return _resultV2(
                PriceStatus.POOL_READ_FAILED,
                PriceSource.NONE,
                0,
                0,
                0
            );
        }

        uint256 probeAmountIn = _mulDiv(
            DEFAULT_PROBE_USD_X18,
            ONE_X18,
            pgaUsdX18
        );
        if (probeAmountIn == 0) {
            return _resultV2(
                PriceStatus.ORACLE_UNAVAILABLE,
                PriceSource.NONE,
                0,
                0,
                0
            );
        }

        QuoteParams memory params = QuoteParams({
            tokenIn: WPGA,
            tokenOut: token,
            amountIn: probeAmountIn,
            amountOut: 0,
            feeMode: FEE_MODE_FROM_INPUT
        });
        (bool quoteOk, QuoteResult memory quote) =
            _quoteBestExactInput(quoteEngine, params);
        if (
            !quoteOk
                || !quote.ok
                || quote.amountIn != probeAmountIn
                || quote.amountOut == 0
        ) {
            return _resultV2(
                PriceStatus.UNAVAILABLE,
                PriceSource.NONE,
                0,
                0,
                0
            );
        }
        if (
            !_hasValidStructure(quote.route, WPGA, token)
                || !_hasValidRouteHash(quoteEngine, quote.route)
        ) {
            return _resultV2(
                PriceStatus.INVALID_ROUTE,
                PriceSource.NONE,
                0,
                0,
                0
            );
        }

        (
            bool quotePriceOk,
            uint256 quotePriceMantissa,
            int32 quotePriceExponent10
        ) = _priceFromQuote(
            pgaUsdX18,
            quote.amountIn,
            quote.amountOut,
            tokenDecimals
        );
        if (!quotePriceOk) {
            return _resultV2(
                PriceStatus.UNAVAILABLE,
                PriceSource.NONE,
                0,
                0,
                0
            );
        }

        uint256 quoteOutPerInX18 = _amountOutPerInX18(
            quote.amountIn,
            quote.amountOut,
            18,
            tokenDecimals
        );
        if (quoteOutPerInX18 == 0) {
            return _resultV2(
                PriceStatus.OK,
                PriceSource.QUOTE_ESTIMATE,
                quotePriceMantissa,
                quotePriceExponent10,
                0
            );
        }

        uint256 routeOutPerInX18 = ONE_X18;
        bool spotAvailable = true;
        for (uint256 i = 0; i < quote.route.legs.length; i += 1) {
            (PriceStatus status, uint256 legOutPerInX18) =
                _spotOutPerIn(quote.route.legs[i]);
            if (status != PriceStatus.OK) {
                spotAvailable = false;
                break;
            }
            routeOutPerInX18 = _mulDiv(
                routeOutPerInX18,
                legOutPerInX18,
                ONE_X18
            );
            if (routeOutPerInX18 == 0) {
                spotAvailable = false;
                break;
            }
        }

        if (!spotAvailable) {
            return _resultV2(
                PriceStatus.OK,
                PriceSource.QUOTE_ESTIMATE,
                quotePriceMantissa,
                quotePriceExponent10,
                0
            );
        }

        uint256 deviationBps =
            _absDiffBps(routeOutPerInX18, quoteOutPerInX18);
        (
            bool spotPriceOk,
            uint256 spotPriceMantissa,
            int32 spotPriceExponent10
        ) = _scientificFromMulDiv(
            pgaUsdX18,
            1,
            routeOutPerInX18,
            0
        );
        if (!spotPriceOk) {
            return _resultV2(
                PriceStatus.OK,
                PriceSource.QUOTE_ESTIMATE,
                quotePriceMantissa,
                quotePriceExponent10,
                0
            );
        }
        return _resultV2(
            PriceStatus.OK,
            PriceSource.POOL_SPOT,
            spotPriceMantissa,
            spotPriceExponent10,
            deviationBps
        );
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

        RouteFiRoute memory buyRoute = plan.buyRoute;
        uint256 expectedBuyOut = plan.buyExpectedOut;
        uint256 tokenBalanceBeforeBuy = _balanceOf(
            buyParams.tokenOut,
            address(this)
        );

        (bool buyOk, uint256 amountOut) = _simulateBuy(
            routeFi.swapExecutor,
            request,
            buyParams,
            buyRoute,
            sampleAmountIn,
            tokenBalanceBeforeBuy
        );
        if (!buyOk || amountOut == 0) {
            _revertTaxResult(state, STAGE_BUY, expectedBuyOut);
        }
        state.statusBits |= TAX_BUY;
        state.actualBuyOut = amountOut;

        if ((request.flags & TAX_TRANSFER) != 0) {
            _simulateTransfer(
                request,
                buyParams.tokenOut,
                amountOut,
                state
            );
        }
        if ((request.flags & TAX_SELL) != 0) {
            uint256 tokenBalanceBeforeSell = _balanceOf(
                buyParams.tokenOut,
                address(this)
            );
            uint256 simulatedSellAmount =
                tokenBalanceBeforeSell > tokenBalanceBeforeBuy
                    ? tokenBalanceBeforeSell - tokenBalanceBeforeBuy
                    : 0;
            _simulateSell(
                routeFi,
                request,
                buyParams.tokenOut,
                simulatedSellAmount,
                plan,
                state
            );
        }
        _revertTaxResult(state, state.failedStage, expectedBuyOut);
    }

    function _simulateBuy(
        address swapExecutor,
        TaxSimulationRequest calldata request,
        QuoteParams memory buyParams,
        RouteFiRoute memory buyRoute,
        uint256 sampleAmountIn,
        uint256 beforeBalance
    ) private returns (bool, uint256) {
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
        uint256 simulationBalance,
        TaxState memory state
    ) private {
        uint256 transferBps =
            request.transferBps == 0 ? 1000 : request.transferBps;
        if (transferBps > 10000) transferBps = 10000;
        uint256 transferAmount =
            _mulDiv(simulationBalance, transferBps, 10000);
        if (transferAmount == 0) {
            state.failedStage = STAGE_TRANSFER;
            return;
        }

        address probe = request.transferProbe == ZERO_ADDRESS
            ? 0x000000000000000000000000000000000000dEaD
            : request.transferProbe;
        if (
            probe == address(this)
                || probe == token
                || probe.code.length != 0
        ) {
            state.failedStage = STAGE_TRANSFER;
            return;
        }
        (bool senderBeforeOk, uint256 senderBefore) =
            _tryBalanceOf(token, address(this));
        (bool receiverBeforeOk, uint256 receiverBefore) =
            _tryBalanceOf(token, probe);
        bool ok = _callOptionalBool(
            token,
            abi.encodeWithSelector(
                TRANSFER_SELECTOR,
                probe,
                transferAmount
            )
        );
        (bool senderAfterOk, uint256 senderAfter) =
            _tryBalanceOf(token, address(this));
        (bool receiverAfterOk, uint256 receiverAfter) =
            _tryBalanceOf(token, probe);
        state.transferSent = transferAmount;
        if (
            !ok
                || !senderBeforeOk
                || !senderAfterOk
                || !receiverBeforeOk
                || !receiverAfterOk
                || senderAfter >= senderBefore
                || senderBefore - senderAfter < transferAmount
                || receiverAfter < receiverBefore
        ) {
            state.failedStage = STAGE_TRANSFER;
            return;
        }
        state.transferReceived = receiverAfter - receiverBefore;
        state.statusBits |= TAX_TRANSFER;
    }

    function _simulateSell(
        RouteFiContracts calldata routeFi,
        TaxSimulationRequest calldata request,
        address sellToken,
        uint256 sellAmount,
        TaxExecutionPlan memory plan,
        TaxState memory state
    ) private {
        QuoteParams memory sellParams = request.sellParams;
        if (sellAmount == 0) {
            if (state.failedStage == STAGE_NONE) {
                state.failedStage = STAGE_SELL;
            }
            return;
        }
        sellParams.amountIn = sellAmount;

        RouteFiRoute memory sellRoute = plan.sellRoute;
        QuoteResult memory sellQuote = _quoteRouteExactInput(
            routeFi.quoteEngine,
            sellParams,
            sellRoute
        );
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
        (bool ok,) = _callSwapExactInputWithRoute(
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
            afterOut > beforeOut ? afterOut - beforeOut : 0;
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

    function _quoteBestExactInput(
        address quoteEngine,
        QuoteParams memory params
    ) private returns (bool ok, QuoteResult memory result) {
        (bool success, bytes memory data) = quoteEngine.call(
            abi.encodeWithSelector(
                QUOTE_BEST_EXACT_INPUT_SELECTOR,
                params,
                DEFAULT_SLIPPAGE_BPS
            )
        );
        if (!success || data.length == 0) return (false, result);
        try this.__decodeQuoteResult(data) returns (
            QuoteResult memory decoded
        ) {
            return (true, decoded);
        } catch {
            return (false, result);
        }
    }

    function __decodeQuoteResult(
        bytes calldata data
    ) external view returns (QuoteResult memory result) {
        if (msg.sender != address(this)) revert OnlySelf();
        return abi.decode(data, (QuoteResult));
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
        _validateQuoteEngine(routeFi.quoteEngine);
        if (
            routeFi.swapExecutor == ZERO_ADDRESS
                || routeFi.swapExecutor.code.length == 0
        ) {
            revert InvalidSwapExecutor();
        }
    }

    function _validateQuoteEngine(address quoteEngine) private view {
        if (
            quoteEngine == ZERO_ADDRESS
                || quoteEngine.code.length == 0
        ) {
            revert InvalidQuoteEngine();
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
        ) && _isSupportedV2V3Route(route);
    }

    function _isSupportedV2V3Route(
        RouteFiRoute memory route
    ) private pure returns (bool) {
        if (
            route.poolHopCount != route.legs.length
                || route.legs.length == 0
        ) {
            return false;
        }
        for (uint256 i = 0; i < route.legs.length; i += 1) {
            RouteFiLeg memory leg = route.legs[i];
            if (
                leg.poolHops != 1
                    || (
                        leg.protocolType != PROTOCOL_V2_LIKE
                            && leg.protocolType != PROTOCOL_V3_LIKE
                    )
                    || !_hasCanonicalAdapterData(leg)
            ) {
                return false;
            }
        }
        return true;
    }

    function _areDirectReverseRoutes(
        RouteFiRoute memory buyRoute,
        RouteFiRoute memory sellRoute
    ) private pure returns (bool) {
        uint256 legCount = buyRoute.legs.length;
        if (
            legCount == 0
                || sellRoute.legs.length != legCount
                || sellRoute.poolHopCount != buyRoute.poolHopCount
        ) {
            return false;
        }
        for (uint256 i = 0; i < legCount; i += 1) {
            RouteFiLeg memory buyLeg = buyRoute.legs[legCount - 1 - i];
            RouteFiLeg memory sellLeg = sellRoute.legs[i];
            if (
                sellLeg.protocolType != buyLeg.protocolType
                    || sellLeg.venueKey != buyLeg.venueKey
                    || sellLeg.adapter != buyLeg.adapter
                    || sellLeg.tokenIn != buyLeg.tokenOut
                    || sellLeg.tokenOut != buyLeg.tokenIn
                    || sellLeg.pool != buyLeg.pool
                    || sellLeg.fee != buyLeg.fee
                    || sellLeg.poolHops != buyLeg.poolHops
                    || !_hasCanonicalAdapterData(sellLeg)
            ) {
                return false;
            }
        }
        return true;
    }

    function _hasCanonicalAdapterData(
        RouteFiLeg memory leg
    ) private pure returns (bool) {
        bytes memory expected;
        if (leg.protocolType == PROTOCOL_V2_LIKE) {
            address[] memory path = new address[](2);
            path[0] = leg.tokenIn;
            path[1] = leg.tokenOut;
            expected = abi.encode(path);
        } else if (leg.protocolType == PROTOCOL_V3_LIKE) {
            expected = abi.encode(
                abi.encodePacked(
                    leg.tokenIn,
                    leg.fee,
                    leg.tokenOut
                )
            );
        } else {
            return false;
        }
        return keccak256(leg.adapterData) == keccak256(expected);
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
            return routeToken == ZERO_ADDRESS || routeToken == WPGA;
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
        RouteFiLeg memory leg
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
        return (PriceStatus.UNSUPPORTED_ROUTE, 0);
    }

    function _v2SpotOutPerIn(
        RouteFiLeg memory leg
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
        RouteFiLeg memory leg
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

    /// @dev Reads the user-approved BTCD stable anchor. Every dependency is
    /// fail-closed: proxy/runtime drift, ProxyAdmin drift, invalid Factory
    /// pairs, insufficient BTCD liquidity, or cross-pool deviation makes all
    /// prices unavailable.
    function _readStableAnchor() private view returns (bool, uint256) {
        if (
            BTCD.codehash != BTCD_PROXY_RUNTIME_HASH
                || BTCD_IMPLEMENTATION.codehash
                    != BTCD_IMPLEMENTATION_RUNTIME_HASH
                || BTCD_PROXY_ADMIN.codehash
                    != BTCD_PROXY_ADMIN_RUNTIME_HASH
                || PGP_V2_FACTORY.codehash
                    != PGP_V2_FACTORY_RUNTIME_HASH
        ) {
            return (false, 0);
        }

        (bool implementationOk, address implementation) =
            _readAddressWithOneArg(
                BTCD_PROXY_ADMIN,
                GET_PROXY_IMPLEMENTATION_SELECTOR,
                BTCD
            );
        (bool adminOk, address admin) =
            _readAddressWithOneArg(
                BTCD_PROXY_ADMIN,
                GET_PROXY_ADMIN_SELECTOR,
                BTCD
            );
        if (
            !implementationOk
                || implementation != BTCD_IMPLEMENTATION
                || !adminOk
                || admin != BTCD_PROXY_ADMIN
        ) {
            return (false, 0);
        }

        (bool btcdDecimalsOk, uint8 btcdDecimals) =
            _readDecimals(BTCD);
        if (!btcdDecimalsOk || btcdDecimals != 18) {
            return (false, 0);
        }

        (bool mainPairOk, address mainPair) =
            _readFactoryPair(BTCD, WPGA);
        (
            bool mainRateOk,
            uint256 pgaUsdX18,
            uint256 mainBtcdReserve
        ) = _readPairRate(mainPair, WPGA, BTCD);
        if (
            !mainPairOk
                || !mainRateOk
                || pgaUsdX18 == 0
                || mainBtcdReserve < MIN_BTCD_ANCHOR_RESERVE
        ) {
            return (false, 0);
        }

        (bool btcdFistPairOk, address btcdFistPair) =
            _readFactoryPair(BTCD, FIST);
        (bool btcdFistRateOk, uint256 fistPerBtcdX18,) =
            _readPairRate(btcdFistPair, BTCD, FIST);
        (bool wpgaFistPairOk, address wpgaFistPair) =
            _readFactoryPair(WPGA, FIST);
        (bool wpgaFistRateOk, uint256 fistPerWpgaX18,) =
            _readPairRate(wpgaFistPair, WPGA, FIST);
        if (
            !btcdFistPairOk
                || !btcdFistRateOk
                || !wpgaFistPairOk
                || !wpgaFistRateOk
                || fistPerBtcdX18 == 0
                || fistPerWpgaX18 == 0
        ) {
            return (false, 0);
        }

        uint256 crossPgaUsdX18 =
            _mulDiv(fistPerWpgaX18, ONE_X18, fistPerBtcdX18);
        if (
            crossPgaUsdX18 == 0
                || _absDiffBps(pgaUsdX18, crossPgaUsdX18)
                    > MAX_ANCHOR_DEVIATION_BPS
        ) {
            return (false, 0);
        }
        return (true, pgaUsdX18);
    }

    function _readFactoryPair(
        address tokenA,
        address tokenB
    ) private view returns (bool, address pair) {
        (bool ok, bytes memory data) =
            PGP_V2_FACTORY.staticcall(
                abi.encodeWithSelector(
                    GET_PAIR_SELECTOR,
                    tokenA,
                    tokenB
                )
            );
        if (!ok || data.length < 32) return (false, ZERO_ADDRESS);
        uint256 word;
        assembly {
            word := mload(add(data, 32))
        }
        if (word > type(uint160).max) return (false, ZERO_ADDRESS);
        pair = address(uint160(word));
        return (
            pair != ZERO_ADDRESS && pair.code.length > 0,
            pair
        );
    }

    function _readPairRate(
        address pair,
        address tokenIn,
        address tokenOut
    )
        private
        view
        returns (bool, uint256 outPerInX18, uint256 reserveOut)
    {
        if (pair == ZERO_ADDRESS || pair.code.length == 0) {
            return (false, 0, 0);
        }
        (bool factoryOk, address factory) =
            _readAddress(pair, FACTORY_SELECTOR);
        (bool token0Ok, address token0) =
            _readAddress(pair, TOKEN0_SELECTOR);
        (bool token1Ok, address token1) =
            _readAddress(pair, TOKEN1_SELECTOR);
        (bool reservesOk, uint256 reserve0, uint256 reserve1) =
            _readReserves(pair);
        if (
            !factoryOk
                || factory != PGP_V2_FACTORY
                || !token0Ok
                || !token1Ok
                || !reservesOk
                || reserve0 == 0
                || reserve1 == 0
        ) {
            return (false, 0, 0);
        }

        uint256 reserveIn;
        if (token0 == tokenIn && token1 == tokenOut) {
            reserveIn = reserve0;
            reserveOut = reserve1;
        } else if (token1 == tokenIn && token0 == tokenOut) {
            reserveIn = reserve1;
            reserveOut = reserve0;
        } else {
            return (false, 0, 0);
        }
        outPerInX18 =
            _reserveOutPerIn(
                reserveIn,
                reserveOut,
                tokenIn,
                tokenOut
            );
        return (outPerInX18 > 0, outPerInX18, reserveOut);
    }

    function _readAddressWithOneArg(
        address target,
        bytes4 selector,
        address argument
    ) private view returns (bool, address value) {
        (bool ok, bytes memory data) =
            target.staticcall(
                abi.encodeWithSelector(selector, argument)
            );
        if (!ok || data.length < 32) return (false, ZERO_ADDRESS);
        uint256 word;
        assembly {
            word := mload(add(data, 32))
        }
        if (word > type(uint160).max) return (false, ZERO_ADDRESS);
        return (true, address(uint160(word)));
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
        (bool ok, uint256 value) = _tryBalanceOf(token, account);
        return ok ? value : 0;
    }

    function _tryBalanceOf(
        address token,
        address account
    ) private view returns (bool, uint256) {
        if (token == ZERO_ADDRESS) return (true, account.balance);
        (bool ok, bytes memory data) = token.staticcall(
            abi.encodeWithSelector(BALANCE_OF_SELECTOR, account)
        );
        if (!ok || data.length < 32) return (false, 0);
        return (true, abi.decode(data, (uint256)));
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
        if (data.length != 32) return false;
        uint256 value;
        assembly {
            value := mload(add(data, 32))
        }
        return value == 1;
    }

    function _result(
        PriceStatus status,
        PriceSource source,
        uint256 priceUsdX18,
        uint256 deviationBps
    ) private pure returns (PriceResult memory) {
        return PriceResult({
            status: status,
            source: source,
            priceUsdX18: int256(priceUsdX18),
            quoteSpotDeviationBps: deviationBps
        });
    }

    function _resultV2(
        PriceStatus status,
        PriceSource source,
        uint256 priceUsdMantissa,
        int32 priceUsdExponent10,
        uint256 deviationBps
    ) private pure returns (PriceResultV2 memory) {
        return PriceResultV2({
            status: status,
            source: source,
            priceUsdMantissa: priceUsdMantissa,
            priceUsdExponent10: priceUsdExponent10,
            quoteSpotDeviationBps: deviationBps
        });
    }

    function _toLegacyPriceResult(
        PriceResultV2 memory resultV2
    ) private pure returns (PriceResult memory) {
        if (resultV2.status != PriceStatus.OK) {
            return _result(
                resultV2.status,
                resultV2.source,
                0,
                resultV2.quoteSpotDeviationBps
            );
        }
        uint256 priceUsdX18 = _scientificToX18(
            resultV2.priceUsdMantissa,
            resultV2.priceUsdExponent10
        );
        if (
            priceUsdX18 == 0
                || priceUsdX18 > uint256(type(int256).max)
        ) {
            return _result(
                PriceStatus.UNAVAILABLE,
                PriceSource.NONE,
                0,
                0
            );
        }
        return _result(
            PriceStatus.OK,
            resultV2.source,
            priceUsdX18,
            resultV2.quoteSpotDeviationBps
        );
    }

    function _priceFromQuote(
        uint256 anchorUsdX18,
        uint256 amountIn,
        uint256 amountOut,
        uint8 tokenDecimals
    ) private pure returns (bool, uint256, int32) {
        int32 exponentAdjustment = int32(uint32(tokenDecimals)) - 36;
        return _scientificFromMulDiv(
            anchorUsdX18,
            amountIn,
            amountOut,
            exponentAdjustment
        );
    }

    function _scientificFromInteger(
        uint256 value,
        int32 exponentAdjustment
    ) private pure returns (bool, uint256, int32) {
        if (value == 0) return (false, 0, 0);
        uint8 digits = _decimalDigits(value);
        uint256 mantissa;
        int32 exponent10 = exponentAdjustment;
        if (digits > PRICE_MANTISSA_DIGITS) {
            uint8 shift = digits - PRICE_MANTISSA_DIGITS;
            mantissa = value / _pow10(shift);
            exponent10 += int32(uint32(shift));
        } else if (digits < PRICE_MANTISSA_DIGITS) {
            uint8 shift = PRICE_MANTISSA_DIGITS - digits;
            mantissa = value * _pow10(shift);
            exponent10 -= int32(uint32(shift));
        } else {
            mantissa = value;
        }
        return (true, mantissa, exponent10);
    }

    function _scientificFromMulDiv(
        uint256 left,
        uint256 right,
        uint256 denominator,
        int32 exponentAdjustment
    ) private pure returns (bool, uint256, int32) {
        if (left == 0 || right == 0 || denominator == 0) {
            return (false, 0, 0);
        }
        (bool leftOk, uint256 leftMantissa, int32 leftExponent) =
            _scientificFromInteger(left, 0);
        (bool rightOk, uint256 rightMantissa, int32 rightExponent) =
            _scientificFromInteger(right, 0);
        (
            bool denominatorOk,
            uint256 denominatorMantissa,
            int32 denominatorExponent
        ) = _scientificFromInteger(denominator, 0);
        if (!leftOk || !rightOk || !denominatorOk) {
            return (false, 0, 0);
        }

        uint256 mantissa = _mulDiv(
            leftMantissa,
            rightMantissa,
            denominatorMantissa
        );
        if (mantissa == 0) return (false, 0, 0);
        int32 exponent10 = leftExponent + rightExponent
            - denominatorExponent + exponentAdjustment;
        while (mantissa < PRICE_MANTISSA_MIN) {
            mantissa *= 10;
            exponent10 -= 1;
        }
        while (mantissa >= PRICE_MANTISSA_BASE) {
            mantissa /= 10;
            exponent10 += 1;
        }
        return (true, mantissa, exponent10);
    }

    function _scientificToX18(
        uint256 mantissa,
        int32 exponent10
    ) private pure returns (uint256) {
        if (mantissa == 0) return 0;
        int256 scaleExponent = int256(exponent10) + 18;
        if (scaleExponent >= 0) {
            if (scaleExponent > 77) return 0;
            uint256 scale = _pow10(uint8(uint256(scaleExponent)));
            if (mantissa > type(uint256).max / scale) return 0;
            return mantissa * scale;
        }
        uint256 divisorExponent = uint256(-scaleExponent);
        if (divisorExponent > 77) return 0;
        return mantissa / _pow10(uint8(divisorExponent));
    }

    function _decimalDigits(
        uint256 value
    ) private pure returns (uint8 digits) {
        while (value > 0) {
            digits += 1;
            value /= 10;
        }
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
        // FullMath relies on arithmetic modulo 2^256 while stitching the
        // 512-bit product and computing the modular inverse.
        unchecked {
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
}
