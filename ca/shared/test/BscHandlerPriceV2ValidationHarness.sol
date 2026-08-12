// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "Handler.sol";

contract MockBscPriceV2ZeroDecimalToken {
    function decimals() external pure returns (uint8) {
        return 0;
    }
}

contract MockBscPriceV2SwapExecutor {
    function ping() external pure returns (bool) {
        return true;
    }
}

contract MockBscPriceV2QuoteEngine {
    address private constant WBNB =
        0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;

    function hashRoute(
        Handler.Route calldata route
    ) external pure returns (bytes32) {
        return keccak256(abi.encode(route));
    }

    function quoteBestExactInput(
        Handler.QuoteParams calldata params,
        uint16
    ) external pure returns (Handler.QuoteResult memory result) {
        Handler.Leg[] memory legs = new Handler.Leg[](1);
        legs[0] = Handler.Leg({
            protocolType: 255,
            venueKey: keccak256("BSC_HANDLER_PRICE_V2_ULTRA_LOW"),
            adapter: address(1),
            tokenIn: WBNB,
            tokenOut: params.tokenOut,
            pool: address(2),
            fee: 0,
            adapterData: bytes(""),
            poolHops: 1
        });
        Handler.Route memory route = Handler.Route({
            legs: legs,
            poolHopCount: 1,
            routeHash: bytes32(0)
        });
        route.routeHash = keccak256(abi.encode(route));

        result.ok = params.tokenIn == WBNB;
        result.route = route;
        result.amountIn = params.amountIn;
        result.amountOut = 1e42;
        result.amountOutMin = 1;
        result.candidateCount = 1;
    }
}

contract BscHandlerPriceV2ValidationHarness {
    function probe()
        external
        returns (uint8 status, uint8 source, uint256 mantissa, int32 exponent10)
    {
        Handler handler = new Handler();
        MockBscPriceV2ZeroDecimalToken token =
            new MockBscPriceV2ZeroDecimalToken();
        MockBscPriceV2QuoteEngine quoteEngine =
            new MockBscPriceV2QuoteEngine();
        MockBscPriceV2SwapExecutor swapExecutor =
            new MockBscPriceV2SwapExecutor();
        Handler.RouteFiContracts memory routeFi = Handler.RouteFiContracts({
            quoteEngine: address(quoteEngine),
            swapExecutor: address(swapExecutor)
        });
        Handler.PriceRequest[] memory requests =
            new Handler.PriceRequest[](1);
        requests[0] = Handler.PriceRequest({
            kind: Handler.PriceKind.ROUTEFI,
            token: address(token)
        });
        Handler.PriceResultV2[] memory prices =
            handler.getTokenPricesV2(routeFi, requests);
        return (
            uint8(prices[0].status),
            uint8(prices[0].source),
            prices[0].priceUsdMantissa,
            prices[0].priceUsdExponent10
        );
    }

    function runAll() external returns (bool) {
        Handler handler = new Handler();
        MockBscPriceV2ZeroDecimalToken token =
            new MockBscPriceV2ZeroDecimalToken();
        MockBscPriceV2QuoteEngine quoteEngine =
            new MockBscPriceV2QuoteEngine();
        MockBscPriceV2SwapExecutor swapExecutor =
            new MockBscPriceV2SwapExecutor();
        Handler.RouteFiContracts memory routeFi = Handler.RouteFiContracts({
            quoteEngine: address(quoteEngine),
            swapExecutor: address(swapExecutor)
        });

        Handler.PriceRequest[] memory requests =
            new Handler.PriceRequest[](2);
        requests[0] = Handler.PriceRequest({
            kind: Handler.PriceKind.ROUTEFI,
            token: address(token)
        });
        requests[1] = Handler.PriceRequest({
            kind: Handler.PriceKind.ROUTEFI,
            token: address(1)
        });
        Handler.PriceResultV2[] memory prices =
            handler.getTokenPricesV2(routeFi, requests);
        require(prices.length == 2, "V2_BATCH_LENGTH");
        require(
            prices[0].status == Handler.PriceStatus.OK,
            "V2_LOW_STATUS"
        );
        require(
            prices[0].source == Handler.PriceSource.QUOTE_ESTIMATE,
            "V2_LOW_SOURCE"
        );
        require(
            prices[0].priceUsdMantissa >= 1e17
                && prices[0].priceUsdMantissa < 1e18,
            "V2_LOW_MANTISSA"
        );
        require(
            prices[0].priceUsdExponent10 < -18,
            "V2_LOW_EXPONENT"
        );
        require(
            prices[1].status == Handler.PriceStatus.INVALID_REQUEST,
            "V2_BATCH_ISOLATION"
        );

        Handler.PriceRequest[] memory legacyRequests =
            new Handler.PriceRequest[](1);
        legacyRequests[0] = requests[0];
        int256[] memory legacyPrices =
            handler.getTokenPrices(routeFi, legacyRequests);
        require(
            legacyPrices[0] == 0,
            "V2_LEGACY_COMPAT"
        );
        return true;
    }
}
