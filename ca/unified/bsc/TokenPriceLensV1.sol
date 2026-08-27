// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {FullMathV1, IERC20Minimal, IUnifiedV7QuoteFacade, UnifiedV7Types} from "./UnifiedV7Types.sol";

interface IAggregatorV3Lens {
    function decimals() external view returns (uint8);
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80);
}

interface IV2PoolLens {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function getReserves() external view returns (uint112, uint112, uint32);
}

interface IV3PoolLens {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function slot0() external view returns (uint160, int24, uint16, uint16, uint16, uint32, bool);
    function liquidity() external view returns (uint128);
}

interface IV4StateLens {
    function getSlot0(bytes32 poolId) external view returns (uint160, int24, uint24, uint24);
    function getLiquidity(bytes32 poolId) external view returns (uint128);
}

interface IFourMemeLens {
    function _tokenInfos(address token) external view returns (
        address, address, uint256, uint256, uint256, uint256, uint256,
        uint256, uint256, uint256, uint256, uint256, uint256
    );
}

interface IOpenFourHelperLens {
    struct Snapshot {
        bool available;
        uint256 initialQuoteLiquidity;
        uint256 initialTokenLiquidity;
        uint256 currentQuoteLiquidity;
        uint256 currentTokenLiquidity;
        uint256 remainingForSale;
        uint256 totalRaised;
        uint256 lastPrice;
    }
    function getCurveLiquiditySnapshot(address token) external view returns (Snapshot memory);
}

