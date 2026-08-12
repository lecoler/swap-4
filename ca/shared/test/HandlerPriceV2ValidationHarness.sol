// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "Handler.sol";

contract MockPriceV2ZeroDecimalToken {
    function decimals() external pure returns (uint8) {
        return 0;
    }
}

contract MockPriceV2QuoteEngine {
    address private immutable anchor;

    constructor(address anchor_) {
        anchor = anchor_;
    }

    function hashRoute(
        RouteFiRoute calldata route
    ) external pure returns (bytes32) {
        return keccak256(abi.encode(route));
    }

    function quoteBestExactInput(
        QuoteParams calldata params,
        uint16
    ) external view returns (QuoteResult memory result) {
        RouteFiLeg[] memory legs = new RouteFiLeg[](1);
        legs[0] = RouteFiLeg({
            protocolType: 255,
            venueKey: keccak256("HANDLER_PRICE_V2_ULTRA_LOW"),
            adapter: address(1),
            tokenIn: anchor,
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

        result.ok = true;
        result.route = route;
        result.amountIn = params.amountIn;
        result.amountOut = 1e42;
        result.amountOutMin = 1;
        result.candidateCount = 1;
    }
}

contract HandlerPriceV2ValidationHarness {
    function probe(address anchor)
        external
        returns (
            uint8 status,
            uint8 source,
            uint256 mantissa,
            int32 exponent10,
            uint8 anchorStatus
        )
    {
        Handler handler = new Handler();
        MockPriceV2ZeroDecimalToken token =
            new MockPriceV2ZeroDecimalToken();
        MockPriceV2QuoteEngine quoteEngine =
            new MockPriceV2QuoteEngine(anchor);
        address[] memory tokens = new address[](2);
        tokens[0] = address(token);
        tokens[1] = address(0);
        Handler.PriceResultV2[] memory prices =
            handler.getTokenPricesV2(address(quoteEngine), tokens);
        return (
            uint8(prices[0].status),
            uint8(prices[0].source),
            prices[0].priceUsdMantissa,
            prices[0].priceUsdExponent10,
            uint8(prices[1].status)
        );
    }

    function runAll(address anchor) external returns (bool) {
        Handler handler = new Handler();
        MockPriceV2ZeroDecimalToken token =
            new MockPriceV2ZeroDecimalToken();
        MockPriceV2QuoteEngine quoteEngine =
            new MockPriceV2QuoteEngine(anchor);

        address[] memory tokens = new address[](2);
        tokens[0] = address(token);
        tokens[1] = address(1);

        Handler.PriceResultV2[] memory prices =
            handler.getTokenPricesV2(address(quoteEngine), tokens);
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

        address[] memory legacyTokens = new address[](1);
        legacyTokens[0] = address(token);
        Handler.PriceResult[] memory legacyPrices =
            handler.getTokenPrices(address(quoteEngine), legacyTokens);
        require(
            legacyPrices[0].status == Handler.PriceStatus.UNAVAILABLE
                && legacyPrices[0].priceUsdX18 == 0,
            "V2_LEGACY_COMPAT"
        );
        return true;
    }
}
