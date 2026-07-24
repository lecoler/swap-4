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

struct RoutedPriceRequest {
    address token;
    QuoteParams params;
    RouteFiRoute route;
    uint256 quotedAmountOut;
}

interface IRouteFiRouteHasher {
    function hashRoute(RouteFiRoute calldata route)
        external
        pure
        returns (bytes32);
}

/// @title RouteAwarePriceHandlerPrototype
/// @notice Base-only、只读测试原型。不会寻找 Route，不用于清算或交易保护。
contract RouteAwarePriceHandlerPrototype {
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

    error TooManyBatchItems();
    error InvalidQuoteEngine();
    error InvalidSwapExecutor();

    address private constant ZERO_ADDRESS = address(0);

    // Base official WETH predeploy:
    // https://docs.base.org/base-chain/network-information/base-contracts
    address private constant WETH =
        0x4200000000000000000000000000000000000006;

    // Chainlink ETH / USD on Base:
    // https://docs.chain.link/data-feeds/price-feeds/addresses?network=base
    address private constant ETH_USD_ORACLE =
        0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70;

    uint8 private constant FEE_MODE_FROM_INPUT = 0;
    uint8 private constant FEE_MODE_FROM_OUTPUT = 1;
    uint8 private constant PROTOCOL_V2_LIKE = 0;
    uint8 private constant PROTOCOL_V3_LIKE = 1;
    uint8 private constant PROTOCOL_NATIVE_BRIDGE = 5;
    uint256 private constant ONE_X18 = 1e18;
    uint256 private constant Q96 = 0x1000000000000000000000000;
    uint256 private constant MAX_ORACLE_STALE_SECONDS = 3600;
    uint256 private constant MAX_BATCH_SIZE = 20;
    uint256 private constant MAX_ROUTE_LEGS = 4;

    // 原型门禁：先拒绝 quote 有效成交比例与池 spot 偏差超过 30% 的路线。
    // 生产阈值必须在更多 Base 深/浅池样本验证后再收敛。
    uint256 private constant MAX_QUOTE_SPOT_DEVIATION_BPS = 3000;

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
    bytes4 private constant LATEST_ROUND_DATA_SELECTOR =
        bytes4(keccak256("latestRoundData()"));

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

        bool anchorToToken =
            request.params.tokenIn == WETH
                && request.params.tokenOut == request.token;
        bool tokenToAnchor =
            request.params.tokenIn == request.token
                && request.params.tokenOut == WETH;
        bool feeModeOk = anchorToToken
            ? request.params.feeMode == FEE_MODE_FROM_INPUT
            : (
                request.params.feeMode == FEE_MODE_FROM_INPUT
                    || request.params.feeMode == FEE_MODE_FROM_OUTPUT
            );
        if (
            (!anchorToToken && !tokenToAnchor)
                || request.params.amountIn == 0
                || request.params.amountOut != 0
                || !feeModeOk
                || request.quotedAmountOut == 0
        ) {
            return _result(PriceStatus.INVALID_REQUEST, 0, 0);
        }

        if (
            !_hasValidStructure(
                request.route,
                anchorToToken ? WETH : request.token,
                anchorToToken ? request.token : WETH
            )
        ) {
            return _result(PriceStatus.INVALID_ROUTE, 0, 0);
        }
        if (!_hasValidRouteHash(quoteEngine, request.route)) {
            return _result(PriceStatus.INVALID_ROUTE, 0, 0);
        }

        uint256 routeOutPerInX18 = ONE_X18;
        for (uint256 i = 0; i < request.route.legs.length; i += 1) {
            (PriceStatus status, uint256 legOutPerInX18) =
                _spotOutPerIn(request.route.legs[i]);
            if (status != PriceStatus.OK) {
                return _result(status, 0, 0);
            }
            routeOutPerInX18 = _mulDiv(
                routeOutPerInX18,
                legOutPerInX18,
                ONE_X18
            );
            if (routeOutPerInX18 == 0) {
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
            anchorToToken ? 18 : tokenDecimals,
            anchorToToken ? tokenDecimals : 18
        );
        if (quoteOutPerInX18 == 0) {
            return _result(PriceStatus.INVALID_REQUEST, 0, 0);
        }

        uint256 deviationBps =
            _absDiffBps(routeOutPerInX18, quoteOutPerInX18);
        if (deviationBps > MAX_QUOTE_SPOT_DEVIATION_BPS) {
            return _result(
                PriceStatus.QUALITY_REJECTED,
                0,
                deviationBps
            );
        }

        uint256 priceUsdX18 = anchorToToken
            ? _mulDiv(ethUsdX18, ONE_X18, routeOutPerInX18)
            : _mulDiv(ethUsdX18, routeOutPerInX18, ONE_X18);
        if (priceUsdX18 == 0 || priceUsdX18 > uint256(type(int256).max)) {
            return _result(
                PriceStatus.POOL_READ_FAILED,
                0,
                deviationBps
            );
        }
        return _result(PriceStatus.OK, priceUsdX18, deviationBps);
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

    function _hasValidStructure(
        RouteFiRoute calldata route,
        address expectedTokenIn,
        address expectedTokenOut
    ) private pure returns (bool) {
        uint256 legCount = route.legs.length;
        if (
            legCount == 0
                || legCount > MAX_ROUTE_LEGS
                || route.poolHopCount == 0
                || route.routeHash == bytes32(0)
                || route.legs[0].tokenIn != expectedTokenIn
                || route.legs[legCount - 1].tokenOut != expectedTokenOut
        ) {
            return false;
        }

        uint256 poolHopCount;
        for (uint256 i = 0; i < legCount; i += 1) {
            RouteFiLeg calldata leg = route.legs[i];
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

    function _hasValidRouteHash(
        address quoteEngine,
        RouteFiRoute calldata route
    ) private pure returns (bool) {
        RouteFiRoute memory routeForHash = route;
        routeForHash.routeHash = bytes32(0);
        try IRouteFiRouteHasher(quoteEngine).hashRoute(routeForHash) returns (
            bytes32 calculatedHash
        ) {
            return calculatedHash == route.routeHash;
        } catch {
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
        (
            bool reservesOk,
            uint256 reserve0,
            uint256 reserve1
        ) = _readReserves(leg.pool);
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
            uint256 scale = ONE_X18 * _pow10(decimals0 - decimals1);
            forwardX18 = _mulDiv(ratioX96, scale, Q96);
        } else {
            uint256 denominator =
                Q96 * _pow10(decimals1 - decimals0);
            forwardX18 = _mulDiv(ratioX96, ONE_X18, denominator);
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
            return (
                true,
                unsignedAnswer * _pow10(18 - decimals)
            );
        }
        return (true, unsignedAnswer / _pow10(decimals - 18));
    }

    function _readDecimals(
        address token
    ) private view returns (bool, uint8) {
        if (token == ZERO_ADDRESS) return (true, 18);
        (bool ok, uint256 value) = _readWord(token, DECIMALS_SELECTOR);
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
            pool.staticcall(abi.encodeWithSelector(GET_RESERVES_SELECTOR));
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