/// @notice BSC UI-only token price lens. It never holds funds or grants allowances.
contract TokenPriceLensV1 {
    using FullMathV1 for uint256;

    enum PriceKind { STANDARD, FOURMEME, OPENFOUR, FLAP, CHEESE }
    enum PriceStatus { UNAVAILABLE, OK, INVALID_REQUEST, INVALID_ROUTE, UNSUPPORTED_ROUTE, ORACLE_UNAVAILABLE, POOL_READ_FAILED }
    enum PriceSource { NONE, ORACLE, POOL_SPOT, QUOTE_ESTIMATE }
    enum RouteOrigin { NONE, PROVIDED_CACHE, INTERNAL_V7 }

    struct PriceRequest {
        PriceKind kind;
        address token;
        UnifiedV7Types.Route cachedRoute;
    }

    struct PriceResult {
        PriceStatus status;
        PriceSource source;
        uint256 priceUsdMantissa;
        int32 priceUsdExponent10;
        bool hasQuoteComparison;
        uint256 quoteSpotDeviationBps;
        RouteOrigin routeOrigin;
        bool hasDiscoveredPlan;
        bool priceRouteReusable;
        UnifiedV7Types.ExecutionPlan discoveredPlan;
    }

    struct PairReconciliation {
        bool applied;
        uint8 anchorIndex;
        uint256 pairRateX18;
    }

    struct InfinityPool {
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

    struct CheesePool {
        address token;
        address quoteToken;
        uint256 reserveBase;
        uint256 reserveQuote;
        uint8 state;
    }

    address private constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;
    address private constant BNB_USD_ORACLE = 0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE;
    address private constant UNISWAP_V4_STATE_VIEW = 0xd13Dd3D6E93f276FAfc9Db9E6BB47C1180aeE0c4;
    address private constant FOURMEME = 0x5c952063c7fc8610FFDB798152D69F0B9550762b;
    address private constant OPENFOUR = 0xebe7b6C1089D9F72aD07f34E36d898e44E5e27f3;
    address private constant OPENFOUR_HELPER = 0x97DA82f56FEF1A0B974587a48135fa9dA2A4E905;
    address private constant FLAP = 0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0;
    address private constant CHEESE = 0xD9CcE715619fA9082d21375B6B37A3a0d99138F4;

    uint256 private constant ONE_X18 = 1e18;
    uint256 private constant Q96 = 2 ** 96;
    uint256 private constant DISCOVERY_PROBE_USD_X18 = 10e18;
    uint256 private constant PRICE_PROBE_USD_X18 = 1e16;
    uint16 private constant QUOTE_SLIPPAGE_BPS = 100;
    uint256 private constant MAX_ORACLE_STALE = 3600;
    uint256 private constant MAX_RETURN_BYTES = 131_072;
    uint256 private constant MAX_ADAPTER_DATA_BYTES = 4096;
    uint8 private constant MAX_ROUTE_HOPS = 4;
    uint8 private constant PRICE_MANTISSA_DIGITS = 18;
    uint256 private constant PRICE_MANTISSA_MIN = 1e17;
    uint256 private constant PRICE_MANTISSA_BASE = 1e18;

    error OnlySelf();
    error InvalidBatchSize();

    function getTokenPrices(address quoteFacade, PriceRequest[] calldata requests)
        external
        returns (PriceResult[] memory results)
    {
        return _getTokenPrices(quoteFacade, requests);
    }

    /// @notice Prices a standard A/B pair from one independently anchored USD price and the
    /// current trade route spot rate. The independent WBNB routes remain available for caching.
    function getPairTokenPrices(
        address quoteFacade,
        PriceRequest[] calldata requests,
        UnifiedV7Types.Route calldata pairRoute
    ) external returns (PriceResult[] memory results, PairReconciliation memory reconciliation) {
        if (requests.length != 2) revert InvalidBatchSize();
        results = _getTokenPrices(quoteFacade, requests);
        if (
            requests[0].kind != PriceKind.STANDARD || requests[1].kind != PriceKind.STANDARD
                || !_validPairRoute(pairRoute, requests[0].token, requests[1].token)
        ) return (results, reconciliation);

        uint256 pairRateX18 = _safeRouteOutPerIn(pairRoute);
        if (pairRateX18 == 0) return (results, reconciliation);
        reconciliation.pairRateX18 = pairRateX18;

        bool firstAvailable = results[0].status == PriceStatus.OK;
        bool secondAvailable = results[1].status == PriceStatus.OK;
        if (!firstAvailable && !secondAvailable) return (results, reconciliation);

        uint8 anchorIndex;
        if (!firstAvailable) anchorIndex = 1;
        else if (secondAvailable && _priceConfidence(results[1], requests[1]) < _priceConfidence(results[0], requests[0])) {
            anchorIndex = 1;
        }

        bool derived;
        if (anchorIndex == 0) {
            (derived, results[1]) = _derivePairPrice(results[0], results[1], pairRateX18, false);
        } else {
            (derived, results[0]) = _derivePairPrice(results[1], results[0], pairRateX18, true);
        }
        if (!derived) return (results, reconciliation);
        reconciliation.applied = true;
        reconciliation.anchorIndex = anchorIndex;
    }

    function _getTokenPrices(address quoteFacade, PriceRequest[] calldata requests)
        private
        returns (PriceResult[] memory results)
    {
        if (requests.length == 0 || requests.length > 2) revert InvalidBatchSize();
        bool facadeValid = quoteFacade != address(0) && quoteFacade.code.length != 0;
        results = new PriceResult[](requests.length);
        for (uint256 i; i < requests.length; ++i) {
            if (!facadeValid) {
                results[i].status = PriceStatus.INVALID_REQUEST;
                continue;
            }
            try this.__price(quoteFacade, requests[i]) returns (PriceResult memory result) {
                results[i] = result;
            } catch {
                results[i].status = PriceStatus.UNAVAILABLE;
            }
        }
    }

    function __price(address quoteFacade, PriceRequest calldata request) external returns (PriceResult memory) {
        if (msg.sender != address(this)) revert OnlySelf();
        if (request.kind == PriceKind.STANDARD) return _standardPrice(quoteFacade, request.token, request.cachedRoute);
        if (request.kind == PriceKind.FOURMEME) return _fourMemePrice(quoteFacade, request.token, request.cachedRoute);
        if (request.kind == PriceKind.OPENFOUR) return _openFourPrice(quoteFacade, request.token, request.cachedRoute);
        if (request.kind == PriceKind.FLAP) return _flapPrice(quoteFacade, request.token, request.cachedRoute);
        if (request.kind == PriceKind.CHEESE) return _cheesePrice(quoteFacade, request.token, request.cachedRoute);
        return _failure(PriceStatus.INVALID_REQUEST);
    }

    function __decodeInfinity(bytes calldata data) external view returns (InfinityPool memory pool, bool zeroForOne) {
        if (msg.sender != address(this)) revert OnlySelf();
        return abi.decode(data, (InfinityPool, bool));
    }

    function __decodeUniV4(bytes calldata data) external view returns (UniV4Pool memory pool, bool zeroForOne) {
        if (msg.sender != address(this)) revert OnlySelf();
        return abi.decode(data, (UniV4Pool, bool));
    }

    function __routeOutPerIn(UnifiedV7Types.Route calldata route) external view returns (uint256) {
        if (msg.sender != address(this)) revert OnlySelf();
        return _routeOutPerIn(route);
    }

    function _standardPrice(address quoteFacade, address token, UnifiedV7Types.Route memory cachedRoute)
        private
        returns (PriceResult memory result)
    {
        uint256 bnbUsd = _readBnbUsdX18();
        if (bnbUsd == 0) return _failure(PriceStatus.ORACLE_UNAVAILABLE);
        if (token == address(0) || token == WBNB) return _oracleResult(bnbUsd);
        if (token.code.length == 0 || !_validDecimals(token)) return _failure(PriceStatus.INVALID_REQUEST);

        if (cachedRoute.legs.length != 0 && _validPriceRoute(cachedRoute, token)) {
            uint256 cachedRate = _safeRouteOutPerIn(cachedRoute);
            if (cachedRate != 0) {
                result = _priceFromRate(bnbUsd, cachedRate, PriceSource.POOL_SPOT);
                result.routeOrigin = RouteOrigin.PROVIDED_CACHE;
                result.priceRouteReusable = true;
                return result;
            }
        }

        uint256 probe = FullMathV1.mulDiv(DISCOVERY_PROBE_USD_X18, ONE_X18, bnbUsd);
        if (probe == 0) return _failure(PriceStatus.ORACLE_UNAVAILABLE);
        UnifiedV7Types.ExactInputRequest memory quoteRequest = UnifiedV7Types.ExactInputRequest({
            tokenIn: WBNB,
            tokenOut: token,
            amountIn: probe,
            slippageBps: QUOTE_SLIPPAGE_BPS
        });
        (bool callOk, bool quoteOk, UnifiedV7Types.ExecutionPlan memory plan) = _quoteBest(quoteFacade, quoteRequest);
        if (!callOk || !quoteOk || plan.expectedUserAmountOut == 0 || !_validPriceRoute(plan.mainRoute, token)) {
            return _failure(PriceStatus.UNAVAILABLE);
        }

        uint256 spotRate = _safeRouteOutPerIn(plan.mainRoute);
        if (spotRate != 0) {
            result = _priceFromRate(bnbUsd, spotRate, PriceSource.POOL_SPOT);
            result.hasQuoteComparison = true;
            uint8 tokenDecimals = IERC20Minimal(token).decimals();
            uint256 quotedRate = _amountOutPerInX18(probe, plan.expectedUserAmountOut, 18, tokenDecimals);
            result.quoteSpotDeviationBps = _absDiffBps(spotRate, quotedRate);
            result.priceRouteReusable = true;
        } else {
            (uint256 sampleIn, UnifiedV7Types.ExecutionPlan memory samplePlan) =
                _quotePriceSample(quoteFacade, bnbUsd, token, plan);
            if (sampleIn != 0) {
                probe = sampleIn;
                plan = samplePlan;
            }
            result = _priceFromQuote(bnbUsd, probe, plan.expectedUserAmountOut, IERC20Minimal(token).decimals());
            result.priceRouteReusable = true;
        }
        result.routeOrigin = RouteOrigin.INTERNAL_V7;
        result.hasDiscoveredPlan = true;
        result.discoveredPlan = plan;
    }

    function _quotePriceSample(
        address quoteFacade,
        uint256 bnbUsd,
        address token,
        UnifiedV7Types.ExecutionPlan memory seedPlan
    ) private returns (uint256 amountIn, UnifiedV7Types.ExecutionPlan memory plan) {
        uint256 probeUsd = PRICE_PROBE_USD_X18;
        for (uint256 i; i < 3; ++i) {
            amountIn = FullMathV1.mulDiv(probeUsd, ONE_X18, bnbUsd);
            if (amountIn != 0) {
                UnifiedV7Types.ExactInputRequest memory request = UnifiedV7Types.ExactInputRequest({
                    tokenIn: WBNB,
                    tokenOut: token,
                    amountIn: amountIn,
                    slippageBps: QUOTE_SLIPPAGE_BPS
                });
                (bool callOk, bool quoteOk, UnifiedV7Types.ExecutionPlan memory sampled) =
                    _quoteCached(quoteFacade, request, seedPlan);
                if (callOk && quoteOk && sampled.expectedUserAmountOut != 0 && _validPriceRoute(sampled.mainRoute, token)) {
                    return (amountIn, sampled);
                }
            }
            probeUsd *= 10;
        }
        return (0, plan);
    }

    function _quoteBest(address quoteFacade, UnifiedV7Types.ExactInputRequest memory request)
        private
        returns (bool callOk, bool quoteOk, UnifiedV7Types.ExecutionPlan memory plan)
    {
        (bool ok, bytes memory data) = quoteFacade.call(
            abi.encodeWithSelector(IUnifiedV7QuoteFacade.quoteBestExactInputV7.selector, request)
        );
        if (!ok || data.length == 0 || data.length > MAX_RETURN_BYTES) return (false, false, plan);
        bytes32 reason;
        (quoteOk, plan, reason) = abi.decode(data, (bool, UnifiedV7Types.ExecutionPlan, bytes32));
        callOk = reason == bytes32(0) || !quoteOk;
    }

    function _quoteCached(
        address quoteFacade,
        UnifiedV7Types.ExactInputRequest memory request,
        UnifiedV7Types.ExecutionPlan memory cachedPlan
    ) private returns (bool callOk, bool quoteOk, UnifiedV7Types.ExecutionPlan memory plan) {
        (bool ok, bytes memory data) = quoteFacade.call(
            abi.encodeWithSelector(IUnifiedV7QuoteFacade.quoteCachedExactInputV7.selector, request, cachedPlan)
        );
        if (!ok || data.length == 0 || data.length > MAX_RETURN_BYTES) return (false, false, plan);
        bytes32 reason;
        (quoteOk, plan, reason) = abi.decode(data, (bool, UnifiedV7Types.ExecutionPlan, bytes32));
        callOk = reason == bytes32(0) || !quoteOk;
    }

    function _validPriceRoute(UnifiedV7Types.Route memory route, address target) private pure returns (bool) {
        uint256 count = route.legs.length;
        if (count == 0 || count > MAX_ROUTE_HOPS || route.routeHash == bytes32(0)) return false;
        if (route.legs[0].tokenIn != WBNB || route.legs[count - 1].tokenOut != target) return false;
        uint256 hops;
        for (uint256 i; i < count; ++i) {
            UnifiedV7Types.Leg memory leg = route.legs[i];
            if (leg.poolHops == 0 || leg.adapterData.length > MAX_ADAPTER_DATA_BYTES) return false;
            if (leg.protocolType != 0 && leg.protocolType != 1 && leg.protocolType != 2 && leg.protocolType != 4) return false;
            if ((leg.protocolType == 0 || leg.protocolType == 1) && leg.pool == address(0)) return false;
            if (leg.tokenIn == leg.tokenOut) return false;
            if (i != 0 && route.legs[i - 1].tokenOut != leg.tokenIn) return false;
            hops += leg.poolHops;
        }
        return hops == route.poolHopCount && hops <= MAX_ROUTE_HOPS;
    }

    function _validPairRoute(UnifiedV7Types.Route memory route, address tokenIn, address tokenOut)
        private
        pure
        returns (bool)
    {
        uint256 count = route.legs.length;
        if (count == 0 || count > MAX_ROUTE_HOPS || route.routeHash == bytes32(0)) return false;
        address normalizedIn = tokenIn == address(0) ? WBNB : tokenIn;
        address normalizedOut = tokenOut == address(0) ? WBNB : tokenOut;
        if (normalizedIn == normalizedOut) return false;
        if (route.legs[0].tokenIn != normalizedIn || route.legs[count - 1].tokenOut != normalizedOut) return false;
        uint256 hops;
        for (uint256 i; i < count; ++i) {
            UnifiedV7Types.Leg memory leg = route.legs[i];
            if (leg.poolHops == 0 || leg.adapterData.length > MAX_ADAPTER_DATA_BYTES) return false;
            if (leg.protocolType != 0 && leg.protocolType != 1 && leg.protocolType != 2 && leg.protocolType != 4) return false;
            if ((leg.protocolType == 0 || leg.protocolType == 1) && leg.pool == address(0)) return false;
            if (leg.tokenIn == leg.tokenOut) return false;
            if (i != 0 && route.legs[i - 1].tokenOut != leg.tokenIn) return false;
            hops += leg.poolHops;
        }
        return hops == route.poolHopCount && hops <= MAX_ROUTE_HOPS;
    }

    function _priceConfidence(PriceResult memory result, PriceRequest calldata request)
        private
        pure
        returns (uint256 score)
    {
        if (result.status != PriceStatus.OK) return type(uint256).max;
        if (result.source == PriceSource.POOL_SPOT) score = 1_000_000;
        else if (result.source == PriceSource.QUOTE_ESTIMATE) score = 2_000_000;
        else if (result.source != PriceSource.ORACLE) score = 3_000_000;

        uint256 hops = result.hasDiscoveredPlan
            ? result.discoveredPlan.mainRoute.poolHopCount
            : request.cachedRoute.poolHopCount;
        score += hops * 10_000;
        if (result.hasQuoteComparison) {
            score += result.quoteSpotDeviationBps > 9_999 ? 9_999 : result.quoteSpotDeviationBps;
        }
    }

    function _derivePairPrice(
        PriceResult memory anchor,
        PriceResult memory target,
        uint256 pairRateX18,
        bool deriveTokenIn
    ) private pure returns (bool ok, PriceResult memory derived) {
        derived = target;
        (ok, derived.priceUsdMantissa, derived.priceUsdExponent10) = deriveTokenIn
            ? _scientificMulDiv(
                anchor.priceUsdMantissa, pairRateX18, ONE_X18, anchor.priceUsdExponent10
            )
            : _scientificMulDiv(
                anchor.priceUsdMantissa, ONE_X18, pairRateX18, anchor.priceUsdExponent10
            );
        if (!ok) return (false, target);
        derived.status = PriceStatus.OK;
        derived.source = PriceSource.POOL_SPOT;
    }

    function _routeOutPerIn(UnifiedV7Types.Route memory route) private view returns (uint256 rateX18) {
        rateX18 = ONE_X18;
        for (uint256 i; i < route.legs.length; ++i) {
            uint256 legRate = _spotOutPerIn(route.legs[i]);
            if (legRate == 0) return 0;
            rateX18 = FullMathV1.mulDiv(rateX18, legRate, ONE_X18);
            if (rateX18 == 0) return 0;
        }
    }

    function _safeRouteOutPerIn(UnifiedV7Types.Route memory route) private view returns (uint256) {
        try this.__routeOutPerIn(route) returns (uint256 rate) { return rate; }
        catch { return 0; }
    }

    function _spotOutPerIn(UnifiedV7Types.Leg memory leg) private view returns (uint256) {
        if (leg.protocolType == 0) return _v2Spot(leg);
        if (leg.protocolType == 1) return _v3Spot(leg.pool, leg.tokenIn, leg.tokenOut);
        if (leg.protocolType == 2) return _infinitySpot(leg);
        if (leg.protocolType == 4) return _v4Spot(leg);
        return 0;
    }

    function _v2Spot(UnifiedV7Types.Leg memory leg) private view returns (uint256) {
        try IV2PoolLens(leg.pool).token0() returns (address token0) {
            address token1 = IV2PoolLens(leg.pool).token1();
            (uint112 reserve0, uint112 reserve1,) = IV2PoolLens(leg.pool).getReserves();
            if (reserve0 == 0 || reserve1 == 0) return 0;
            if (leg.tokenIn == token0 && leg.tokenOut == token1) return _reserveRate(reserve0, reserve1, token0, token1);
            if (leg.tokenIn == token1 && leg.tokenOut == token0) return _reserveRate(reserve1, reserve0, token1, token0);
        } catch {}
        return 0;
    }

    function _v3Spot(address pool, address tokenIn, address tokenOut) private view returns (uint256) {
        try IV3PoolLens(pool).token0() returns (address token0) {
            address token1 = IV3PoolLens(pool).token1();
            if (!((tokenIn == token0 && tokenOut == token1) || (tokenIn == token1 && tokenOut == token0))) return 0;
            (uint160 sqrtPriceX96,,,,,,) = IV3PoolLens(pool).slot0();
            if (sqrtPriceX96 == 0 || IV3PoolLens(pool).liquidity() == 0) return 0;
            return _sqrtPriceRate(sqrtPriceX96, token0, token1, tokenIn);
        } catch { return 0; }
    }

    function _infinitySpot(UnifiedV7Types.Leg memory leg) private view returns (uint256) {
        if (leg.adapterData.length > MAX_ADAPTER_DATA_BYTES) return 0;
        try this.__decodeInfinity(leg.adapterData) returns (InfinityPool memory pool, bool) {
            if (!pool.quoteEnabled || !pool.swapEnabled || pool.poolManager.code.length == 0) return 0;
            return _v4StateRate(pool.poolManager, pool.poolId, pool.currency0, pool.currency1, leg.tokenIn);
        } catch { return 0; }
    }

    function _v4Spot(UnifiedV7Types.Leg memory leg) private view returns (uint256) {
        if (leg.adapterData.length > MAX_ADAPTER_DATA_BYTES) return 0;
        try this.__decodeUniV4(leg.adapterData) returns (UniV4Pool memory pool, bool) {
            if (!pool.quoteEnabled || !pool.swapEnabled) return 0;
            return _v4StateRate(UNISWAP_V4_STATE_VIEW, pool.poolId, pool.currency0, pool.currency1, leg.tokenIn);
        } catch { return 0; }
    }

    function _v4StateRate(address reader, bytes32 poolId, address token0, address token1, address tokenIn)
        private view returns (uint256)
    {
        try IV4StateLens(reader).getSlot0(poolId) returns (uint160 sqrtPriceX96, int24, uint24, uint24) {
            if (sqrtPriceX96 == 0 || IV4StateLens(reader).getLiquidity(poolId) == 0) return 0;
            return _sqrtPriceRate(sqrtPriceX96, token0, token1, tokenIn);
        } catch { return 0; }
    }

    function _reserveRate(uint256 reserveIn, uint256 reserveOut, address tokenIn, address tokenOut) private view returns (uint256) {
        (bool inOk, uint8 inDecimals) = _decimals(tokenIn);
        (bool outOk, uint8 outDecimals) = _decimals(tokenOut);
        if (!inOk || !outOk) return 0;
        return _amountOutPerInX18(reserveIn, reserveOut, inDecimals, outDecimals);
    }

    function _sqrtPriceRate(uint160 sqrtPriceX96, address token0, address token1, address tokenIn) private view returns (uint256) {
        (bool ok0, uint8 decimals0) = _decimals(token0);
        (bool ok1, uint8 decimals1) = _decimals(token1);
        if (!ok0 || !ok1) return 0;
        uint256 ratioX96 = FullMathV1.mulDiv(uint256(sqrtPriceX96), uint256(sqrtPriceX96), Q96);
        if (ratioX96 == 0) return 0;
        uint256 forward;
        if (decimals0 >= decimals1) {
            forward = FullMathV1.mulDiv(ratioX96, ONE_X18 * _pow10(decimals0 - decimals1), Q96);
        } else {
            forward = FullMathV1.mulDiv(ratioX96, ONE_X18, Q96 * _pow10(decimals1 - decimals0));
        }
        if (forward == 0) return 0;
        if (tokenIn == token0) return forward;
        if (tokenIn == token1) return FullMathV1.mulDiv(ONE_X18, ONE_X18, forward);
        return 0;
    }

    function _amountOutPerInX18(uint256 amountIn, uint256 amountOut, uint8 decimalsIn, uint8 decimalsOut)
        private pure returns (uint256)
    {
        if (amountIn == 0) return 0;
        if (decimalsIn >= decimalsOut) {
            return FullMathV1.mulDiv(amountOut, ONE_X18 * _pow10(decimalsIn - decimalsOut), amountIn);
        }
        return FullMathV1.mulDiv(amountOut, ONE_X18, amountIn * _pow10(decimalsOut - decimalsIn));
    }

    function _fourMemePrice(address quoteFacade, address token, UnifiedV7Types.Route memory route)
        private returns (PriceResult memory)
    {
        try IFourMemeLens(FOURMEME)._tokenInfos(token) returns (
            address, address quoteToken, uint256, uint256, uint256, uint256, uint256, uint256,
            uint256, uint256 lastPrice, uint256, uint256, uint256
        ) { return _quoteAssetPrice(quoteFacade, quoteToken, lastPrice, route); }
        catch { return _failure(PriceStatus.UNAVAILABLE); }
    }

    function _openFourPrice(address quoteFacade, address token, UnifiedV7Types.Route memory route)
        private returns (PriceResult memory)
    {
        (bool ok, bytes memory data) = OPENFOUR.staticcall(abi.encodeWithSignature("tokens(address)", token));
        if (!ok || data.length < 20 * 32) return _failure(PriceStatus.UNAVAILABLE);
        uint256 quoteWord;
        uint256 existsWord;
        assembly { quoteWord := mload(add(data, 320)) existsWord := mload(add(data, 576)) }
        if (quoteWord > type(uint160).max || existsWord != 1) return _failure(PriceStatus.UNAVAILABLE);
        try IOpenFourHelperLens(OPENFOUR_HELPER).getCurveLiquiditySnapshot(token) returns (IOpenFourHelperLens.Snapshot memory snapshot) {
            if (!snapshot.available) return _failure(PriceStatus.UNAVAILABLE);
            return _quoteAssetPrice(quoteFacade, address(uint160(quoteWord)), snapshot.lastPrice, route);
        } catch { return _failure(PriceStatus.UNAVAILABLE); }
    }

    function _flapPrice(address quoteFacade, address token, UnifiedV7Types.Route memory route)
        private returns (PriceResult memory)
    {
        (bool ok, bytes memory data) = FLAP.staticcall(abi.encodeWithSignature("getTokenV8Safe(address)", token));
        if (!ok || data.length != 18 * 32) return _failure(PriceStatus.UNAVAILABLE);
        uint256 statusWord;
        uint256 price;
        uint256 quoteWord;
        assembly {
            let start := add(data, 32)
            statusWord := mload(start)
            price := mload(add(start, 96))
            quoteWord := mload(add(start, 288))
        }
        if (statusWord != 1 || quoteWord > type(uint160).max) return _failure(PriceStatus.UNAVAILABLE);
        return _quoteAssetPrice(quoteFacade, address(uint160(quoteWord)), price, route);
    }

    function _cheesePrice(address quoteFacade, address token, UnifiedV7Types.Route memory route)
        private returns (PriceResult memory)
    {
        (bool ok, CheesePool memory pool) = _readCheese(token);
        if (!ok || pool.state != 0 || pool.reserveBase == 0 || pool.reserveQuote == 0) return _failure(PriceStatus.UNAVAILABLE);
        (bool tokenOk, uint8 tokenDecimals) = _decimals(token);
        (bool quoteOk, uint8 quoteDecimals) = _decimals(pool.quoteToken);
        if (!tokenOk || !quoteOk) return _failure(PriceStatus.INVALID_REQUEST);
        uint256 quotePerToken = _amountOutPerInX18(pool.reserveBase, pool.reserveQuote, tokenDecimals, quoteDecimals);
        return _quoteAssetPrice(quoteFacade, pool.quoteToken, quotePerToken, route);
    }

    function _quoteAssetPrice(address quoteFacade, address quoteToken, uint256 quotePerTokenX18, UnifiedV7Types.Route memory route)
        private returns (PriceResult memory result)
    {
        if (quotePerTokenX18 == 0) return _failure(PriceStatus.UNAVAILABLE);
        PriceResult memory quoteUsd = _standardPrice(quoteFacade, quoteToken, route);
        if (quoteUsd.status != PriceStatus.OK) return quoteUsd;
        (bool ok, uint256 mantissa, int32 exponent) = _scientificMulDiv(
            quoteUsd.priceUsdMantissa, quotePerTokenX18, ONE_X18, quoteUsd.priceUsdExponent10
        );
        if (!ok) return _failure(PriceStatus.UNAVAILABLE);
        result = quoteUsd;
        result.source = PriceSource.POOL_SPOT;
        result.priceUsdMantissa = mantissa;
        result.priceUsdExponent10 = exponent;
    }

    function _readCheese(address token) private view returns (bool, CheesePool memory pool) {
        (bool ok, bytes memory data) = CHEESE.staticcall(abi.encodeWithSignature("getBondingCurvePoolByToken(address)", token));
        if (!ok || data.length < 18 * 32) return (false, pool);
        uint256 offset;
        assembly { offset := mload(add(data, 32)) }
        if (offset != 32 || data.length < offset + 17 * 32) return (false, pool);
        uint256 tokenWord;
        uint256 quoteWord;
        uint256 stateWord;
        assembly {
            let start := add(add(data, 32), offset)
            tokenWord := mload(add(start, 64))
            quoteWord := mload(add(start, 96))
            mstore(add(pool, 64), mload(add(start, 288)))
            mstore(add(pool, 96), mload(add(start, 320)))
            stateWord := mload(add(start, 352))
        }
        if (tokenWord > type(uint160).max || quoteWord > type(uint160).max || stateWord > type(uint8).max) return (false, pool);
        pool.token = address(uint160(tokenWord));
        pool.quoteToken = address(uint160(quoteWord));
        pool.state = uint8(stateWord);
        return (pool.token == token, pool);
    }

    function _readBnbUsdX18() private view returns (uint256) {
        try IAggregatorV3Lens(BNB_USD_ORACLE).latestRoundData() returns (
            uint80 roundId, int256 answer, uint256, uint256 updatedAt, uint80 answeredInRound
        ) {
            if (roundId == 0 || answer <= 0 || updatedAt == 0 || updatedAt > block.timestamp) return 0;
            if (answeredInRound < roundId || block.timestamp - updatedAt > MAX_ORACLE_STALE) return 0;
            uint8 decimals = IAggregatorV3Lens(BNB_USD_ORACLE).decimals();
            if (decimals > 36) return 0;
            uint256 value = uint256(answer);
            if (decimals < 18) return value * _pow10(18 - decimals);
            if (decimals > 18) return value / _pow10(decimals - 18);
            return value;
        } catch { return 0; }
    }

    function _oracleResult(uint256 priceX18) private pure returns (PriceResult memory result) {
        (bool ok, uint256 mantissa, int32 exponent) = _scientificInteger(priceX18, -18);
        if (!ok) return _failure(PriceStatus.ORACLE_UNAVAILABLE);
        result.status = PriceStatus.OK;
        result.source = PriceSource.ORACLE;
        result.priceUsdMantissa = mantissa;
        result.priceUsdExponent10 = exponent;
    }

    function _priceFromRate(uint256 bnbUsdX18, uint256 tokenPerBnbX18, PriceSource source)
        private pure returns (PriceResult memory result)
    {
        (bool ok, uint256 mantissa, int32 exponent) = _scientificMulDiv(bnbUsdX18, ONE_X18, tokenPerBnbX18, -18);
        if (!ok) return _failure(PriceStatus.UNAVAILABLE);
        result.status = PriceStatus.OK;
        result.source = source;
        result.priceUsdMantissa = mantissa;
        result.priceUsdExponent10 = exponent;
    }

    function _priceFromQuote(uint256 bnbUsdX18, uint256 amountIn, uint256 amountOut, uint8 tokenDecimals)
        private pure returns (PriceResult memory result)
    {
        (bool ok, uint256 mantissa, int32 exponent) = _scientificMulDiv(
            bnbUsdX18, amountIn, amountOut, int32(uint32(tokenDecimals)) - 36
        );
        if (!ok) return _failure(PriceStatus.UNAVAILABLE);
        result.status = PriceStatus.OK;
        result.source = PriceSource.QUOTE_ESTIMATE;
        result.priceUsdMantissa = mantissa;
        result.priceUsdExponent10 = exponent;
    }

    function _failure(PriceStatus status) private pure returns (PriceResult memory result) { result.status = status; }

    function _validDecimals(address token) private view returns (bool) { (bool ok,) = _decimals(token); return ok; }

    function _decimals(address token) private view returns (bool, uint8) {
        if (token == address(0)) return (true, 18);
        try IERC20Minimal(token).decimals() returns (uint8 value) {
            return value <= 36 ? (true, value) : (false, 0);
        } catch { return (false, 0); }
    }

    function _scientificInteger(uint256 value, int32 adjustment) private pure returns (bool, uint256, int32) {
        if (value == 0) return (false, 0, 0);
        uint8 digits = _digits(value);
        uint256 mantissa;
        int32 exponent = adjustment;
        if (digits > PRICE_MANTISSA_DIGITS) {
            uint8 shift = digits - PRICE_MANTISSA_DIGITS;
            mantissa = value / _pow10(shift);
            exponent += int32(uint32(shift));
        } else {
            uint8 shift = PRICE_MANTISSA_DIGITS - digits;
            mantissa = value * _pow10(shift);
            exponent -= int32(uint32(shift));
        }
        return (true, mantissa, exponent);
    }

    function _scientificMulDiv(uint256 left, uint256 right, uint256 denominator, int32 adjustment)
        private pure returns (bool, uint256, int32)
    {
        if (left == 0 || right == 0 || denominator == 0) return (false, 0, 0);
        (bool a, uint256 lm, int32 le) = _scientificInteger(left, 0);
        (bool b, uint256 rm, int32 re) = _scientificInteger(right, 0);
        (bool c, uint256 dm, int32 de) = _scientificInteger(denominator, 0);
        if (!a || !b || !c) return (false, 0, 0);
        uint256 mantissa = FullMathV1.mulDiv(lm, rm, dm);
        if (mantissa == 0) return (false, 0, 0);
        int32 exponent = le + re - de + adjustment;
        while (mantissa < PRICE_MANTISSA_MIN) { mantissa *= 10; --exponent; }
        while (mantissa >= PRICE_MANTISSA_BASE) { mantissa /= 10; ++exponent; }
        return (true, mantissa, exponent);
    }

    function _digits(uint256 value) private pure returns (uint8 count) { while (value != 0) { value /= 10; ++count; } }
    function _pow10(uint8 exponent) private pure returns (uint256 value) { value = 1; for (uint8 i; i < exponent; ++i) value *= 10; }
    function _absDiffBps(uint256 a, uint256 b) private pure returns (uint256) {
        if (a == b) return 0;
        uint256 base = a > b ? a : b;
        return FullMathV1.mulDiv(a > b ? a - b : b - a, 10_000, base);
    }
}
