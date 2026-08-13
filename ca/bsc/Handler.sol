// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @title Handler
/// @notice BSC-only 的 RouteFi / 内盘参考价和模拟测税辅助合约。所有价格仅用于前端展示。
contract Handler {
    enum PriceKind {
        ROUTEFI,
        FOURMEME,
        OPENFOUR,
        FLAP,
        CHEESE
    }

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
        ORACLE,
        POOL_SPOT,
        QUOTE_ESTIMATE
    }

    struct PriceRequest {
        PriceKind kind;
        address token;
    }

    struct CheesePoolState {
        address token;
        address quoteToken;
        uint256 reserveBase;
        uint256 reserveQuote;
        uint8 state;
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

    struct Leg {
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

    struct Route {
        Leg[] legs;
        uint8 poolHopCount;
        bytes32 routeHash;
    }

    struct QuoteResult {
        bool ok;
        Route route;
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
        Route buyRoute;
        Route sellRoute;
        uint256 buyExpectedOut;
    }

    struct TaxExecutionPlan {
        bool providedRoutes;
        Route buyRoute;
        Route sellRoute;
        uint256 buyExpectedOut;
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
    error OnlySelf();
    error InvalidTaxRoute(uint8 stage);
    error InvalidQuoteEngine();
    error InvalidSwapExecutor();
    error Unauthorized();
    error NoBNBToWithdraw();
    error BNBTransferFailed();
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

    event BNBWithdrawn(address indexed recipient, uint256 amount);

    address private constant ZERO_ADDRESS = address(0);
    address private constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;
    address private constant BNB_USD_ORACLE = 0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE;
    address private constant UNISWAP_V4_STATE_VIEW = 0xd13Dd3D6E93f276FAfc9Db9E6BB47C1180aeE0c4;
    address private constant FOURMEME = 0x5c952063c7fc8610FFDB798152D69F0B9550762b;
    address private constant OPENFOUR = 0xebe7b6C1089D9F72aD07f34E36d898e44E5e27f3;
    address private constant OPENFOUR_HELPER = 0x97DA82f56FEF1A0B974587a48135fa9dA2A4E905;
    address private constant FLAP = 0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0;
    // CheesePad BSC PoolManager，已用 BscScan 字节码和主网只读调用核验：
    // https://bscscan.com/address/0xD9CcE715619fA9082d21375B6B37A3a0d99138F4
    address private constant CHEESE_POOL_MANAGER = 0xD9CcE715619fA9082d21375B6B37A3a0d99138F4;

    uint8 private constant FEE_MODE_FROM_INPUT = 0;
    uint8 private constant PROTOCOL_V2_LIKE = 0;
    uint8 private constant PROTOCOL_V3_LIKE = 1;
    uint8 private constant PROTOCOL_INFINITY = 2;
    uint8 private constant PROTOCOL_UNISWAP_V4 = 4;
    uint8 private constant PROTOCOL_NATIVE_BRIDGE = 5;
    uint256 private constant ONE_X18 = 1e18;
    uint256 private constant PRICE_MANTISSA_MIN = 1e17;
    uint256 private constant PRICE_MANTISSA_BASE = 1e18;
    uint8 private constant PRICE_MANTISSA_DIGITS = 18;
    uint256 private constant Q96 = 0x1000000000000000000000000;
    uint256 private constant DEFAULT_PROBE_USD_X18 = 10e18;
    uint256 private constant PREFUNDED_TAX_SIMULATION_AMOUNT = 0.001 ether;
    uint256 private constant MAX_ORACLE_STALE_SECONDS = 3600;
    uint256 private constant MAX_BATCH_SIZE = 20;
    uint256 private constant MAX_ROUTE_LEGS = 4;
    uint16 private constant DEFAULT_SLIPPAGE_BPS = 100;

    int256 private constant POOL_ROUTEFI = 0;
    int256 private constant POOL_FOURMEME = 1;
    int256 private constant POOL_OPENFOUR = 2;
    int256 private constant POOL_FLAP = 3;
    int256 private constant POOL_CHEESE = 4;

    uint8 private constant TAX_BUY = 1;
    uint8 private constant TAX_SELL = 2;
    uint8 private constant TAX_TRANSFER = 4;
    uint8 private constant STAGE_NONE = 0;
    uint8 private constant STAGE_BUY = 1;
    uint8 private constant STAGE_SELL = 2;
    uint8 private constant STAGE_TRANSFER = 3;

    bytes4 private constant QUOTE_BEST_EXACT_INPUT_SELECTOR =
        bytes4(keccak256("quoteBestExactInput((address,address,uint256,uint256,uint8),uint16)"));
    bytes4 private constant QUOTE_ROUTE_EXACT_INPUT_SELECTOR = bytes4(
        keccak256(
            "quoteRouteExactInput((address,address,uint256,uint256,uint8),((uint8,bytes32,address,address,address,address,uint24,bytes,uint8)[],uint8,bytes32),uint16)"
        )
    );
    bytes4 private constant SWAP_EXACT_INPUT_WITH_ROUTE_SELECTOR = bytes4(
        keccak256(
            "swapExactInputWithRoute((address,address,uint256,uint256,uint8),((uint8,bytes32,address,address,address,address,uint24,bytes,uint8)[],uint8,bytes32),uint256,address,uint256)"
        )
    );
    bytes4 private constant OWNER_SELECTOR = bytes4(keccak256("owner()"));
    bytes4 private constant CONFIGURATOR_SELECTOR = bytes4(keccak256("configurator()"));
    bytes4 private constant CHEESE_POOL_BY_TOKEN_SELECTOR =
        bytes4(keccak256("getBondingCurvePoolByToken(address)"));
    bytes4 private constant OPENFOUR_TOKENS_SELECTOR = bytes4(keccak256("tokens(address)"));
    bytes4 private constant TOKEN_PHASE_SELECTOR = bytes4(keccak256("tokenPhase()"));
    bytes4 private constant BALANCE_OF_SELECTOR = bytes4(keccak256("balanceOf(address)"));
    bytes4 private constant TRANSFER_SELECTOR = bytes4(keccak256("transfer(address,uint256)"));
    bytes4 private constant APPROVE_SELECTOR = bytes4(keccak256("approve(address,uint256)"));

    address public immutable owner;

    constructor() {
        owner = msg.sender;
    }

    receive() external payable {}

    function withdrawAllBNB() external {
        if (msg.sender != owner) revert Unauthorized();
        uint256 amount = address(this).balance;
        if (amount == 0) revert NoBNBToWithdraw();

        (bool ok,) = payable(owner).call{ value: amount }("");
        if (!ok) revert BNBTransferFailed();
        emit BNBWithdrawn(owner, amount);
    }

    function detectTokenPoolTypes(address[] calldata tokens) external view returns (int256[] memory poolTypes) {
        if (tokens.length > MAX_BATCH_SIZE) revert TooManyBatchItems();
        poolTypes = new int256[](tokens.length);
        for (uint256 i = 0; i < tokens.length; i += 1) {
            poolTypes[i] = _detectTokenPoolType(tokens[i]);
        }
    }

    // 这里故意不是 view：RouteFi QuoteEngine 在 EVM STATICCALL 下会失败，前端仍应通过 eth_call 调用。
    function getTokenPrices(RouteFiContracts calldata routeFi, PriceRequest[] calldata requests)
        external
        returns (int256[] memory prices)
    {
        _validateRouteFiContracts(routeFi);
        if (requests.length > MAX_BATCH_SIZE) revert TooManyBatchItems();
        prices = new int256[](requests.length);
        for (uint256 i = 0; i < requests.length; i += 1) {
            try this.__priceOf(routeFi.quoteEngine, requests[i]) returns (int256 price) {
                prices[i] = price;
            } catch {
                prices[i] = 0;
            }
        }
    }

    /// @notice Returns BSC RouteFi/internal-pool display prices using
    /// normalized scientific notation while preserving PriceRequest.kind.
    function getTokenPricesV2(
        RouteFiContracts calldata routeFi,
        PriceRequest[] calldata requests
    ) external returns (PriceResultV2[] memory results) {
        _validateRouteFiContracts(routeFi);
        if (requests.length > MAX_BATCH_SIZE) revert TooManyBatchItems();
        results = new PriceResultV2[](requests.length);
        for (uint256 i = 0; i < requests.length; i += 1) {
            try this.__priceOfV2(routeFi.quoteEngine, requests[i]) returns (
                PriceResultV2 memory result
            ) {
                results[i] = result;
            } catch {
                results[i] = _resultV2(
                    PriceStatus.UNAVAILABLE,
                    PriceSource.NONE,
                    0,
                    0,
                    0
                );
            }
        }
    }

    function simulateTokenTaxes(RouteFiContracts calldata routeFi, TaxSimulationRequest calldata request) external payable {
        _validateRouteFiContracts(routeFi);
        TaxExecutionPlan memory plan;
        _simulateTokenTaxes(routeFi, request, plan);
    }

    function simulateTokenTaxesWithRoutes(
        RouteFiContracts calldata routeFi,
        RoutedTaxSimulationRequest calldata request
    ) external payable {
        _validateRouteFiContracts(routeFi);
        if (request.buyExpectedOut == 0 || !_isValidTaxRoute(request.buyRoute, request.base.buyParams)) {
            revert InvalidTaxRoute(STAGE_BUY);
        }
        if ((request.base.flags & TAX_SELL) != 0 && !_isValidTaxRoute(request.sellRoute, request.base.sellParams)) {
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

    function _simulateTokenTaxes(
        RouteFiContracts calldata routeFi,
        TaxSimulationRequest calldata request,
        TaxExecutionPlan memory plan
    ) private {
        TaxState memory state;
        QuoteParams memory buyParams = request.buyParams;

        if (buyParams.tokenIn != ZERO_ADDRESS) {
            revert TaxSimulationResult(0, STAGE_BUY, 0, 0, 0, 0, 0, 0);
        }

        uint256 sampleAmountIn;
        if (msg.value > 0) {
            if (msg.value != buyParams.amountIn) {
                revert TaxSimulationResult(0, STAGE_BUY, 0, 0, 0, 0, 0, 0);
            }
            sampleAmountIn = msg.value;
        } else {
            sampleAmountIn = PREFUNDED_TAX_SIMULATION_AMOUNT;
        }
        buyParams.amountIn = sampleAmountIn;

        Route memory buyRoute;
        uint256 expectedBuyOut;
        if (plan.providedRoutes) {
            buyRoute = plan.buyRoute;
            expectedBuyOut = plan.buyExpectedOut;
        } else {
            QuoteResult memory buyQuote = _quoteBestExactInput(routeFi.quoteEngine, buyParams);
            if (!buyQuote.ok || buyQuote.amountOut == 0 || !_isValidTaxRoute(buyQuote.route, buyParams)) {
                revert TaxSimulationResult(0, STAGE_BUY, 0, 0, 0, 0, 0, 0);
            }
            buyRoute = buyQuote.route;
            expectedBuyOut = buyQuote.amountOut;
        }

        (bool buyOk, uint256 amountOut) =
            _simulateBuy(routeFi.swapExecutor, request, buyParams, buyRoute, sampleAmountIn, state);
        if (!buyOk || amountOut == 0) {
            revert TaxSimulationResult(0, STAGE_BUY, expectedBuyOut, 0, 0, 0, 0, 0);
        }

        state.statusBits |= TAX_BUY;
        state.actualBuyOut = amountOut;

        if ((request.flags & TAX_TRANSFER) != 0) {
            _simulateTransfer(request, buyParams.tokenOut, state);
        }

        if ((request.flags & TAX_SELL) != 0) {
            _simulateSell(routeFi, request, buyParams.tokenOut, plan, state);
        }

        revert TaxSimulationResult(
            state.statusBits,
            state.failedStage,
            expectedBuyOut,
            state.actualBuyOut,
            state.expectedSellOut,
            state.actualSellOut,
            state.transferSent,
            state.transferReceived
        );
    }

    function __priceOf(address quoteEngine, PriceRequest calldata request) external returns (int256) {
        if (msg.sender != address(this)) revert OnlySelf();
        return _toLegacyPrice(_priceOfV2(quoteEngine, request));
    }

    function __priceOfV2(
        address quoteEngine,
        PriceRequest calldata request
    ) external returns (PriceResultV2 memory) {
        if (msg.sender != address(this)) revert OnlySelf();
        return _priceOfV2(quoteEngine, request);
    }

    function _priceOfV2(
        address quoteEngine,
        PriceRequest calldata request
    ) private returns (PriceResultV2 memory) {
        if (request.kind == PriceKind.ROUTEFI) {
            return _priceRouteFiV2(quoteEngine, request.token);
        }
        if (request.kind == PriceKind.FOURMEME) {
            return _priceFourMemeV2(quoteEngine, request.token);
        }
        if (request.kind == PriceKind.OPENFOUR) {
            return _priceOpenFourV2(quoteEngine, request.token);
        }
        if (request.kind == PriceKind.FLAP) {
            return _priceFlapV2(quoteEngine, request.token);
        }
        if (request.kind == PriceKind.CHEESE) {
            return _priceCheeseV2(quoteEngine, request.token);
        }
        return _resultV2(
            PriceStatus.INVALID_REQUEST,
            PriceSource.NONE,
            0,
            0,
            0
        );
    }

    function _priceRouteFiV2(
        address quoteEngine,
        address token
    ) private returns (PriceResultV2 memory) {
        uint256 bnbUsdX18 = _readBnbUsdX18();
        if (bnbUsdX18 == 0) {
            return _resultV2(
                PriceStatus.ORACLE_UNAVAILABLE,
                PriceSource.NONE,
                0,
                0,
                0
            );
        }
        if (token == ZERO_ADDRESS || token == WBNB) {
            (
                bool anchorOk,
                uint256 anchorMantissa,
                int32 anchorExponent10
            ) = _scientificFromInteger(bnbUsdX18, -18);
            if (!anchorOk) {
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

        uint256 probeAmountIn = _mulDiv(DEFAULT_PROBE_USD_X18, ONE_X18, bnbUsdX18);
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
            tokenIn: WBNB,
            tokenOut: token,
            amountIn: probeAmountIn,
            amountOut: 0,
            feeMode: FEE_MODE_FROM_INPUT
        });

        QuoteResult memory result = _quoteBestExactInput(quoteEngine, params);
        if (
            !result.ok
                || result.amountIn != probeAmountIn
                || result.amountOut == 0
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
            result.route.legs.length == 0
                || result.route.legs.length > MAX_ROUTE_LEGS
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
            bnbUsdX18,
            result.amountIn,
            result.amountOut,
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
            result.amountIn,
            result.amountOut,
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

        uint256 anchorToTokenX18 = ONE_X18;
        for (uint256 i = 0; i < result.route.legs.length; i += 1) {
            uint256 legOutPerInX18 = _spotOutPerIn(result.route.legs[i]);
            if (legOutPerInX18 == 0) {
                return _resultV2(
                    PriceStatus.OK,
                    PriceSource.QUOTE_ESTIMATE,
                    quotePriceMantissa,
                    quotePriceExponent10,
                    0
                );
            }
            anchorToTokenX18 = _mulDiv(anchorToTokenX18, legOutPerInX18, ONE_X18);
            if (anchorToTokenX18 == 0) {
                return _resultV2(
                    PriceStatus.OK,
                    PriceSource.QUOTE_ESTIMATE,
                    quotePriceMantissa,
                    quotePriceExponent10,
                    0
                );
            }
        }

        (
            bool spotPriceOk,
            uint256 spotPriceMantissa,
            int32 spotPriceExponent10
        ) = _scientificFromMulDiv(
            bnbUsdX18,
            1,
            anchorToTokenX18,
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
            _absDiffBps(anchorToTokenX18, quoteOutPerInX18)
        );
    }

    function _priceFourMemeV2(
        address quoteEngine,
        address token
    ) private returns (PriceResultV2 memory) {
        try IFourMeme(FOURMEME)._tokenInfos(token) returns (
            address,
            address quoteToken,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256 lastPrice,
            uint256,
            uint256,
            uint256
        ) {
            return _quotePriceToUsdV2(quoteEngine, lastPrice, quoteToken);
        } catch {
            return _unavailablePriceV2();
        }
    }

    function _priceOpenFourV2(
        address quoteEngine,
        address token
    ) private returns (PriceResultV2 memory) {
        (bool exists, address quoteToken) = _readOpenFourToken(token);
        if (!exists) return _unavailablePriceV2();

        try IOpenFourHelper(OPENFOUR_HELPER).getCurveLiquiditySnapshot(token) returns (OpenFourSnapshot memory snapshot) {
            if (!snapshot.available || snapshot.lastPrice == 0) {
                return _unavailablePriceV2();
            }
            return _quotePriceToUsdV2(
                quoteEngine,
                snapshot.lastPrice,
                quoteToken
            );
        } catch {
            return _unavailablePriceV2();
        }
    }

    function _priceFlapV2(
        address quoteEngine,
        address token
    ) private returns (PriceResultV2 memory) {
        try IFlap(FLAP).getTokenV7(token) returns (FlapTokenState memory state) {
            return _quotePriceToUsdV2(
                quoteEngine,
                state.price,
                state.quoteTokenAddress
            );
        } catch {
            return _unavailablePriceV2();
        }
    }

    function _priceCheeseV2(
        address quoteEngine,
        address token
    ) private returns (PriceResultV2 memory) {
        (bool poolOk, CheesePoolState memory pool) = _readCheesePool(token);
        if (
            !poolOk
                || pool.state != 0
                || pool.reserveBase == 0
                || pool.reserveQuote == 0
        ) {
            return _unavailablePriceV2();
        }

        (bool tokenDecimalsOk, uint8 tokenDecimals) = _readDecimals(token);
        if (!tokenDecimalsOk) return _unavailablePriceV2();

        uint8 quoteDecimals = 18;
        if (pool.quoteToken != ZERO_ADDRESS && pool.quoteToken != WBNB) {
            (bool quoteDecimalsOk, uint8 value) = _readDecimals(pool.quoteToken);
            if (!quoteDecimalsOk) return _unavailablePriceV2();
            quoteDecimals = value;
        }

        uint256 quotePriceX18 = _amountOutPerInX18(
            pool.reserveBase,
            pool.reserveQuote,
            tokenDecimals,
            quoteDecimals
        );
        return _quotePriceToUsdV2(
            quoteEngine,
            quotePriceX18,
            pool.quoteToken
        );
    }

    function _quotePriceToUsdV2(
        address quoteEngine,
        uint256 quotePriceX18,
        address quoteToken
    )
        private
        returns (PriceResultV2 memory)
    {
        if (quotePriceX18 == 0) return _unavailablePriceV2();

        PriceResultV2 memory quoteUsd;
        if (quoteToken == ZERO_ADDRESS || quoteToken == WBNB) {
            quoteUsd = _priceRouteFiV2(quoteEngine, WBNB);
        } else {
            quoteUsd = _priceRouteFiV2(quoteEngine, quoteToken);
        }
        if (
            quoteUsd.status != PriceStatus.OK
                || quoteUsd.priceUsdMantissa == 0
        ) {
            return _unavailablePriceV2();
        }

        (
            bool priceOk,
            uint256 priceMantissa,
            int32 priceExponent10
        ) = _scientificFromMulDiv(
            quoteUsd.priceUsdMantissa,
            quotePriceX18,
            1,
            quoteUsd.priceUsdExponent10 - 18
        );
        if (!priceOk) return _unavailablePriceV2();
        return _resultV2(
            PriceStatus.OK,
            PriceSource.POOL_SPOT,
            priceMantissa,
            priceExponent10,
            quoteUsd.quoteSpotDeviationBps
        );
    }

    function _quoteBestExactInput(address quoteEngine, QuoteParams memory params)
        private
        returns (QuoteResult memory result)
    {
        // QuoteEngine 报价内部不能处在 STATICCALL 上下文；eth_call 会回滚临时状态，所以这里使用普通 call。
        (bool success, bytes memory data) = quoteEngine.call(
            abi.encodeWithSelector(QUOTE_BEST_EXACT_INPUT_SELECTOR, params, DEFAULT_SLIPPAGE_BPS)
        );
        if (!success || data.length == 0) return result;
        result = abi.decode(data, (QuoteResult));
    }

    function _quoteRouteExactInput(address quoteEngine, QuoteParams memory params, Route memory route)
        private
        returns (QuoteResult memory result)
    {
        (bool success, bytes memory data) = quoteEngine.call(
            abi.encodeWithSelector(QUOTE_ROUTE_EXACT_INPUT_SELECTOR, params, route, DEFAULT_SLIPPAGE_BPS)
        );
        if (!success || data.length == 0) return result;
        result = abi.decode(data, (QuoteResult));
    }

    function _spotOutPerIn(Leg memory leg) private view returns (uint256) {
        if (leg.protocolType == PROTOCOL_V2_LIKE) return _v2SpotOutPerIn(leg);
        if (leg.protocolType == PROTOCOL_V3_LIKE) return _clSpotOutPerIn(leg, leg.pool, leg.tokenIn, leg.tokenOut);
        if (leg.protocolType == PROTOCOL_INFINITY) return _infinitySpotOutPerIn(leg);
        if (leg.protocolType == PROTOCOL_UNISWAP_V4) return _uniV4SpotOutPerIn(leg);
        if (leg.protocolType == PROTOCOL_NATIVE_BRIDGE) return _nativeBridgeSpotOutPerIn(leg);
        return 0;
    }

    function _nativeBridgeSpotOutPerIn(Leg memory leg) private pure returns (uint256) {
        bool wrap = leg.tokenIn == ZERO_ADDRESS && leg.tokenOut == WBNB;
        bool unwrap = leg.tokenIn == WBNB && leg.tokenOut == ZERO_ADDRESS;
        return wrap || unwrap ? ONE_X18 : 0;
    }

    function _v2SpotOutPerIn(Leg memory leg) private view returns (uint256) {
        if (leg.pool == ZERO_ADDRESS) return 0;
        try IV2Pool(leg.pool).token0() returns (address token0) {
            address token1 = IV2Pool(leg.pool).token1();
            (uint112 reserve0, uint112 reserve1,) = IV2Pool(leg.pool).getReserves();
            if (reserve0 == 0 || reserve1 == 0) return 0;
            if (leg.tokenIn == token0 && leg.tokenOut == token1) {
                return _reserveOutPerIn(uint256(reserve0), uint256(reserve1), token0, token1);
            }
            if (leg.tokenIn == token1 && leg.tokenOut == token0) {
                return _reserveOutPerIn(uint256(reserve1), uint256(reserve0), token1, token0);
            }
            return 0;
        } catch {
            return 0;
        }
    }

    function _reserveOutPerIn(uint256 reserveIn, uint256 reserveOut, address tokenIn, address tokenOut) private view returns (uint256) {
        (bool okIn, uint8 decimalsIn) = _readDecimals(tokenIn);
        (bool okOut, uint8 decimalsOut) = _readDecimals(tokenOut);
        if (!okIn || !okOut || reserveIn == 0) return 0;

        // 先把 reserveOut / reserveIn 转成“每 1 个输入 token 的输出 token 数量”，再统一放大到 X18。
        if (decimalsIn >= decimalsOut) {
            uint256 scale = ONE_X18 * _pow10(decimalsIn - decimalsOut);
            return _mulDiv(reserveOut, scale, reserveIn);
        }
        uint256 denominatorScale = _pow10(decimalsOut - decimalsIn);
        return _mulDiv(reserveOut, ONE_X18, reserveIn * denominatorScale);
    }

    function _clSpotOutPerIn(Leg memory leg, address pool, address expectedToken0, address expectedToken1) private view returns (uint256) {
        if (pool == ZERO_ADDRESS) return 0;
        try IV3Pool(pool).token0() returns (address token0) {
            address token1 = IV3Pool(pool).token1();
            if (expectedToken0 != ZERO_ADDRESS && expectedToken1 != ZERO_ADDRESS) {
                if (!_matchesPair(token0, token1, expectedToken0, expectedToken1)) return 0;
            }
            (uint160 sqrtPriceX96,,,,,,) = IV3Pool(pool).slot0();
            uint128 liquidity = IV3Pool(pool).liquidity();
            if (sqrtPriceX96 == 0 || liquidity == 0) return 0;
            return _sqrtPriceOutPerIn(sqrtPriceX96, token0, token1, leg.tokenIn);
        } catch {
            return 0;
        }
    }

    function _infinitySpotOutPerIn(Leg memory leg) private view returns (uint256) {
        try this.__decodeInfinity(leg.adapterData) returns (PancakeInfinityPool memory pool, bool) {
            if (!pool.quoteEnabled || !pool.swapEnabled) return 0;
            (uint160 sqrtPriceX96, uint128 liquidity) = _readV4State(pool.poolManager, pool.poolId);
            if (sqrtPriceX96 == 0 || liquidity == 0) return 0;
            return _sqrtPriceOutPerIn(sqrtPriceX96, pool.currency0, pool.currency1, leg.tokenIn);
        } catch {
            return 0;
        }
    }

    function _uniV4SpotOutPerIn(Leg memory leg) private view returns (uint256) {
        try this.__decodeUniV4(leg.adapterData) returns (UniV4Pool memory pool, bool) {
            if (!pool.quoteEnabled || !pool.swapEnabled) return 0;
            (uint160 sqrtPriceX96, uint128 liquidity) = _readV4State(UNISWAP_V4_STATE_VIEW, pool.poolId);
            if (sqrtPriceX96 == 0 || liquidity == 0) return 0;
            return _sqrtPriceOutPerIn(sqrtPriceX96, pool.currency0, pool.currency1, leg.tokenIn);
        } catch {
            return 0;
        }
    }

    function __decodeInfinity(bytes calldata data) external view returns (PancakeInfinityPool memory pool, bool zeroForOne) {
        if (msg.sender != address(this)) revert OnlySelf();
        return abi.decode(data, (PancakeInfinityPool, bool));
    }

    function __decodeUniV4(bytes calldata data) external view returns (UniV4Pool memory pool, bool zeroForOne) {
        if (msg.sender != address(this)) revert OnlySelf();
        return abi.decode(data, (UniV4Pool, bool));
    }

    function _readV4State(address reader, bytes32 poolId) private view returns (uint160 sqrtPriceX96, uint128 liquidity) {
        (sqrtPriceX96,,,) = IV4StateReader(reader).getSlot0(poolId);
        liquidity = IV4StateReader(reader).getLiquidity(poolId);
    }

    function _sqrtPriceOutPerIn(uint160 sqrtPriceX96, address token0, address token1, address tokenIn) private view returns (uint256) {
        (bool ok0, uint8 decimals0) = _readDecimals(token0);
        (bool ok1, uint8 decimals1) = _readDecimals(token1);
        if (!ok0 || !ok1) return 0;

        uint256 ratioX96 = _mulDiv(uint256(sqrtPriceX96), uint256(sqrtPriceX96), Q96);
        if (ratioX96 == 0) return 0;

        uint256 forwardX18;
        if (decimals0 >= decimals1) {
            uint256 scale = ONE_X18 * _pow10(decimals0 - decimals1);
            forwardX18 = _mulDiv(ratioX96, scale, Q96);
        } else {
            uint256 denominator = Q96 * _pow10(decimals1 - decimals0);
            forwardX18 = _mulDiv(ratioX96, ONE_X18, denominator);
        }
        if (forwardX18 == 0) return 0;

        // tokenIn 是 token0 时取 token1/token0；反向时取倒数，保持所有 leg 都返回 outPerIn X18。
        if (tokenIn == token0) return forwardX18;
        if (tokenIn == token1) return _mulDiv(ONE_X18, ONE_X18, forwardX18);
        return 0;
    }

    function _simulateBuy(
        address swapExecutor,
        TaxSimulationRequest calldata request,
        QuoteParams memory buyParams,
        Route memory buyRoute,
        uint256 sampleAmountIn,
        TaxState memory state
    ) private returns (bool, uint256) {
        uint256 beforeBalance = _balanceOf(buyParams.tokenOut, address(this));
        (bool ok,) = _callSwapExactInputWithRoute(
            swapExecutor,
            buyParams,
            buyRoute,
            request.buyMinOut,
            address(this),
            request.deadline,
            sampleAmountIn
        );
        uint256 afterBalance = _balanceOf(buyParams.tokenOut, address(this));
        if (!ok || afterBalance <= beforeBalance) {
            state.failedStage = STAGE_BUY;
            return (false, 0);
        }
        return (true, afterBalance - beforeBalance);
    }

    function _simulateTransfer(TaxSimulationRequest calldata request, address token, TaxState memory state) private {
        uint256 balance = _balanceOf(token, address(this));
        if (balance == 0) {
            state.failedStage = STAGE_TRANSFER;
            return;
        }
        uint256 transferBps = request.transferBps == 0 ? 1000 : request.transferBps;
        if (transferBps > 10000) transferBps = 10000;
        uint256 transferAmount = _mulDiv(balance, transferBps, 10000);
        if (transferAmount == 0) {
            state.failedStage = STAGE_TRANSFER;
            return;
        }

        address probe = request.transferProbe == ZERO_ADDRESS ? 0x000000000000000000000000000000000000dEaD : request.transferProbe;
        uint256 beforeBalance = _balanceOf(token, probe);
        bool ok = _callOptionalBool(token, abi.encodeWithSelector(TRANSFER_SELECTOR, probe, transferAmount));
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
            if (state.failedStage == STAGE_NONE) state.failedStage = STAGE_SELL;
            return;
        }
        sellParams.amountIn = sellAmount;

        Route memory sellRoute;
        if (plan.providedRoutes) {
            sellRoute = plan.sellRoute;
            QuoteResult memory sellQuote = _quoteRouteExactInput(routeFi.quoteEngine, sellParams, sellRoute);
            if (!sellQuote.ok || sellQuote.amountOut == 0) {
                if (state.failedStage == STAGE_NONE) state.failedStage = STAGE_SELL;
                return;
            }
            state.expectedSellOut = sellQuote.amountOut;
        } else {
            QuoteResult memory sellQuote = _quoteBestExactInput(routeFi.quoteEngine, sellParams);
            if (!sellQuote.ok || sellQuote.amountOut == 0 || !_isValidTaxRoute(sellQuote.route, sellParams)) {
                if (state.failedStage == STAGE_NONE) state.failedStage = STAGE_SELL;
                return;
            }
            sellRoute = sellQuote.route;
            state.expectedSellOut = sellQuote.amountOut;
        }

        if (!_approveToken(sellToken, routeFi.swapExecutor, sellAmount)) {
            if (state.failedStage == STAGE_NONE) state.failedStage = STAGE_SELL;
            return;
        }

        uint256 beforeOut = _balanceOf(sellParams.tokenOut, address(this));
        (bool ok,) = _callSwapExactInputWithRoute(
            routeFi.swapExecutor,
            sellParams,
            sellRoute,
            request.sellMinOut,
            address(this),
            request.deadline,
            0
        );
        uint256 afterOut = _balanceOf(sellParams.tokenOut, address(this));
        if (!ok || afterOut <= beforeOut) {
            if (state.failedStage == STAGE_NONE) state.failedStage = STAGE_SELL;
            return;
        }
        state.actualSellOut = afterOut - beforeOut;
        state.statusBits |= TAX_SELL;
    }

    function _callSwapExactInputWithRoute(
        address swapExecutor,
        QuoteParams memory params,
        Route memory route,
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

    function _validateRouteFiContracts(RouteFiContracts calldata routeFi) private view {
        if (routeFi.quoteEngine == ZERO_ADDRESS || routeFi.quoteEngine.code.length == 0) revert InvalidQuoteEngine();
        if (routeFi.swapExecutor == ZERO_ADDRESS || routeFi.swapExecutor.code.length == 0) revert InvalidSwapExecutor();
    }

    function _isValidTaxRoute(Route memory route, QuoteParams memory params) private pure returns (bool) {
        uint256 legCount = route.legs.length;
        if (legCount == 0 || legCount > MAX_ROUTE_LEGS || route.poolHopCount == 0 || route.routeHash == bytes32(0)) {
            return false;
        }
        if (
            !_matchesTaxRouteToken(route.legs[0].tokenIn, params.tokenIn)
                || !_matchesTaxRouteToken(route.legs[legCount - 1].tokenOut, params.tokenOut)
        ) {
            return false;
        }

        uint256 poolHopCount;
        for (uint256 i = 0; i < legCount; i += 1) {
            poolHopCount += route.legs[i].poolHops;
            if (i + 1 < legCount && route.legs[i].tokenOut != route.legs[i + 1].tokenIn) return false;
        }
        return poolHopCount == route.poolHopCount;
    }

    function _matchesTaxRouteToken(address routeToken, address paramsToken) private pure returns (bool) {
        if (paramsToken == ZERO_ADDRESS) return routeToken == ZERO_ADDRESS || routeToken == WBNB;
        return routeToken == paramsToken;
    }

    function _detectTokenPoolType(address token) private view returns (int256) {
        if (_skipInternalDetection(token)) return POOL_ROUTEFI;

        (bool ownerOk, address ownerAddress) = _readOwner(token);
        if (ownerOk) {
            if (ownerAddress == FOURMEME) return POOL_FOURMEME;
            if (ownerAddress == FLAP) return POOL_FLAP;
        }

        (bool cheeseOk, CheesePoolState memory cheesePool) = _readCheesePool(token);
        if (cheeseOk && cheesePool.state == 0) return POOL_CHEESE;

        if (_isOpenFourToken(token)) return POOL_OPENFOUR;
        return POOL_ROUTEFI;
    }

    function _isOpenFourToken(address token) private view returns (bool) {
        if (!_openFourTokenExists(token)) return false;

        (bool ok, bytes memory data) = token.staticcall(abi.encodeWithSelector(TOKEN_PHASE_SELECTOR));
        if (!ok || data.length < 32) return false;
        uint8 phase = abi.decode(data, (uint8));
        return phase < 3;
    }

    function _skipInternalDetection(address token) private pure returns (bool) {
        if (token == ZERO_ADDRESS || token == WBNB) return true;
        return _isKnownRaisedToken(token);
    }

    function _readOpenFourToken(address token) private view returns (bool exists, address quoteToken) {
        (bool ok, bytes memory data) = OPENFOUR.staticcall(abi.encodeWithSelector(OPENFOUR_TOKENS_SELECTOR, token));
        if (!ok || data.length < 32 * 20) return (false, ZERO_ADDRESS);
        uint256 existsWord;
        // OpenFour tokens(address) 的 quoteAsset / exists 分别是第 10 / 18 个返回字段。
        // 中间两个 string 在静态头部只占 offset slot，不影响字段下标。
        assembly {
            quoteToken := and(mload(add(data, add(32, mul(9, 32)))), 0xffffffffffffffffffffffffffffffffffffffff)
            existsWord := mload(add(data, add(32, mul(17, 32))))
        }
        return (existsWord != 0, quoteToken);
    }

    function _openFourTokenExists(address token) private view returns (bool) {
        (bool exists,) = _readOpenFourToken(token);
        return exists;
    }

    function _isKnownRaisedToken(address token) private pure returns (bool) {
        return token == 0x55d398326f99059fF775485246999027B3197955
            || token == 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82
            || token == 0x9eC02756A559700d8D9e79ECe56809f7bcC5dC27
            || token == 0x0782b6d8c4551B9760e74c0545a9bCD90bdc41E5
            || token == 0xF4C8E32EaDEC4BFe97E0F595AdD0f4450a863a11
            || token == 0xf2c88757f8d03634671208935974B60a2a28Bdb3
            || token == 0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d
            || token == 0x000Ae314E2A2172a039B26378814C252734f556A
            || token == 0xcE24439F2D9C6a2289F741120FE202248B666666
            || token == 0x924fa68a0FC644485b8df8AbfA0A41C2e7744444
            || token == 0x94be0bbA8E1E303fE998c9360B57b826F1A4f828;
    }

    function _readOwner(address token) private view returns (bool, address) {
        (bool ok, bytes memory data) = token.staticcall(abi.encodeWithSelector(OWNER_SELECTOR));
        if (!ok || data.length < 32) return (false, ZERO_ADDRESS);
        return (true, abi.decode(data, (address)));
    }

    function _readCheesePool(address token) private view returns (bool, CheesePoolState memory pool) {
        (bool configuratorOk, bytes memory configuratorData) = token.staticcall(
            abi.encodeWithSelector(CONFIGURATOR_SELECTOR)
        );
        if (!configuratorOk || configuratorData.length != 32) return (false, pool);

        uint256 configuratorWord;
        assembly {
            configuratorWord := mload(add(configuratorData, 32))
        }
        if (
            configuratorWord > type(uint160).max
                || address(uint160(configuratorWord)) != CHEESE_POOL_MANAGER
        ) {
            return (false, pool);
        }

        (bool poolOk, bytes memory data) = CHEESE_POOL_MANAGER.staticcall(
            abi.encodeWithSelector(CHEESE_POOL_BY_TOKEN_SELECTOR, token)
        );
        // 返回值是一个带动态 string 尾部的 17 字段 tuple：首字为 tuple offset，
        // 这里只读取 token、quoteToken、两侧储备和 state，避免引入整段动态 ABI 解码。
        if (!poolOk || data.length < 18 * 32) return (false, pool);

        uint256 tupleOffset;
        uint256 tokenWord;
        uint256 quoteTokenWord;
        uint256 reserveBase;
        uint256 reserveQuote;
        uint256 stateWord;
        assembly {
            tupleOffset := mload(add(data, 32))
        }
        if (tupleOffset != 32 || data.length < tupleOffset + 17 * 32) {
            return (false, pool);
        }
        assembly {
            let tupleStart := add(add(data, 32), tupleOffset)
            tokenWord := mload(add(tupleStart, mul(2, 32)))
            quoteTokenWord := mload(add(tupleStart, mul(3, 32)))
            reserveBase := mload(add(tupleStart, mul(9, 32)))
            reserveQuote := mload(add(tupleStart, mul(10, 32)))
            stateWord := mload(add(tupleStart, mul(11, 32)))
        }
        if (
            tokenWord > type(uint160).max
                || quoteTokenWord > type(uint160).max
                || stateWord > type(uint8).max
        ) {
            return (false, pool);
        }

        pool = CheesePoolState({
            token: address(uint160(tokenWord)),
            quoteToken: address(uint160(quoteTokenWord)),
            reserveBase: reserveBase,
            reserveQuote: reserveQuote,
            state: uint8(stateWord)
        });
        return (pool.token == token, pool);
    }

    function _readDecimals(address token) private view returns (bool, uint8) {
        if (token == ZERO_ADDRESS) return (true, 18);
        try IERC20Metadata(token).decimals() returns (uint8 value) {
            if (value > 36) return (false, 0);
            return (true, value);
        } catch {
            return (false, 0);
        }
    }

    function _readBnbUsdX18() private view returns (uint256) {
        try IAggregatorV3(BNB_USD_ORACLE).latestRoundData() returns (
            uint80 roundId,
            int256 answer,
            uint256,
            uint256 updatedAt,
            uint80 answeredInRound
        ) {
            if (answer <= 0 || updatedAt == 0 || updatedAt > block.timestamp) return 0;
            if (block.timestamp - updatedAt > MAX_ORACLE_STALE_SECONDS) return 0;
            if (answeredInRound < roundId) return 0;
            uint8 decimals = IAggregatorV3(BNB_USD_ORACLE).decimals();
            if (decimals > 36) return 0;
            uint256 unsignedAnswer = uint256(answer);
            if (decimals == 18) return unsignedAnswer;
            if (decimals < 18) return unsignedAnswer * _pow10(18 - decimals);
            return unsignedAnswer / _pow10(decimals - 18);
        } catch {
            return 0;
        }
    }

    function _balanceOf(address token, address account) private view returns (uint256) {
        if (token == ZERO_ADDRESS) return account.balance;
        (bool ok, bytes memory data) = token.staticcall(abi.encodeWithSelector(BALANCE_OF_SELECTOR, account));
        if (!ok || data.length < 32) return 0;
        return abi.decode(data, (uint256));
    }

    function _approveToken(address token, address spender, uint256 amount) private returns (bool) {
        if (_callOptionalBool(token, abi.encodeWithSelector(APPROVE_SELECTOR, spender, amount))) return true;
        if (!_callOptionalBool(token, abi.encodeWithSelector(APPROVE_SELECTOR, spender, 0))) return false;
        return _callOptionalBool(token, abi.encodeWithSelector(APPROVE_SELECTOR, spender, amount));
    }

    function _callOptionalBool(address token, bytes memory callData) private returns (bool) {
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

    function _matchesPair(address token0, address token1, address expectedA, address expectedB) private pure returns (bool) {
        return (token0 == expectedA && token1 == expectedB) || (token0 == expectedB && token1 == expectedA);
    }

    function _scaleDecimals(uint256 value, uint8 fromDecimals, uint8 toDecimals) internal pure returns (uint256) {
        if (fromDecimals == toDecimals) return value;
        if (fromDecimals < toDecimals) return value * _pow10(toDecimals - fromDecimals);
        return value / _pow10(fromDecimals - toDecimals);
    }

    function _amountOutPerInX18(
        uint256 amountIn,
        uint256 amountOut,
        uint8 decimalsIn,
        uint8 decimalsOut
    ) private pure returns (uint256) {
        if (amountIn == 0 || amountOut == 0) return 0;
        if (decimalsIn >= decimalsOut) {
            uint256 scale = ONE_X18 * _pow10(decimalsIn - decimalsOut);
            return _mulDiv(amountOut, scale, amountIn);
        }
        uint256 denominatorScale = _pow10(decimalsOut - decimalsIn);
        if (amountIn > type(uint256).max / denominatorScale) return 0;
        return _mulDiv(
            amountOut,
            ONE_X18,
            amountIn * denominatorScale
        );
    }

    function _unavailablePriceV2() private pure returns (PriceResultV2 memory) {
        return _resultV2(
            PriceStatus.UNAVAILABLE,
            PriceSource.NONE,
            0,
            0,
            0
        );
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

    function _toLegacyPrice(
        PriceResultV2 memory resultV2
    ) private pure returns (int256) {
        if (resultV2.status != PriceStatus.OK) return 0;
        uint256 priceUsdX18 = _scientificToX18(
            resultV2.priceUsdMantissa,
            resultV2.priceUsdExponent10
        );
        if (priceUsdX18 > uint256(type(int256).max)) return 0;
        return int256(priceUsdX18);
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

    function _decimalDigits(uint256 value) private pure returns (uint8 digits) {
        while (value > 0) {
            digits += 1;
            value /= 10;
        }
    }

    function _absDiffBps(uint256 a, uint256 b) internal pure returns (uint256) {
        if (a == 0 && b == 0) return 0;
        uint256 maxValue = a > b ? a : b;
        uint256 diff = a > b ? a - b : b - a;
        return _mulDiv(diff, 10000, maxValue);
    }

    function _pow10(uint8 exponent) private pure returns (uint256 result) {
        result = 1;
        for (uint8 i = 0; i < exponent; i += 1) {
            result *= 10;
        }
    }

    /// @dev 512-bit mulDiv，来源于 Uniswap FullMath 思路；避免价格平方和 decimals 缩放时溢出。
    function _mulDiv(uint256 a, uint256 b, uint256 denominator) internal pure returns (uint256 result) {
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

interface IAggregatorV3 {
    function decimals() external view returns (uint8);

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80);
}

interface IERC20Metadata {
    function decimals() external view returns (uint8);
}

interface IV2Pool {
    function token0() external view returns (address);

    function token1() external view returns (address);

    function getReserves() external view returns (uint112, uint112, uint32);
}

interface IV3Pool {
    function token0() external view returns (address);

    function token1() external view returns (address);

    // BSC RouteFi 常见 Pancake V3 池的 feeProtocol 是 uint32；按 uint8 解码会在高位非零时 revert。
    function slot0() external view returns (uint160, int24, uint16, uint16, uint16, uint32, bool);

    function liquidity() external view returns (uint128);
}

interface IV4StateReader {
    function getSlot0(bytes32 poolId) external view returns (uint160, int24, uint24, uint24);

    function getLiquidity(bytes32 poolId) external view returns (uint128);
}

interface IFourMeme {
    function _tokenInfos(address token)
        external
        view
        returns (
            address,
            address,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256
        );
}

struct OpenFourSnapshot {
    bool available;
    uint256 initialQuoteLiquidity;
    uint256 initialTokenLiquidity;
    uint256 currentQuoteLiquidity;
    uint256 currentTokenLiquidity;
    uint256 remainingForSale;
    uint256 totalRaised;
    uint256 lastPrice;
}

interface IOpenFourHelper {
    function getCurveLiquiditySnapshot(address token) external view returns (OpenFourSnapshot memory);
}

struct FlapTokenState {
    uint8 status;
    uint256 reserve;
    uint256 circulatingSupply;
    uint256 price;
    uint8 tokenVersion;
    uint256 r;
    uint256 h;
    uint256 k;
    uint256 dexSupplyThresh;
    address quoteTokenAddress;
    bool nativeToQuoteSwapEnabled;
    bytes32 extensionID;
    uint256 taxRate;
    address pool;
    uint256 progress;
    uint8 lpFeeProfile;
    uint8 dexId;
}

interface IFlap {
    function getTokenV7(address token) external view returns (FlapTokenState memory);
}
