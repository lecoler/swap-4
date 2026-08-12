// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "../Handler.sol";

contract MockRobinhoodToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function decimals() external pure returns (uint8) {
        return 18;
    }

    function mint(address recipient, uint256 amount) external {
        balanceOf[recipient] += amount;
    }

    function approve(
        address spender,
        uint256 amount
    ) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(
        address recipient,
        uint256 amount
    ) external returns (bool) {
        require(balanceOf[msg.sender] >= amount, "BALANCE");
        balanceOf[msg.sender] -= amount;
        balanceOf[recipient] += amount;
        return true;
    }
}

contract MockZeroDecimalToken {
    function decimals() external pure returns (uint8) {
        return 0;
    }
}

contract MockFalseToken {
    function balanceOf(address) external pure returns (uint256) {
        return 1 ether;
    }

    function transfer(address, uint256) external pure returns (bool) {
        return false;
    }
}

contract MockRobinhoodQuoteEngine {
    address private constant WETH =
        0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;

    function hashRoute(
        RouteFiRoute calldata route
    ) external pure returns (bytes32) {
        return keccak256(abi.encode(route));
    }

    function quoteBestExactInput(
        QuoteParams calldata params,
        uint16
    ) external pure returns (QuoteResult memory) {
        return _quote(params);
    }

    function quoteRouteExactInput(
        QuoteParams calldata params,
        RouteFiRoute calldata route,
        uint16
    ) external pure returns (QuoteResult memory result) {
        RouteFiRoute memory routeForHash = route;
        bytes32 suppliedHash = routeForHash.routeHash;
        routeForHash.routeHash = bytes32(0);
        require(
            keccak256(abi.encode(routeForHash)) == suppliedHash,
            "ROUTE_HASH"
        );
        result = _quote(params);
        result.route = route;
    }

    function _quote(
        QuoteParams calldata params
    ) private pure returns (QuoteResult memory result) {
        address tokenIn = params.tokenIn == address(0)
            ? WETH
            : params.tokenIn;
        address tokenOut = params.tokenOut == address(0)
            ? WETH
            : params.tokenOut;
        address[] memory path = new address[](2);
        path[0] = tokenIn;
        path[1] = tokenOut;
        RouteFiLeg[] memory legs = new RouteFiLeg[](1);
        legs[0] = RouteFiLeg({
            protocolType: 0,
            venueKey: keccak256("ROBINHOOD_HANDLER_TEST"),
            adapter: address(1),
            tokenIn: tokenIn,
            tokenOut: tokenOut,
            pool: address(2),
            fee: 30,
            adapterData: abi.encode(path),
            poolHops: 1
        });
        RouteFiRoute memory route = RouteFiRoute({
            legs: legs,
            poolHopCount: 1,
            routeHash: bytes32(0)
        });
        route.routeHash = keccak256(abi.encode(route));

        result.ok = true;
        result.route = route;
        result.amountIn = params.amountIn;
        result.amountOut = params.tokenIn == address(0)
            ? 1 ether
            : 0.00005 ether;
        result.amountOutMin = 1;
        result.candidateCount = 1;
    }
}

contract MockUltraLowPriceQuoteEngine {
    address private constant WETH =
        0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;

    function hashRoute(
        RouteFiRoute calldata route
    ) external pure returns (bytes32) {
        return keccak256(abi.encode(route));
    }

    function quoteBestExactInput(
        QuoteParams calldata params,
        uint16
    ) external pure returns (QuoteResult memory result) {
        RouteFiLeg[] memory legs = new RouteFiLeg[](1);
        legs[0] = RouteFiLeg({
            protocolType: 255,
            venueKey: keccak256("ULTRA_LOW_PRICE_QUOTE"),
            adapter: address(1),
            tokenIn: WETH,
            tokenOut: params.tokenOut,
            pool: address(2),
            fee: 0,
            adapterData: bytes(""),
            poolHops: 1
        });
        RouteFiRoute memory route = RouteFiRoute({
            legs: legs,
            poolHopCount: 1,
            routeHash: bytes32(0)
        });
        route.routeHash = keccak256(abi.encode(route));

        result.ok = params.tokenIn == WETH;
        result.route = route;
        result.amountIn = params.amountIn;
        result.amountOut = 1e42;
        result.amountOutMin = 1;
        result.candidateCount = 1;
    }
}

