// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "../Handler.sol";

contract MockXLayerToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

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

contract MockFalseToken {
    function balanceOf(address) external pure returns (uint256) {
        return 1 ether;
    }

    function transfer(address, uint256) external pure returns (bool) {
        return false;
    }
}

contract MockXLayerQuoteEngine {
    address private constant WOKB =
        0xe538905cf8410324e03A5A23C1c177a474D59b2b;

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
            ? WOKB
            : params.tokenIn;
        address tokenOut = params.tokenOut == address(0)
            ? WOKB
            : params.tokenOut;
        address[] memory path = new address[](2);
        path[0] = tokenIn;
        path[1] = tokenOut;
        RouteFiLeg[] memory legs = new RouteFiLeg[](1);
        legs[0] = RouteFiLeg({
            protocolType: 0,
            venueKey: keccak256("XLAYER_HANDLER_TEST"),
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

contract MockXLayerSwapExecutor {
    MockXLayerToken private immutable token;

    constructor(MockXLayerToken token_) {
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
            require(ok, "NATIVE_SEND");
        }
    }
}

contract MockPhantomSellExecutor {
    MockXLayerToken private immutable token;

    constructor(MockXLayerToken token_) {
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
        MockXLayerToken token = new MockXLayerToken();
        MockFalseToken falseToken = new MockFalseToken();
        MockXLayerQuoteEngine quoteEngine =
            new MockXLayerQuoteEngine();
        MockXLayerSwapExecutor swapExecutor =
            new MockXLayerSwapExecutor(token);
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
            payable(address(handler)).call{ value: 0.001 ether }("");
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
        MockXLayerToken token,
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
        MockXLayerQuoteEngine quoteEngine,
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
            MockXLayerToken(request.buyParams.tokenOut).balanceOf(
                address(handler)
            ) == 5 ether,
            "DONATION_CHANGED"
        );
    }

    function _validatePhantomSell(
        Handler handler,
        MockXLayerQuoteEngine quoteEngine,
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
        MockXLayerQuoteEngine quoteEngine,
        RouteFiContracts memory routeFi,
        TaxSimulationRequest memory request
    ) private {
        TaxSimulationRequest memory guardedRequest = request;
        guardedRequest.transferProbe = address(handler);
        QuoteResult memory buyQuote =
            quoteEngine.quoteBestExactInput(
                guardedRequest.buyParams,
                100
            );
        QuoteResult memory sellQuote =
            quoteEngine.quoteBestExactInput(
                guardedRequest.sellParams,
                100
            );
        RoutedTaxSimulationRequest memory routed =
            RoutedTaxSimulationRequest({
                base: guardedRequest,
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
        request.transferProbe =
            0x000000000000000000000000000000000000dEaD;
    }

    function _validateRouteGuards(
        Handler handler,
        MockXLayerQuoteEngine quoteEngine,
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
        buyQuote.route.legs[0].protocolType = 6;
        buyQuote.route.legs[0].adapterData = abi.encode(
            abi.encodePacked(
                buyQuote.route.legs[0].tokenIn,
                buyQuote.route.legs[0].tokenOut
            )
        );
        buyQuote.route.routeHash = bytes32(0);
        buyQuote.route.routeHash =
            quoteEngine.hashRoute(buyQuote.route);
        sellQuote.route.legs[0].protocolType = 6;
        sellQuote.route.legs[0].adapterData = abi.encode(
            abi.encodePacked(
                sellQuote.route.legs[0].tokenIn,
                sellQuote.route.legs[0].tokenOut
            )
        );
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
            !ok && _selector(data) == TAX_RESULT_SELECTOR,
            "ALGEBRA_ROUTE_REJECTED"
        );
        _assertTaxResult(data);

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
                amountIn: 0.001 ether,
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
                0x000000000000000000000000000000000000dEaD,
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
