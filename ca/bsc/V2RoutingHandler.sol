// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @notice BSC-only, stateless V2 route and reserve-price reader.
/// @dev The contract intentionally exposes exactly three external view methods.
contract V2RoutingHandler {
    enum V2RoutingStatus {
        UNSET,
        OK,
        NO_LIQUIDITY,
        INVALID_REQUEST,
        UNSUPPORTED_ROUTER,
        AMOUNT_TOO_SMALL,
        ARITHMETIC_ERROR
    }

    enum V2SwapMethod {
        NONE,
        EXACT_NATIVE_FOR_TOKENS_SUPPORTING_FOT,
        EXACT_TOKENS_FOR_NATIVE_SUPPORTING_FOT,
        EXACT_TOKENS_FOR_TOKENS_SUPPORTING_FOT,
        NATIVE_FOR_EXACT_TOKENS,
        TOKENS_FOR_EXACT_NATIVE,
        TOKENS_FOR_EXACT_TOKENS
    }

    enum V2QuoteKind {
        EXACT_INPUT,
        EXACT_OUTPUT
    }

    enum V2TokenUsdPriceStatus {
        UNSET,
        OK,
        INVALID_REQUEST,
        UNSUPPORTED_ROUTER,
        ORACLE_UNAVAILABLE,
        NO_ROUTE,
        INVALID_POOL,
        ARITHMETIC_ERROR
    }

    struct V2RouteSearchRequest {
        V2QuoteKind quoteKind;
        address router;
        address wrappedNative;
        address tokenIn;
        address tokenOut;
        uint256 amountSpecified;
        uint16 executionSlippageBps;
        bool nativeIn;
        bool nativeOut;
        address[] baseTokens;
    }

    struct V2SwapParameters {
        V2SwapMethod method;
        address router;
        uint256 quotedAmountIn;
        uint256 quotedAmountOut;
        uint256 amountIn;
        uint256 amountOut;
        uint256 amountOutMin;
        uint256 amountInMax;
        address[] path;
        uint256 value;
    }

    struct V2RouteQuote {
        V2RoutingStatus status;
        V2SwapParameters swap;
        uint256[] amounts;
        uint256 candidateCount;
        uint256 failedCandidateCount;
    }

    struct V2PathQuoteRequest {
        V2QuoteKind quoteKind;
        address router;
        uint256 amountSpecified;
        uint16 executionSlippageBps;
        address[] path;
    }

    struct V2PathQuoteResult {
        V2RoutingStatus status;
        uint256 quotedAmountIn;
        uint256 quotedAmountOut;
        uint256 amountOutMin;
        uint256 amountInMax;
        uint256[] amounts;
    }

    struct V2PriceToken {
        address token;
        uint8 decimals;
    }

    struct V2TokenUsdPriceRequest {
        address router;
        V2PriceToken targetToken;
        V2PriceToken[] baseTokens;
    }

    struct V2TokenUsdPriceResult {
        V2TokenUsdPriceStatus status;
        uint256 priceUsdX18;
        address[] path;
    }

    struct BestRoute {
        bool found;
        address[] path;
        uint256[] amounts;
    }

    struct TripleWord {
        uint256 high;
        uint256 middle;
        uint256 low;
    }

    enum PoolReadStatus {
        OK,
        INVALID_POOL,
        ARITHMETIC_ERROR
    }

    // Verified BSC mainnet WBNB:
    // https://bscscan.com/address/0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c
    address private constant CANONICAL_WBNB =
        0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;

    // Verified BSC mainnet Chainlink BNB/USD feed:
    // https://bscscan.com/address/0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE
    address private constant BNB_USD_FEED =
        0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE;

    uint256 private constant BPS_DENOMINATOR = 10_000;
    uint256 private constant ROUTE_REPLACEMENT_OLD_WEIGHT = 201;
    uint256 private constant ROUTE_REPLACEMENT_NEW_WEIGHT = 200;
    uint256 private constant X18 = 1e18;
    uint256 private constant DEFAULT_PROBE_USD_X18 = 10e18;
    uint256 private constant ORACLE_MAX_AGE = 3600;

    bytes4 private constant GET_AMOUNTS_OUT_SELECTOR =
        bytes4(keccak256("getAmountsOut(uint256,address[])"));
    bytes4 private constant GET_AMOUNTS_IN_SELECTOR =
        bytes4(keccak256("getAmountsIn(uint256,address[])"));
    bytes4 private constant WETH_SELECTOR = bytes4(keccak256("WETH()"));
    bytes4 private constant FACTORY_SELECTOR = bytes4(keccak256("factory()"));
    bytes4 private constant GET_PAIR_SELECTOR =
        bytes4(keccak256("getPair(address,address)"));
    bytes4 private constant TOKEN0_SELECTOR = bytes4(keccak256("token0()"));
    bytes4 private constant TOKEN1_SELECTOR = bytes4(keccak256("token1()"));
    bytes4 private constant GET_RESERVES_SELECTOR =
        bytes4(keccak256("getReserves()"));
    bytes4 private constant DECIMALS_SELECTOR = bytes4(keccak256("decimals()"));
    bytes4 private constant LATEST_ROUND_DATA_SELECTOR =
        bytes4(keccak256("latestRoundData()"));

    function quoteBestV2Route(
        V2RouteSearchRequest calldata request
    ) external view returns (V2RouteQuote memory result) {
        if (!_validSearchRequest(request)) {
            result.status = V2RoutingStatus.INVALID_REQUEST;
            return result;
        }
        if (request.router.code.length == 0) {
            result.status = V2RoutingStatus.UNSUPPORTED_ROUTER;
            return result;
        }
        if (
            (request.nativeIn || request.nativeOut) &&
            !_routerUsesWrappedNative(request.router, request.wrappedNative)
        ) {
            result.status = V2RoutingStatus.UNSUPPORTED_ROUTER;
            return result;
        }

        BestRoute memory best;
        (best, result.candidateCount, result.failedCandidateCount) = _search(
            request.router,
            request.quoteKind,
            request.amountSpecified,
            request.tokenIn,
            request.tokenOut,
            request.baseTokens
        );
        if (!best.found) {
            result.status = V2RoutingStatus.NO_LIQUIDITY;
            return result;
        }

        (
            V2RoutingStatus protectionStatus,
            uint256 amountOutMin,
            uint256 amountInMax
        ) = _protection(
                request.quoteKind,
                best.amounts[0],
                best.amounts[best.amounts.length - 1],
                request.executionSlippageBps
            );
        if (protectionStatus != V2RoutingStatus.OK) {
            result.status = protectionStatus;
            return result;
        }

        result.status = V2RoutingStatus.OK;
        result.amounts = best.amounts;
        result.swap = V2SwapParameters({
            method: _swapMethod(
                request.quoteKind,
                request.nativeIn,
                request.nativeOut
            ),
            router: request.router,
            quotedAmountIn: best.amounts[0],
            quotedAmountOut: best.amounts[best.amounts.length - 1],
            amountIn: request.quoteKind == V2QuoteKind.EXACT_INPUT
                ? request.amountSpecified
                : 0,
            amountOut: request.quoteKind == V2QuoteKind.EXACT_OUTPUT
                ? request.amountSpecified
                : 0,
            amountOutMin: amountOutMin,
            amountInMax: amountInMax,
            path: best.path,
            value: request.nativeIn
                ? (
                    request.quoteKind == V2QuoteKind.EXACT_INPUT
                        ? request.amountSpecified
                        : amountInMax
                )
                : 0
        });
    }

    function quoteV2Path(
        V2PathQuoteRequest calldata request
    ) external view returns (V2PathQuoteResult memory result) {
        if (!_validPathRequest(request)) {
            result.status = V2RoutingStatus.INVALID_REQUEST;
            return result;
        }
        if (request.router.code.length == 0) {
            result.status = V2RoutingStatus.UNSUPPORTED_ROUTER;
            return result;
        }

        (bool ok, uint256[] memory amounts) = _quote(
            request.router,
            request.quoteKind,
            request.amountSpecified,
            request.path
        );
        if (!ok) {
            result.status = V2RoutingStatus.NO_LIQUIDITY;
            return result;
        }

        (
            V2RoutingStatus protectionStatus,
            uint256 amountOutMin,
            uint256 amountInMax
        ) = _protection(
                request.quoteKind,
                amounts[0],
                amounts[amounts.length - 1],
                request.executionSlippageBps
            );
        if (protectionStatus != V2RoutingStatus.OK) {
            result.status = protectionStatus;
            return result;
        }

        result.status = V2RoutingStatus.OK;
        result.quotedAmountIn = amounts[0];
        result.quotedAmountOut = amounts[amounts.length - 1];
        result.amountOutMin = amountOutMin;
        result.amountInMax = amountInMax;
        result.amounts = amounts;
    }

    function getV2TokenUsdPrices(
        V2TokenUsdPriceRequest[] calldata requests
    ) external view returns (V2TokenUsdPriceResult[] memory results) {
        results = new V2TokenUsdPriceResult[](requests.length);
        if (requests.length == 0) return results;

        (bool oracleOk, uint256 bnbUsdX18) = _readBnbUsdX18();
        for (uint256 i; i < requests.length; ++i) {
            V2TokenUsdPriceRequest calldata request = requests[i];
            V2TokenUsdPriceResult memory item;
            if (
                request.router == address(0) ||
                request.targetToken.token == address(0) ||
                (
                    request.targetToken.token == CANONICAL_WBNB &&
                    request.targetToken.decimals != 18
                )
            ) {
                item.status = V2TokenUsdPriceStatus.INVALID_REQUEST;
            } else if (request.router.code.length == 0) {
                item.status = V2TokenUsdPriceStatus.UNSUPPORTED_ROUTER;
            } else if (!oracleOk) {
                item.status = V2TokenUsdPriceStatus.ORACLE_UNAVAILABLE;
            } else if (request.targetToken.token == CANONICAL_WBNB) {
                item.status = V2TokenUsdPriceStatus.OK;
                item.priceUsdX18 = bnbUsdX18;
                item.path = new address[](1);
                item.path[0] = CANONICAL_WBNB;
            } else {
                item = _tokenUsdPrice(request, bnbUsdX18);
            }
            results[i] = item;
        }
    }

    function _validSearchRequest(
        V2RouteSearchRequest calldata request
    ) private pure returns (bool) {
        return
            request.router != address(0) &&
            request.wrappedNative != address(0) &&
            request.tokenIn != address(0) &&
            request.tokenOut != address(0) &&
            request.tokenIn != request.tokenOut &&
            request.amountSpecified != 0 &&
            request.executionSlippageBps < BPS_DENOMINATOR &&
            !(request.nativeIn && request.nativeOut) &&
            (!request.nativeIn || request.tokenIn == request.wrappedNative) &&
            (!request.nativeOut || request.tokenOut == request.wrappedNative);
    }

    function _validPathRequest(
        V2PathQuoteRequest calldata request
    ) private pure returns (bool) {
        uint256 length = request.path.length;
        if (
            request.router == address(0) ||
            request.amountSpecified == 0 ||
            request.executionSlippageBps >= BPS_DENOMINATOR ||
            length < 2 ||
            length > 4
        ) return false;
        for (uint256 i; i < length; ++i) {
            if (
                request.path[i] == address(0) ||
                (i != 0 && request.path[i] == request.path[i - 1])
            ) return false;
        }
        return true;
    }

    function _routerUsesWrappedNative(
        address router,
        address expected
    ) private view returns (bool) {
        (bool ok, bytes memory data) = _staticCallExact(
            router,
            abi.encodeWithSelector(WETH_SELECTOR),
            32
        );
        return ok && address(uint160(uint256(bytes32(data)))) == expected;
    }

    function _search(
        address router,
        V2QuoteKind quoteKind,
        uint256 amountSpecified,
        address tokenIn,
        address tokenOut,
        address[] calldata baseTokens
    )
        private
        view
        returns (BestRoute memory best, uint256 candidateCount, uint256 failed)
    {
        address[] memory direct = new address[](2);
        direct[0] = tokenIn;
        direct[1] = tokenOut;
        (best, candidateCount, failed) = _consider(
            router,
            quoteKind,
            amountSpecified,
            direct,
            best,
            candidateCount,
            failed
        );

        BestRoute memory oneBaseBest;
        for (uint256 i; i < baseTokens.length; ++i) {
            address[] memory path = new address[](3);
            path[0] = tokenIn;
            path[1] = baseTokens[i];
            path[2] = tokenOut;
            (oneBaseBest, candidateCount, failed) = _consider(
                router,
                quoteKind,
                amountSpecified,
                path,
                oneBaseBest,
                candidateCount,
                failed
            );
        }
        best = _preferAcrossHopGroups(best, oneBaseBest);

        BestRoute memory twoBaseBest;
        for (uint256 i; i < baseTokens.length; ++i) {
            for (uint256 j; j < baseTokens.length; ++j) {
                if (i == j || baseTokens[i] == baseTokens[j]) continue;
                address[] memory path = new address[](4);
                path[0] = tokenIn;
                path[1] = baseTokens[i];
                path[2] = baseTokens[j];
                path[3] = tokenOut;
                (twoBaseBest, candidateCount, failed) = _consider(
                    router,
                    quoteKind,
                    amountSpecified,
                    path,
                    twoBaseBest,
                    candidateCount,
                    failed
                );
            }
        }
        best = _preferAcrossHopGroups(best, twoBaseBest);
    }

    function _consider(
        address router,
        V2QuoteKind quoteKind,
        uint256 amountSpecified,
        address[] memory path,
        BestRoute memory current,
        uint256 candidateCount,
        uint256 failed
    )
        private
        view
        returns (BestRoute memory, uint256, uint256)
    {
        ++candidateCount;
        (bool ok, uint256[] memory amounts) = _quote(
            router,
            quoteKind,
            amountSpecified,
            path
        );
        if (!ok) return (current, candidateCount, failed + 1);

        BestRoute memory candidate = BestRoute({
            found: true,
            path: path,
            amounts: amounts
        });
        if (!current.found || _preferWithinHop(candidate, current, quoteKind)) {
            return (candidate, candidateCount, failed);
        }
        return (current, candidateCount, failed);
    }

    function _preferWithinHop(
        BestRoute memory candidate,
        BestRoute memory current,
        V2QuoteKind quoteKind
    ) private pure returns (bool) {
        uint256 candidateMetric = quoteKind == V2QuoteKind.EXACT_INPUT
            ? candidate.amounts[candidate.amounts.length - 1]
            : candidate.amounts[0];
        uint256 currentMetric = quoteKind == V2QuoteKind.EXACT_INPUT
            ? current.amounts[current.amounts.length - 1]
            : current.amounts[0];
        if (candidateMetric != currentMetric) {
            return
                quoteKind == V2QuoteKind.EXACT_INPUT
                    ? candidateMetric > currentMetric
                    : candidateMetric < currentMetric;
        }
        return _pathLess(candidate.path, current.path);
    }

    function _preferAcrossHopGroups(
        BestRoute memory current,
        BestRoute memory candidate
    ) private pure returns (BestRoute memory) {
        if (!candidate.found) return current;
        if (!current.found) return candidate;
        if (_improvesByMoreThan50Bps(candidate.amounts, current.amounts)) {
            return candidate;
        }
        return current;
    }

    function _improvesByMoreThan50Bps(
        uint256[] memory candidate,
        uint256[] memory current
    ) private pure returns (bool) {
        (
            uint256 candidateHigh,
            uint256 candidateLow
        ) = _fullProduct(
                candidate[candidate.length - 1],
                current[0]
            );
        (
            uint256 currentHigh,
            uint256 currentLow
        ) = _fullProduct(
                current[current.length - 1],
                candidate[0]
            );
        TripleWord memory left = _scaleFullProduct(
            candidateHigh,
            candidateLow,
            ROUTE_REPLACEMENT_NEW_WEIGHT
        );
        TripleWord memory right = _scaleFullProduct(
            currentHigh,
            currentLow,
            ROUTE_REPLACEMENT_OLD_WEIGHT
        );
        return _tripleGreater(left, right);
    }

    function _pathLess(
        address[] memory left,
        address[] memory right
    ) private pure returns (bool) {
        for (uint256 i; i < left.length; ++i) {
            uint160 a = uint160(left[i]);
            uint160 b = uint160(right[i]);
            if (a != b) return a < b;
        }
        return false;
    }

    function _quote(
        address router,
        V2QuoteKind quoteKind,
        uint256 amountSpecified,
        address[] memory path
    ) private view returns (bool, uint256[] memory amounts) {
        bytes4 selector = quoteKind == V2QuoteKind.EXACT_INPUT
            ? GET_AMOUNTS_OUT_SELECTOR
            : GET_AMOUNTS_IN_SELECTOR;
        uint256 expectedLength = 64 + (32 * path.length);
        (bool ok, bytes memory data) = _staticCallExact(
            router,
            abi.encodeWithSelector(selector, amountSpecified, path),
            expectedLength
        );
        if (!ok) return (false, amounts);
        if (_word(data, 0) != 32 || _word(data, 1) != path.length) {
            return (false, new uint256[](0));
        }
        amounts = new uint256[](path.length);
        for (uint256 i; i < amounts.length; ++i) {
            uint256 amount = _word(data, i + 2);
            if (amount == 0) return (false, new uint256[](0));
            amounts[i] = amount;
        }
        if (
            (
                quoteKind == V2QuoteKind.EXACT_INPUT &&
                amounts[0] != amountSpecified
            ) ||
            (
                quoteKind == V2QuoteKind.EXACT_OUTPUT &&
                amounts[amounts.length - 1] != amountSpecified
            )
        ) return (false, new uint256[](0));
        return (true, amounts);
    }

    function _protection(
        V2QuoteKind quoteKind,
        uint256 quotedAmountIn,
        uint256 quotedAmountOut,
        uint16 slippageBps
    ) private pure returns (V2RoutingStatus, uint256, uint256) {
        if (quoteKind == V2QuoteKind.EXACT_INPUT) {
            (bool outMinOk, uint256 outMin) = _tryMulDiv(
                quotedAmountOut,
                BPS_DENOMINATOR - slippageBps,
                BPS_DENOMINATOR
            );
            if (!outMinOk) {
                return (V2RoutingStatus.ARITHMETIC_ERROR, 0, 0);
            }
            if (outMin == 0) return (V2RoutingStatus.AMOUNT_TOO_SMALL, 0, 0);
            return (V2RoutingStatus.OK, outMin, 0);
        }

        uint256 multiplier = BPS_DENOMINATOR + slippageBps;
        (bool inMaxOk, uint256 inMax) = _tryMulDiv(
            quotedAmountIn,
            multiplier,
            BPS_DENOMINATOR
        );
        if (!inMaxOk) return (V2RoutingStatus.ARITHMETIC_ERROR, 0, 0);
        if (
            mulmod(quotedAmountIn, multiplier, BPS_DENOMINATOR) != 0
        ) {
            if (inMax == type(uint256).max) {
                return (V2RoutingStatus.ARITHMETIC_ERROR, 0, 0);
            }
            ++inMax;
        }
        return (V2RoutingStatus.OK, 0, inMax);
    }

    function _swapMethod(
        V2QuoteKind quoteKind,
        bool nativeIn,
        bool nativeOut
    ) private pure returns (V2SwapMethod) {
        if (quoteKind == V2QuoteKind.EXACT_INPUT) {
            if (nativeIn) {
                return V2SwapMethod.EXACT_NATIVE_FOR_TOKENS_SUPPORTING_FOT;
            }
            if (nativeOut) {
                return V2SwapMethod.EXACT_TOKENS_FOR_NATIVE_SUPPORTING_FOT;
            }
            return V2SwapMethod.EXACT_TOKENS_FOR_TOKENS_SUPPORTING_FOT;
        }
        if (nativeIn) return V2SwapMethod.NATIVE_FOR_EXACT_TOKENS;
        if (nativeOut) return V2SwapMethod.TOKENS_FOR_EXACT_NATIVE;
        return V2SwapMethod.TOKENS_FOR_EXACT_TOKENS;
    }

    function _tokenUsdPrice(
        V2TokenUsdPriceRequest calldata request,
        uint256 bnbUsdX18
    ) private view returns (V2TokenUsdPriceResult memory result) {
        if (!_routerUsesWrappedNative(request.router, CANONICAL_WBNB)) {
            result.status = V2TokenUsdPriceStatus.UNSUPPORTED_ROUTER;
            return result;
        }
        (bool factoryOk, address factory) = _readAddress(
            request.router,
            abi.encodeWithSelector(FACTORY_SELECTOR)
        );
        if (!factoryOk || factory == address(0) || factory.code.length == 0) {
            result.status = V2TokenUsdPriceStatus.UNSUPPORTED_ROUTER;
            return result;
        }

        (bool probeOk, uint256 probeAmountIn) = _tryMulDiv(
            DEFAULT_PROBE_USD_X18,
            X18,
            bnbUsdX18
        );
        if (!probeOk || probeAmountIn == 0) {
            result.status = V2TokenUsdPriceStatus.ARITHMETIC_ERROR;
            return result;
        }

        BestRoute memory best;
        uint256 ignoredCount;
        uint256 ignoredFailed;
        (best, ignoredCount, ignoredFailed) = _searchPriceRoute(
            request,
            probeAmountIn
        );
        ignoredCount;
        ignoredFailed;
        if (!best.found) {
            result.status = V2TokenUsdPriceStatus.NO_ROUTE;
            return result;
        }

        (
            PoolReadStatus poolStatus,
            uint256 tokensPerBnbX18
        ) = _readRouteSpot(request, factory, best.path);
        if (poolStatus == PoolReadStatus.INVALID_POOL) {
            result.status = V2TokenUsdPriceStatus.INVALID_POOL;
            return result;
        }
        if (poolStatus == PoolReadStatus.ARITHMETIC_ERROR) {
            result.status = V2TokenUsdPriceStatus.ARITHMETIC_ERROR;
            return result;
        }

        (bool priceOk, uint256 priceUsdX18) = _tryMulDiv(
            bnbUsdX18,
            X18,
            tokensPerBnbX18
        );
        if (!priceOk || priceUsdX18 == 0) {
            result.status = V2TokenUsdPriceStatus.ARITHMETIC_ERROR;
            return result;
        }
        result.status = V2TokenUsdPriceStatus.OK;
        result.priceUsdX18 = priceUsdX18;
        result.path = best.path;
    }

    function _searchPriceRoute(
        V2TokenUsdPriceRequest calldata request,
        uint256 probeAmountIn
    )
        private
        view
        returns (BestRoute memory best, uint256 candidateCount, uint256 failed)
    {
        address[] memory bases = new address[](request.baseTokens.length);
        for (uint256 i; i < request.baseTokens.length; ++i) {
            bases[i] = request.baseTokens[i].token;
        }
        address[] memory direct = new address[](2);
        direct[0] = CANONICAL_WBNB;
        direct[1] = request.targetToken.token;
        (best, candidateCount, failed) = _consider(
            request.router,
            V2QuoteKind.EXACT_INPUT,
            probeAmountIn,
            direct,
            best,
            candidateCount,
            failed
        );

        BestRoute memory oneBaseBest;
        for (uint256 i; i < bases.length; ++i) {
            address[] memory path = new address[](3);
            path[0] = CANONICAL_WBNB;
            path[1] = bases[i];
            path[2] = request.targetToken.token;
            (oneBaseBest, candidateCount, failed) = _consider(
                request.router,
                V2QuoteKind.EXACT_INPUT,
                probeAmountIn,
                path,
                oneBaseBest,
                candidateCount,
                failed
            );
        }
        best = _preferAcrossHopGroups(best, oneBaseBest);

        BestRoute memory twoBaseBest;
        for (uint256 i; i < bases.length; ++i) {
            for (uint256 j; j < bases.length; ++j) {
                if (i == j || bases[i] == bases[j]) continue;
                address[] memory path = new address[](4);
                path[0] = CANONICAL_WBNB;
                path[1] = bases[i];
                path[2] = bases[j];
                path[3] = request.targetToken.token;
                (twoBaseBest, candidateCount, failed) = _consider(
                    request.router,
                    V2QuoteKind.EXACT_INPUT,
                    probeAmountIn,
                    path,
                    twoBaseBest,
                    candidateCount,
                    failed
                );
            }
        }
        best = _preferAcrossHopGroups(best, twoBaseBest);
    }

    function _readRouteSpot(
        V2TokenUsdPriceRequest calldata request,
        address factory,
        address[] memory path
    ) private view returns (PoolReadStatus, uint256) {
        uint256 tokensPerBnbX18 = X18;
        for (uint256 i; i + 1 < path.length; ++i) {
            (bool inDecimalsOk, uint8 inDecimals) = _decimalsFor(
                request,
                path[i]
            );
            (bool outDecimalsOk, uint8 outDecimals) = _decimalsFor(
                request,
                path[i + 1]
            );
            if (!inDecimalsOk || !outDecimalsOk) {
                return (PoolReadStatus.ARITHMETIC_ERROR, 0);
            }
            (
                PoolReadStatus hopStatus,
                uint256 outPerInX18
            ) = _readHopSpot(
                    factory,
                    path[i],
                    path[i + 1],
                    inDecimals,
                    outDecimals
                );
            if (hopStatus != PoolReadStatus.OK) return (hopStatus, 0);
            (bool ratioOk, uint256 nextRatio) = _tryMulDiv(
                tokensPerBnbX18,
                outPerInX18,
                X18
            );
            if (!ratioOk || nextRatio == 0) {
                return (PoolReadStatus.ARITHMETIC_ERROR, 0);
            }
            tokensPerBnbX18 = nextRatio;
        }
        return (PoolReadStatus.OK, tokensPerBnbX18);
    }

    function _readHopSpot(
        address factory,
        address tokenIn,
        address tokenOut,
        uint8 inDecimals,
        uint8 outDecimals
    ) private view returns (PoolReadStatus, uint256) {
        (bool pairOk, address pair) = _readAddress(
            factory,
            abi.encodeWithSelector(GET_PAIR_SELECTOR, tokenIn, tokenOut)
        );
        if (!pairOk || pair == address(0) || pair.code.length == 0) {
            return (PoolReadStatus.INVALID_POOL, 0);
        }
        (bool token0Ok, address token0) = _readAddress(
            pair,
            abi.encodeWithSelector(TOKEN0_SELECTOR)
        );
        (bool token1Ok, address token1) = _readAddress(
            pair,
            abi.encodeWithSelector(TOKEN1_SELECTOR)
        );
        if (
            !token0Ok ||
            !token1Ok ||
            !(
                (token0 == tokenIn && token1 == tokenOut) ||
                (token0 == tokenOut && token1 == tokenIn)
            )
        ) return (PoolReadStatus.INVALID_POOL, 0);

        (bool reservesOk, bytes memory reserveData) = _staticCallExact(
            pair,
            abi.encodeWithSelector(GET_RESERVES_SELECTOR),
            96
        );
        if (!reservesOk) return (PoolReadStatus.INVALID_POOL, 0);
        uint256 reserve0Word = _word(reserveData, 0);
        uint256 reserve1Word = _word(reserveData, 1);
        uint256 timestampWord = _word(reserveData, 2);
        if (
            reserve0Word > type(uint112).max ||
            reserve1Word > type(uint112).max ||
            timestampWord > type(uint32).max
        ) return (PoolReadStatus.INVALID_POOL, 0);
        uint112 reserve0 = uint112(reserve0Word);
        uint112 reserve1 = uint112(reserve1Word);
        if (reserve0 == 0 || reserve1 == 0) {
            return (PoolReadStatus.INVALID_POOL, 0);
        }
        uint256 reserveIn = token0 == tokenIn ? reserve0 : reserve1;
        uint256 reserveOut = token0 == tokenIn ? reserve1 : reserve0;

        (bool scaleInOk, uint256 scaleIn) = _pow10(inDecimals);
        (bool scaleOutOk, uint256 scaleOut) = _pow10(outDecimals);
        if (!scaleInOk || !scaleOutOk) {
            return (PoolReadStatus.ARITHMETIC_ERROR, 0);
        }
        (bool numeratorScaleOk, uint256 numeratorScale) = _tryMultiply(
            scaleIn,
            X18
        );
        (bool denominatorOk, uint256 denominator) = _tryMultiply(
            reserveIn,
            scaleOut
        );
        if (!numeratorScaleOk || !denominatorOk || denominator == 0) {
            return (PoolReadStatus.ARITHMETIC_ERROR, 0);
        }
        (bool ratioOk, uint256 ratio) = _tryMulDiv(
            reserveOut,
            numeratorScale,
            denominator
        );
        if (!ratioOk || ratio == 0) {
            return (PoolReadStatus.ARITHMETIC_ERROR, 0);
        }
        return (PoolReadStatus.OK, ratio);
    }

    function _decimalsFor(
        V2TokenUsdPriceRequest calldata request,
        address token
    ) private pure returns (bool, uint8) {
        if (token == CANONICAL_WBNB) return (true, 18);
        if (token == request.targetToken.token) {
            return (true, request.targetToken.decimals);
        }
        for (uint256 i; i < request.baseTokens.length; ++i) {
            if (request.baseTokens[i].token == token) {
                return (true, request.baseTokens[i].decimals);
            }
        }
        return (false, 0);
    }

    function _readBnbUsdX18() private view returns (bool, uint256) {
        (bool decimalsOk, bytes memory decimalsData) = _staticCallExact(
            BNB_USD_FEED,
            abi.encodeWithSelector(DECIMALS_SELECTOR),
            32
        );
        if (!decimalsOk) return (false, 0);
        uint256 decimalsWord = uint256(bytes32(decimalsData));
        if (decimalsWord > type(uint8).max) return (false, 0);

        (bool roundOk, bytes memory roundData) = _staticCallExact(
            BNB_USD_FEED,
            abi.encodeWithSelector(LATEST_ROUND_DATA_SELECTOR),
            160
        );
        if (!roundOk) return (false, 0);
        uint256 roundIdWord = _word(roundData, 0);
        uint256 answerWord = _word(roundData, 1);
        uint256 updatedAt = _word(roundData, 3);
        uint256 answeredInRoundWord = _word(roundData, 4);
        if (
            roundIdWord > type(uint80).max ||
            answeredInRoundWord > type(uint80).max
        ) return (false, 0);
        uint80 roundId = uint80(roundIdWord);
        uint80 answeredInRound = uint80(answeredInRoundWord);
        int256 answer;
        assembly ("memory-safe") {
            answer := answerWord
        }
        if (
            roundId == 0 ||
            answer <= 0 ||
            answeredInRound < roundId ||
            updatedAt == 0 ||
            updatedAt > block.timestamp ||
            block.timestamp - updatedAt > ORACLE_MAX_AGE
        ) return (false, 0);

        uint8 decimals = uint8(decimalsWord);
        uint256 normalized = uint256(answer);
        if (decimals < 18) {
            (bool scaleOk, uint256 scale) = _pow10(18 - decimals);
            if (!scaleOk) return (false, 0);
            (bool multiplyOk, uint256 scaled) = _tryMultiply(
                normalized,
                scale
            );
            if (!multiplyOk) return (false, 0);
            normalized = scaled;
        } else if (decimals > 18) {
            (bool scaleOk, uint256 scale) = _pow10(decimals - 18);
            if (!scaleOk) return (false, 0);
            normalized /= scale;
        }
        return normalized == 0 ? (false, 0) : (true, normalized);
    }

    function _readAddress(
        address target,
        bytes memory data
    ) private view returns (bool, address) {
        (bool ok, bytes memory returned) = _staticCallExact(target, data, 32);
        if (!ok) return (false, address(0));
        uint256 word = uint256(bytes32(returned));
        if (word > type(uint160).max) return (false, address(0));
        return (true, address(uint160(word)));
    }

    function _word(
        bytes memory data,
        uint256 index
    ) private pure returns (uint256 value) {
        assembly ("memory-safe") {
            value := mload(add(add(data, 0x20), mul(index, 0x20)))
        }
    }

    function _staticCallExact(
        address target,
        bytes memory input,
        uint256 expectedLength
    ) private view returns (bool ok, bytes memory output) {
        assembly ("memory-safe") {
            ok := staticcall(
                gas(),
                target,
                add(input, 0x20),
                mload(input),
                0,
                0
            )
            if and(ok, eq(returndatasize(), expectedLength)) {
                output := mload(0x40)
                mstore(output, expectedLength)
                returndatacopy(add(output, 0x20), 0, expectedLength)
                mstore(
                    0x40,
                    and(
                        add(add(output, 0x20), add(expectedLength, 0x1f)),
                        not(0x1f)
                    )
                )
            }
            if iszero(and(ok, eq(returndatasize(), expectedLength))) {
                ok := 0
                output := 0x60
            }
        }
    }

    function _pow10(uint8 exponent) private pure returns (bool, uint256) {
        if (exponent > 77) return (false, 0);
        uint256 value = 1;
        for (uint256 i; i < exponent; ++i) value *= 10;
        return (true, value);
    }

    function _tryMultiply(
        uint256 a,
        uint256 b
    ) private pure returns (bool, uint256) {
        if (a == 0 || b == 0) return (true, 0);
        unchecked {
            uint256 product = a * b;
            return product / a == b ? (true, product) : (false, 0);
        }
    }

    function _fullProduct(
        uint256 a,
        uint256 b
    ) private pure returns (uint256 high, uint256 low) {
        assembly ("memory-safe") {
            let mm := mulmod(a, b, not(0))
            low := mul(a, b)
            high := sub(sub(mm, low), lt(mm, low))
        }
    }

    function _scaleFullProduct(
        uint256 high,
        uint256 low,
        uint256 multiplier
    ) private pure returns (TripleWord memory result) {
        (uint256 lowHigh, uint256 lowLow) = _fullProduct(low, multiplier);
        (uint256 highHigh, uint256 highLow) = _fullProduct(high, multiplier);
        unchecked {
            uint256 middle = highLow + lowHigh;
            uint256 carry = middle < highLow ? 1 : 0;
            result = TripleWord({
                high: highHigh + carry,
                middle: middle,
                low: lowLow
            });
        }
    }

    function _tripleGreater(
        TripleWord memory left,
        TripleWord memory right
    ) private pure returns (bool) {
        if (left.high != right.high) return left.high > right.high;
        if (left.middle != right.middle) return left.middle > right.middle;
        return left.low > right.low;
    }

    function _tryMulDiv(
        uint256 x,
        uint256 y,
        uint256 denominator
    ) private pure returns (bool ok, uint256 result) {
        if (denominator == 0) return (false, 0);
        (uint256 high, uint256 low) = _fullProduct(x, y);
        if (high == 0) return (true, low / denominator);
        if (denominator <= high) return (false, 0);

        unchecked {
            uint256 remainder;
            assembly ("memory-safe") {
                remainder := mulmod(x, y, denominator)
                high := sub(high, gt(remainder, low))
                low := sub(low, remainder)
            }

            uint256 twos = denominator & (~denominator + 1);
            assembly ("memory-safe") {
                denominator := div(denominator, twos)
                low := div(low, twos)
                twos := add(div(sub(0, twos), twos), 1)
            }
            low |= high * twos;

            uint256 inverse = (3 * denominator) ^ 2;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            result = low * inverse;
        }
        return (true, result);
    }
}