contract MockRobinhoodV4QuoteEngine {
    address private constant WETH =
        0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;
    address private constant POOL_MANAGER =
        0x8366a39CC670B4001A1121B8F6A443A643e40951;
    bytes32 private constant POOL_ID =
        0xd33c8fd38b06e989cdbd4dffdefab71c4bdd415b24964c8d69e38ff35b068f92;

    function hashRoute(
        RouteFiRoute calldata route
    ) external pure returns (bytes32) {
        return keccak256(abi.encode(route));
    }

    function quoteBestExactInput(
        QuoteParams calldata params,
        uint16
    ) external pure returns (QuoteResult memory result) {
        address tokenIn = params.tokenIn == address(0)
            ? WETH
            : params.tokenIn;
        address tokenOut = params.tokenOut == address(0)
            ? WETH
            : params.tokenOut;
        address token = tokenIn == WETH ? tokenOut : tokenIn;
        Handler.UniV4Pool memory pool = Handler.UniV4Pool({
            poolId: POOL_ID,
            venueKey: keccak256("ROBINHOOD_V4"),
            poolManager: POOL_MANAGER,
            currency0: address(0),
            currency1: token,
            fee: 10000,
            tickSpacing: 200,
            hooks: address(0),
            hookData: bytes(""),
            hookDataHash: keccak256(bytes("")),
            quoteEnabled: true,
            swapEnabled: true,
            hookStatus: 0,
            extraData: bytes("")
        });
        RouteFiLeg[] memory legs = new RouteFiLeg[](1);
        legs[0] = RouteFiLeg({
            protocolType: 4,
            venueKey: pool.venueKey,
            adapter: address(4),
            tokenIn: tokenIn,
            tokenOut: tokenOut,
            pool: POOL_MANAGER,
            fee: pool.fee,
            adapterData: abi.encode(pool, tokenIn == WETH),
            poolHops: 1
        });
        RouteFiRoute memory route = RouteFiRoute({
            legs: legs,
            poolHopCount: 1,
            routeHash: bytes32(0)
        });
        route.routeHash = keccak256(abi.encode(route));

        result.ok = true;
        result.route = route;
        result.amountIn = params.amountIn;
        result.amountOut = params.tokenIn == address(0)
            ? 1 ether
            : (params.tokenIn == WETH ? params.amountIn : 0.00005 ether);
        result.amountOutMin = 1;
        result.candidateCount = 1;
    }
}

contract MockRobinhoodSwapExecutor {
    MockRobinhoodToken private immutable token;

    constructor(MockRobinhoodToken token_) {
        token = token_;
    }

    receive() external payable {}

    function swapExactInputWithRoute(
        QuoteParams calldata,
        RouteFiRoute calldata,
        uint256,
        address recipient,
        uint256
    ) external payable returns (uint256 amountOut) {
        if (msg.value > 0) {
            amountOut = 1 ether;
            token.mint(recipient, amountOut);
        } else {
            amountOut = 0.00005 ether;
            (bool ok,) =
                payable(recipient).call{ value: amountOut }("");
            require(ok, "ETH_SEND");
        }
    }
}

contract MockPhantomSellExecutor {
    MockRobinhoodToken private immutable token;

    constructor(MockRobinhoodToken token_) {
        token = token_;
    }

    function swapExactInputWithRoute(
        QuoteParams calldata,
        RouteFiRoute calldata,
        uint256,
        address recipient,
        uint256
    ) external payable returns (uint256 amountOut) {
        if (msg.value > 0) {
            amountOut = 1 ether;
            token.mint(recipient, amountOut);
        } else {
            // Malicious/misbehaving executor claims an output without
            // transferring native currency to the requested recipient.
            amountOut = 1 ether;
        }
    }
}

contract HandlerUnauthorizedCaller {
    function withdrawNative(Handler handler) external returns (bool) {
        (bool ok,) =
            address(handler).call(
                abi.encodeCall(handler.withdrawAllNative, ())
            );
        return ok;
    }

    function withdrawToken(
        Handler handler,
        address token
    ) external returns (bool) {
        (bool ok,) =
            address(handler).call(
                abi.encodeCall(handler.withdrawAllToken, (token))
            );
        return ok;
    }
}

contract HandlerValidationHarness {
    address private constant V4_PRICE_TOKEN =
        0xe934e36A439C94017B64a3FecE66AF12099aBF50;
    bytes4 private constant TAX_RESULT_SELECTOR =
        bytes4(
            keccak256(
                "TaxSimulationResult(uint8,uint8,uint256,uint256,uint256,uint256,uint256,uint256)"
            )
        );
    bytes4 private constant INVALID_TAX_ROUTE_SELECTOR =
        bytes4(keccak256("InvalidTaxRoute(uint8)"));
    bytes4 private constant TOKEN_TRANSFER_FAILED_SELECTOR =
        bytes4(keccak256("TokenTransferFailed()"));

    receive() external payable {}

    function runAll() external payable returns (bool) {
        require(msg.value >= 0.002 ether, "TEST_VALUE");

        Handler handler = new Handler();
        HandlerUnauthorizedCaller attacker =
            new HandlerUnauthorizedCaller();
        MockRobinhoodToken token = new MockRobinhoodToken();
        MockFalseToken falseToken = new MockFalseToken();
        MockRobinhoodQuoteEngine quoteEngine = new MockRobinhoodQuoteEngine();
        MockUltraLowPriceQuoteEngine ultraLowPriceQuoteEngine =
            new MockUltraLowPriceQuoteEngine();
        MockZeroDecimalToken zeroDecimalToken =
            new MockZeroDecimalToken();
        MockRobinhoodV4QuoteEngine v4QuoteEngine =
            new MockRobinhoodV4QuoteEngine();
        MockRobinhoodSwapExecutor swapExecutor =
            new MockRobinhoodSwapExecutor(token);
        MockPhantomSellExecutor phantomSellExecutor =
            new MockPhantomSellExecutor(token);

        require(handler.owner() == address(this), "OWNER");
        _validateWithdrawals(
            handler,
            attacker,
            token,
            falseToken
        );

        (bool handlerFunded,) =
            payable(address(handler)).call{ value: 0.0001 ether }("");
        (bool executorFunded,) =
            payable(address(swapExecutor)).call{ value: 0.001 ether }("");
        require(handlerFunded && executorFunded, "FUND");

        RouteFiContracts memory routeFi = RouteFiContracts({
            quoteEngine: address(quoteEngine),
            swapExecutor: address(swapExecutor)
        });
        TaxSimulationRequest memory request =
            _taxRequest(address(token));
        // A direct token donation must not be included in this simulation's
        // transfer or sell sample.
        token.mint(address(handler), 5 ether);
        _validateRoutedTax(
            handler,
            quoteEngine,
            routeFi,
            request
        );
        _validateIndependentV4Tax(
            handler,
            v4QuoteEngine,
            address(swapExecutor),
            request
        );
        _validateV4Price(handler, v4QuoteEngine, V4_PRICE_TOKEN);
        _validateUltraLowPrice(
            handler,
            ultraLowPriceQuoteEngine,
            address(zeroDecimalToken)
        );
        _validatePhantomSell(
            handler,
            quoteEngine,
            address(phantomSellExecutor),
            request
        );
        _validateTransferProbeGuard(
            handler,
            quoteEngine,
            routeFi,
            request
        );
        _validateRouteGuards(
            handler,
            quoteEngine,
            routeFi,
            request
        );
        return true;
    }

    function _validateIndependentV4Tax(
        Handler handler,
        MockRobinhoodV4QuoteEngine quoteEngine,
        address swapExecutor,
        TaxSimulationRequest memory request
    ) private {
        RouteFiContracts memory routeFi = RouteFiContracts({
            quoteEngine: address(quoteEngine),
            swapExecutor: swapExecutor
        });
        (bool ok, bytes memory data) = address(handler).call(
            abi.encodeCall(handler.simulateTokenTaxes, (routeFi, request))
        );
        require(
            !ok && _selector(data) == TAX_RESULT_SELECTOR,
            "INDEPENDENT_V4_TAX"
        );
        _assertTaxResult(data);
    }

    function _validateV4Price(
        Handler handler,
        MockRobinhoodV4QuoteEngine quoteEngine,
        address token
    ) private {
        address[] memory tokens = new address[](1);
        tokens[0] = token;
        Handler.PriceResult[] memory prices = handler.getTokenPrices(
            address(quoteEngine),
            tokens
        );
        require(prices.length == 1, "V4_PRICE_LENGTH");
        require(
            prices[0].status == Handler.PriceStatus.OK,
            "V4_PRICE_STATUS"
        );
        require(
            prices[0].source == Handler.PriceSource.POOL_SPOT,
            "V4_PRICE_SOURCE"
        );
        require(prices[0].priceUsdX18 > 0, "V4_PRICE_VALUE");

        Handler.PriceResultV2[] memory pricesV2 =
            handler.getTokenPricesV2(address(quoteEngine), tokens);
        require(pricesV2.length == 1, "V4_PRICE_V2_LENGTH");
        require(
            pricesV2[0].status == Handler.PriceStatus.OK,
            "V4_PRICE_V2_STATUS"
        );
        require(
            pricesV2[0].priceUsdMantissa >= 1e17
                && pricesV2[0].priceUsdMantissa < 1e18,
            "V4_PRICE_V2_MANTISSA"
        );
    }

    function _validateUltraLowPrice(
        Handler handler,
        MockUltraLowPriceQuoteEngine quoteEngine,
        address token
    ) private {
        address[] memory tokens = new address[](1);
        tokens[0] = token;
        Handler.PriceResultV2[] memory prices =
            handler.getTokenPricesV2(address(quoteEngine), tokens);
        require(prices.length == 1, "LOW_PRICE_LENGTH");
        require(
            prices[0].status == Handler.PriceStatus.OK,
            "LOW_PRICE_STATUS"
        );
        require(
            prices[0].source == Handler.PriceSource.QUOTE_ESTIMATE,
            "LOW_PRICE_SOURCE"
        );
        require(
            prices[0].priceUsdMantissa >= 1e17
                && prices[0].priceUsdMantissa < 1e18,
            "LOW_PRICE_MANTISSA"
        );
        require(
            prices[0].priceUsdExponent10 < -18,
            "LOW_PRICE_EXPONENT"
        );

        Handler.PriceResult[] memory legacyPrices =
            handler.getTokenPrices(address(quoteEngine), tokens);
        require(
            legacyPrices[0].status == Handler.PriceStatus.UNAVAILABLE
                && legacyPrices[0].priceUsdX18 == 0,
            "LOW_PRICE_LEGACY_COMPAT"
        );
    }

    function decodeTaxResult(
        bytes calldata data
    )
        external
        pure
        returns (
            uint8,
            uint8,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256,
            uint256
        )
    {
        return abi.decode(
            data[4:],
            (
                uint8,
                uint8,
                uint256,
                uint256,
                uint256,
                uint256,
                uint256,
                uint256
            )
        );
    }

    function _validateWithdrawals(
        Handler handler,
        HandlerUnauthorizedCaller attacker,
        MockRobinhoodToken token,
        MockFalseToken falseToken
    ) private {
        require(
            !attacker.withdrawNative(handler),
            "UNAUTHORIZED_NATIVE"
        );
        (bool funded,) =
            payable(address(handler)).call{ value: 0.0002 ether }("");
        require(funded, "NATIVE_FUND");
        handler.withdrawAllNative();
        require(address(handler).balance == 0, "NATIVE_REMAINS");

        token.mint(address(handler), 2 ether);
        require(
            !attacker.withdrawToken(handler, address(token)),
            "UNAUTHORIZED_TOKEN"
        );
        handler.withdrawAllToken(address(token));
        require(
            token.balanceOf(address(this)) == 2 ether,
            "TOKEN_RECIPIENT"
        );
        require(
            token.balanceOf(address(handler)) == 0,
            "TOKEN_REMAINS"
        );

        (bool falseOk, bytes memory falseData) =
            address(handler).call(
                abi.encodeCall(
                    handler.withdrawAllToken,
                    (address(falseToken))
                )
            );
        require(
            !falseOk
                && _selector(falseData)
                    == TOKEN_TRANSFER_FAILED_SELECTOR,
            "FALSE_TOKEN"
        );
    }

    function _validateRoutedTax(
        Handler handler,
        MockRobinhoodQuoteEngine quoteEngine,
        RouteFiContracts memory routeFi,
        TaxSimulationRequest memory request
    ) private {
        QuoteResult memory buyQuote =
            quoteEngine.quoteBestExactInput(request.buyParams, 100);
        QuoteParams memory sellParams = request.sellParams;
        sellParams.amountIn = 0.9 ether;
        QuoteResult memory sellQuote =
            quoteEngine.quoteBestExactInput(sellParams, 100);
        RoutedTaxSimulationRequest memory routed =
            RoutedTaxSimulationRequest({
                base: request,
                buyRoute: buyQuote.route,
                sellRoute: sellQuote.route,
                buyExpectedOut: buyQuote.amountOut
            });

        (bool ok, bytes memory data) =
            address(handler).call(
                abi.encodeCall(
                    handler.simulateTokenTaxesWithRoutes,
                    (routeFi, routed)
                )
            );
        require(
            !ok && _selector(data) == TAX_RESULT_SELECTOR,
            "ROUTED_TAX"
        );
        _assertTaxResult(data);
        require(
            MockRobinhoodToken(request.buyParams.tokenOut).balanceOf(
                address(handler)
            ) == 5 ether,
            "DONATION_CHANGED"
        );
    }

    function _validatePhantomSell(
        Handler handler,
        MockRobinhoodQuoteEngine quoteEngine,
        address phantomSellExecutor,
        TaxSimulationRequest memory request
    ) private {
        QuoteResult memory buyQuote =
            quoteEngine.quoteBestExactInput(request.buyParams, 100);
        QuoteResult memory sellQuote =
            quoteEngine.quoteBestExactInput(request.sellParams, 100);
        RoutedTaxSimulationRequest memory routed =
            RoutedTaxSimulationRequest({
                base: request,
                buyRoute: buyQuote.route,
                sellRoute: sellQuote.route,
                buyExpectedOut: buyQuote.amountOut
            });
        RouteFiContracts memory routeFi = RouteFiContracts({
            quoteEngine: address(quoteEngine),
            swapExecutor: phantomSellExecutor
        });

        (bool ok, bytes memory data) =
            address(handler).call(
                abi.encodeCall(
                    handler.simulateTokenTaxesWithRoutes,
                    (routeFi, routed)
                )
            );
        require(
            !ok && _selector(data) == TAX_RESULT_SELECTOR,
            "PHANTOM_SELL_RESULT"
        );
        (
            uint8 statusBits,
            uint8 failedStage,
            ,
            ,
            uint256 expectedSellOut,
            uint256 actualSellOut,
            ,

        ) = this.decodeTaxResult(data);
        require((statusBits & 1) != 0, "PHANTOM_BUY");
        require((statusBits & 2) == 0, "PHANTOM_SELL_ACCEPTED");
        require(failedStage == 2, "PHANTOM_SELL_STAGE");
        require(
            expectedSellOut != 0 && actualSellOut == 0,
            "PHANTOM_SELL_AMOUNT"
        );
    }

    function _validateTransferProbeGuard(
        Handler handler,
        MockRobinhoodQuoteEngine quoteEngine,
        RouteFiContracts memory routeFi,
        TaxSimulationRequest memory request
    ) private {
        request.transferProbe = address(handler);
        QuoteResult memory buyQuote =
            quoteEngine.quoteBestExactInput(request.buyParams, 100);
        QuoteResult memory sellQuote =
            quoteEngine.quoteBestExactInput(request.sellParams, 100);
        RoutedTaxSimulationRequest memory routed =
            RoutedTaxSimulationRequest({
                base: request,
                buyRoute: buyQuote.route,
                sellRoute: sellQuote.route,
                buyExpectedOut: buyQuote.amountOut
            });

        (bool ok, bytes memory data) =
            address(handler).call(
                abi.encodeCall(
                    handler.simulateTokenTaxesWithRoutes,
                    (routeFi, routed)
                )
            );
        require(
            !ok && _selector(data) == TAX_RESULT_SELECTOR,
            "TRANSFER_PROBE_RESULT"
        );
        (
            uint8 statusBits,
            uint8 failedStage,
            ,
            ,
            ,
            ,
            ,

        ) = this.decodeTaxResult(data);
        require(
            (statusBits & 4) == 0 && failedStage == 3,
            "TRANSFER_PROBE_ACCEPTED"
        );
    }

    function _validateRouteGuards(
        Handler handler,
        MockRobinhoodQuoteEngine quoteEngine,
        RouteFiContracts memory routeFi,
        TaxSimulationRequest memory request
    ) private {
        QuoteResult memory buyQuote =
            quoteEngine.quoteBestExactInput(request.buyParams, 100);
        QuoteResult memory sellQuote =
            quoteEngine.quoteBestExactInput(request.sellParams, 100);
        buyQuote.route.routeHash =
            bytes32(uint256(buyQuote.route.routeHash) ^ 1);
        RoutedTaxSimulationRequest memory routed =
            RoutedTaxSimulationRequest({
                base: request,
                buyRoute: buyQuote.route,
                sellRoute: sellQuote.route,
                buyExpectedOut: buyQuote.amountOut
            });

        (bool ok, bytes memory data) =
            address(handler).call(
                abi.encodeCall(
                    handler.simulateTokenTaxesWithRoutes,
                    (routeFi, routed)
                )
            );
        require(
            !ok
                && _selector(data)
                    == INVALID_TAX_ROUTE_SELECTOR,
            "ROUTE_GUARD"
        );

        buyQuote =
            quoteEngine.quoteBestExactInput(request.buyParams, 100);
        sellQuote =
            quoteEngine.quoteBestExactInput(request.sellParams, 100);
        buyQuote.route.legs[0].protocolType = 4;
        buyQuote.route.routeHash = bytes32(0);
        buyQuote.route.routeHash =
            quoteEngine.hashRoute(buyQuote.route);
        routed = RoutedTaxSimulationRequest({
            base: request,
            buyRoute: buyQuote.route,
            sellRoute: sellQuote.route,
            buyExpectedOut: buyQuote.amountOut
        });
        (ok, data) =
            address(handler).call(
                abi.encodeCall(
                    handler.simulateTokenTaxesWithRoutes,
                    (routeFi, routed)
                )
            );
        require(
            !ok
                && _selector(data)
                    == INVALID_TAX_ROUTE_SELECTOR,
            "UNSUPPORTED_PROTOCOL"
        );

        buyQuote =
            quoteEngine.quoteBestExactInput(request.buyParams, 100);
        sellQuote =
            quoteEngine.quoteBestExactInput(request.sellParams, 100);
        sellQuote.route.legs[0].pool = address(3);
        sellQuote.route.routeHash = bytes32(0);
        sellQuote.route.routeHash =
            quoteEngine.hashRoute(sellQuote.route);
        routed = RoutedTaxSimulationRequest({
            base: request,
            buyRoute: buyQuote.route,
            sellRoute: sellQuote.route,
            buyExpectedOut: buyQuote.amountOut
        });
        (ok, data) =
            address(handler).call(
                abi.encodeCall(
                    handler.simulateTokenTaxesWithRoutes,
                    (routeFi, routed)
                )
            );
        require(
            !ok
                && _selector(data)
                    == INVALID_TAX_ROUTE_SELECTOR,
            "NOT_DIRECT_REVERSE"
        );

        RouteFiContracts memory invalidRouteFi =
            RouteFiContracts({
                quoteEngine: address(0),
                swapExecutor: routeFi.swapExecutor
            });
        (ok,) =
            address(handler).call(
                abi.encodeCall(
                    handler.simulateTokenTaxesWithRoutes,
                    (invalidRouteFi, routed)
                )
            );
        require(!ok, "CONTRACT_GUARD");

        TaxSimulationRequest memory invalidSample = request;
        invalidSample.buyParams.amountIn = 0.001 ether;
        routed.base = invalidSample;
        (ok,) =
            address(handler).call(
                abi.encodeCall(
                    handler.simulateTokenTaxesWithRoutes,
                    (routeFi, routed)
                )
            );
        require(!ok, "SAMPLE_GUARD");
    }

    function _assertTaxResult(bytes memory data) private view {
        (
            uint8 statusBits,
            uint8 failedStage,
            uint256 expectedBuyOut,
            uint256 actualBuyOut,
            uint256 expectedSellOut,
            uint256 actualSellOut,
            uint256 transferSent,
            uint256 transferReceived
        ) = this.decodeTaxResult(data);
        require(expectedBuyOut != 0, "NO_QUOTE");
        require((statusBits & 1) != 0, "NO_BUY");
        require(expectedSellOut != 0, "NO_SELL_QUOTE");
        require(actualSellOut != 0, "NO_SELL_EXEC");
        require((statusBits & 2) != 0, "NO_SELL");
        require((statusBits & 4) != 0, "NO_TRANSFER");
        require(failedStage == 0, "TAX_STAGE");
        require(
            expectedBuyOut == 1 ether
                && actualBuyOut == 1 ether,
            "BUY_RESULT"
        );
        require(
            expectedSellOut == 0.00005 ether
                && actualSellOut == 0.00005 ether,
            "SELL_RESULT"
        );
        require(
            transferSent == 0.1 ether
                && transferReceived == 0.1 ether,
            "TRANSFER_RESULT"
        );
    }

    function _taxRequest(
        address token
    ) private view returns (TaxSimulationRequest memory) {
        return TaxSimulationRequest({
            buyParams: QuoteParams({
                tokenIn: address(0),
                tokenOut: token,
                amountIn: 0.0001 ether,
                amountOut: 0,
                feeMode: 0
            }),
            sellParams: QuoteParams({
                tokenIn: token,
                tokenOut: address(0),
                amountIn: 0,
                amountOut: 0,
                feeMode: 1
            }),
            buyMinOut: 1,
            sellMinOut: 1,
            transferBps: 1000,
            transferProbe:
                0x7a6f5c1000000000000000000000000000000000,
            flags: 7,
            deadline: block.timestamp + 300
        });
    }

    function _selector(
        bytes memory data
    ) private pure returns (bytes4 selector) {
        if (data.length < 4) return bytes4(0);
        assembly {
            selector := mload(add(data, 32))
        }
    }
}
