// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "./MarketTypes.sol";
import {MarketRead as R} from "./MarketRead.sol";
import {PriceMath as P} from "./PriceMath.sol";
import {MarketLens} from "./MarketLens.sol";
import {PoolClassifier} from "./PoolClassifier.sol";
import {MetricPrice} from "./MetricPrice.sol";

contract TokenPriceLens {
    MarketLens public immutable marketLens;
    PoolClassifier public immutable classifier;
    struct Observation { bytes32 id; address token0; address token1; M.Decimal price0; bool valid; }
    struct OraclePrice { address token; M.Decimal price; bool valid; }
    constructor(address lens, address classifier_) {
        require(lens.code.length != 0 && classifier_.code.length != 0, "INVALID_HELPER");
        marketLens = MarketLens(lens); classifier = PoolClassifier(classifier_);
        require(address(classifier.marketLens()) == lens, "LENS_MISMATCH");
    }
    function poolId(M.Pool memory pool) public view returns (bytes32) {
        if (pool.protocol == M.Protocol.InfinityCL || pool.protocol == M.Protocol.InfinityBin)
            return keccak256(abi.encode(block.chainid,pool.manager,infinityId(pool)));
        return pool.protocol == M.Protocol.V4 ? keccak256(abi.encode(block.chainid, pool.manager, keccak256(abi.encode(pool.key))))
            : keccak256(abi.encode(block.chainid, pool.protocol, pool.factory, pool.pool));
    }
    // Metric providers use CALL (including oracle accounting). Invoke via eth_call, never a transaction.
    function getTokenPrices(M.PriceRequest[] calldata requests, M.PriceSources calldata sources) external returns (M.PriceResult[] memory results) {
        results = new M.PriceResult[](requests.length);
        uint256 count = sources.anchorsPath.length;
        for (uint256 i; i < requests.length; ++i) count += requests[i].path.length + 1;
        Observation[] memory pools = new Observation[](count); uint256 used;
        M.Classification[] memory classified = new M.Classification[](requests.length);
        bytes32 revision = keccak256(abi.encode(sources.markets));
        for (uint256 i; i < requests.length; ++i) {
            M.PriceRequest calldata req = requests[i];
            if (req.token != address(0) && req.token != sources.wrappedNative) {
                if (req.snapshot.provided) {
                    M.Snapshot calldata snap = req.snapshot;
                    if (snap.chainId == block.chainid && snap.lens == address(marketLens) && snap.sourcesRevision == revision
                        && snap.classification.token == req.token && snap.classification.schemaVersion == M.SCHEMA
                        && (snap.classification.validFields & M.IDENTITY) != 0
                        && (snap.classification.readStatus == M.ReadStatus.Matched || snap.classification.readStatus == M.ReadStatus.NotMatched)) classified[i] = snap.classification;
                    else { classified[i].readStatus = M.ReadStatus.ReadFailed; }
                } else {
                    bool duplicate;
                    for (uint256 j; j < i; ++j) if (requests[j].token == req.token) { classified[i] = classified[j]; duplicate = true; break; }
                    if (!duplicate) {
                        M.Request memory r; r.token = req.token; r.hints = new M.Hint[](0);
                        classified[i] = marketLens.classify(r, sources.markets);
                    }
                }
            }
            for (uint256 j; j < req.path.length; ++j) used = addPool(pools, used, req.path[j], sources.nativeDecimals);
            if (classified[i].readStatus == M.ReadStatus.Matched && classified[i].executionProtocol != M.Protocol.Curve
                && (classified[i].validFields & M.MARKET) != 0) used = addPool(pools, used, classified[i].pool, sources.nativeDecimals);
        }
        for (uint256 i; i < sources.anchorsPath.length; ++i) used = addPool(pools, used, sources.anchorsPath[i], sources.nativeDecimals);
        OraclePrice[] memory oracles = new OraclePrice[](sources.anchors.length);
        for (uint256 i; i < oracles.length; ++i) {
            oracles[i].token = sources.anchors[i].token;
            bool duplicate;
            for (uint256 j; j < i; ++j) if (keccak256(abi.encode(sources.anchors[i])) == keccak256(abi.encode(sources.anchors[j]))) {
                oracles[i] = oracles[j]; duplicate = true; break;
            }
            if (!duplicate) try this.readOracle{gas: 300000}(sources.anchors[i]) returns (M.Decimal memory value) { oracles[i].price = value; oracles[i].valid = true; } catch {}
        }
        for (uint256 i; i < requests.length; ++i) {
            bool duplicate;
            for (uint256 j; j < i; ++j) if (keccak256(abi.encode(requests[i])) == keccak256(abi.encode(requests[j]))) { results[i] = results[j]; duplicate = true; break; }
            if (duplicate) continue;
            try this.resolve{gas: 2000000}(requests[i], classified[i], sources, pools, used, oracles) returns (M.PriceResult memory result) { results[i] = result; }
            catch { results[i].token = requests[i].token; results[i].status = M.PriceStatus.ReadFailed; }
        }
    }
    function addPool(Observation[] memory values, uint256 used, M.Pool memory pool, uint8 nativeDecimals) private returns (uint256) {
        bytes32 id = poolId(pool);
        for (uint256 i; i < used; ++i) if (values[i].id == id) return used;
        values[used].id = id;
        try this.observePool{gas: 600000}(pool, nativeDecimals) returns (Observation memory p) { values[used] = p; } catch {}
        return used + 1;
    }
    function observePool(M.Pool calldata pool, uint8 nativeDecimals) external returns (Observation memory p) {
        if (pool.protocol == M.Protocol.Metric) {
            p.id = poolId(pool);
            (p.token0, p.token1, p.price0) = MetricPrice.read(pool.factory, pool.pool);
            p.valid = true;
            return p;
        }
        return observePoolState(pool, nativeDecimals, false);
    }
    function observePoolState(M.Pool memory pool, uint8 nativeDecimals, bool fundraising) private view returns (Observation memory p) {
        p.id = poolId(pool);
        uint160 sqrt;
        if (pool.protocol == M.Protocol.V2 || pool.protocol == M.Protocol.V3) {
            require(pool.factory != address(0) && R.addressOf(pool.pool, "factory()") == pool.factory, "POOL_SOURCE");
            p.token0 = R.addressOf(pool.pool, "token0()"); p.token1 = R.addressOf(pool.pool, "token1()");
            if (pool.protocol == M.Protocol.V2) {
                require(R.addr(R.read(pool.factory, abi.encodeWithSignature("getPair(address,address)", p.token0, p.token1), 32), 0) == pool.pool, "POOL_IDENTITY");
                bytes memory v = R.read(pool.pool, abi.encodeWithSignature("getReserves()"), 96);
                p.price0 = P.ratio(R.word(v, 1), R.word(v, 0), int32(uint32(R.decimals(p.token0, nativeDecimals))) - int32(uint32(R.decimals(p.token1, nativeDecimals))));
            } else {
                if (!fundraising) require(R.number(pool.pool, "liquidity()") != 0, "ZERO_LIQUIDITY");
                sqrt = _v3Price(pool, p.token0, p.token1);
            }
        } else if (pool.protocol == M.Protocol.V4) {
            p.token0 = pool.key.currency0; p.token1 = pool.key.currency1;
            bytes32 id = keccak256(abi.encode(pool.key));
            // Bind identity and state directly to the Manager; no trust in an arbitrary StateView.
            bytes32 slot = keccak256(abi.encode(id, uint256(6)));
            uint256 raw = R.word(R.read(pool.manager, abi.encodeWithSignature("extsload(bytes32)", slot), 32), 0);
            uint256 liquidity = R.word(R.read(pool.manager, abi.encodeWithSignature("extsload(bytes32)", bytes32(uint256(slot) + 3)), 32), 0);
            require(fundraising || uint128(liquidity) != 0, "ZERO_LIQUIDITY"); sqrt = uint160(raw);
        } else if (pool.protocol == M.Protocol.InfinityCL || pool.protocol == M.Protocol.InfinityBin) {
            bytes32 id=infinityId(pool);
            bytes memory identity=R.read(pool.manager,abi.encodeWithSignature("poolIdToPoolKey(bytes32)",id),192);
            require(keccak256(identity)==id,"POOL_IDENTITY");
            p.token0=pool.key.currency0; p.token1=pool.key.currency1;
            bytes memory state=R.read(pool.manager,abi.encodeWithSignature("getSlot0(bytes32)",id),pool.protocol==M.Protocol.InfinityCL?128:96);
            uint256 raw=R.word(state,0);
            if(pool.protocol==M.Protocol.InfinityCL){
                require(raw<=type(uint160).max,"INVALID_PRICE");sqrt=uint160(raw);
                require(fundraising||R.word(R.read(pool.manager,abi.encodeWithSignature("getLiquidity(bytes32)",id),32),0)!=0,"ZERO_LIQUIDITY");
            } else {
                uint256 step=(uint256(pool.parameters)>>16)&0xffff;
                require(raw!=0&&raw<=type(uint24).max&&step!=0,"INVALID_PRICE");
                int256 exponent=int256(raw)-8388608;
                uint256 n=uint256(exponent<0?-exponent:exponent);
                M.Decimal memory base=P.ratio(10000+step,10000,0);p.price0=M.Decimal(1,0);
                while(n!=0){if(n&1!=0)p.price0=P.multiply(p.price0,base);n>>=1;if(n!=0)base=P.multiply(base,base);}
                if(exponent<0)p.price0=P.inverse(p.price0);
                p.price0.exponent10+=int32(uint32(R.decimals(p.token0,nativeDecimals)))-int32(uint32(R.decimals(p.token1,nativeDecimals)));
            }
        } else revert R.InvalidMarket();
        require(p.token0 < p.token1, "INVALID_PAIR");
        if (pool.protocol != M.Protocol.V2 && pool.protocol != M.Protocol.InfinityBin) p.price0 = P.sqrtPrice(sqrt, true, R.decimals(p.token0, nativeDecimals), R.decimals(p.token1, nativeDecimals));
        p.valid = true;
    }
    function _v3Price(M.Pool memory pool,address token0,address token1) internal view virtual returns(uint160) {
        uint256 fee = R.number(pool.pool, "fee()"); require(fee <= type(uint24).max, "POOL_FEE");
        require(R.addr(R.read(pool.factory, abi.encodeWithSignature("getPool(address,address,uint24)", token0, token1, uint24(fee)), 32), 0) == pool.pool, "POOL_IDENTITY");
        uint256 raw = R.word(R.read(pool.pool, abi.encodeWithSignature("slot0()"), 224), 0);
        require(raw <= type(uint160).max, "INVALID_PRICE"); return uint160(raw);
    }
    function infinityId(M.Pool memory pool) private pure returns(bytes32){
        return keccak256(abi.encode(pool.key.currency0,pool.key.currency1,pool.key.hooks,pool.manager,pool.key.fee,pool.parameters));
    }
    function readOracle(M.Anchor calldata a) external view virtual returns (M.Decimal memory) {
        bytes memory data = R.read(a.oracle, abi.encodeWithSignature("latestRoundData()"), 160);
        uint256 round = R.word(data, 0); int256 answer = int256(R.word(data, 1)); uint256 updated = R.word(data, 3);
        require(answer > 0 && round != 0 && R.word(data, 4) >= round && updated != 0 && updated <= block.timestamp
            && a.maxAge != 0 && block.timestamp - updated <= a.maxAge, "INVALID_ORACLE");
        return P.normalize(uint256(answer), -int32(uint32(R.decimals(a.oracle, 0))));
    }
    function resolve(M.PriceRequest calldata request, M.Classification calldata c, M.PriceSources calldata s,
        Observation[] calldata pools, uint256 used, OraclePrice[] calldata oracles) external view returns (M.PriceResult memory result)
    {
        result.token = request.token; result.status = M.PriceStatus.NoPriceSource;
        if (c.readStatus == M.ReadStatus.ReadFailed || c.readStatus == M.ReadStatus.Conflict || c.readStatus == M.ReadStatus.Unsupported) { result.status = M.PriceStatus.ReadFailed; return result; }
        address here = request.token; M.Decimal memory cumulative = M.Decimal(1, 0);
        result.poolIds = new bytes32[](request.path.length + s.anchorsPath.length + 1); uint256 n;
        if (c.readStatus == M.ReadStatus.Matched && c.executionProtocol == M.Protocol.Curve) {
            M.Info memory info = marketLens.readPrice(c.marketRef);
            if (info.classification.readStatus != M.ReadStatus.Matched) { result.status = M.PriceStatus.ReadFailed; return result; }
            if (info.classification.launchStage != c.launchStage || info.classification.marketRef.marketId != c.marketRef.marketId) { result.status = M.PriceStatus.StageChanged; return result; }
            if ((info.classification.validFields & M.RAW_PRICE) == 0) return result;
            cumulative = info.quotePrice.mantissa == 0 ? P.ratio(info.raisedAmount, info.availableAmount,
                int32(uint32(R.decimals(here, s.nativeDecimals))) - int32(uint32(R.decimals(c.quoteToken, s.nativeDecimals)))) : info.quotePrice;
            here = c.quoteToken; result.quoteToken = here; result.quotePrice = cumulative; result.quoteValid = true;
        }
        for (uint256 i; i < request.path.length; ++i) {
            (here, cumulative) = requestStep(request.path[i], here, cumulative, c, s, pools, used);
            result.poolIds[n++] = poolId(request.path[i]);
            if (!result.quoteValid) { result.quoteToken = here; result.quotePrice = cumulative; result.quoteValid = true; }
        }
        if (!result.quoteValid && c.readStatus == M.ReadStatus.Matched && (c.validFields & M.MARKET) != 0 && c.executionProtocol != M.Protocol.Curve) {
            (here, cumulative) = requestStep(c.pool, here, cumulative, c, s, pools, used); result.poolIds[n++] = poolId(c.pool);
            result.quoteToken = here; result.quotePrice = cumulative; result.quoteValid = true;
        }
        address[] memory visited = new address[](s.anchorsPath.length + 1);
        for (uint256 hop; hop <= s.anchorsPath.length; ++hop) {
            address normalized = here == address(0) ? s.wrappedNative : here;
            for (uint256 i; i < oracles.length; ++i) if (oracles[i].valid && (oracles[i].token == normalized || (oracles[i].token == address(0) && here == s.wrappedNative))) {
                result.usdPrice = P.multiply(cumulative, oracles[i].price); result.usdValid = true; result.status = M.PriceStatus.Ready;
                if (!result.quoteValid) { result.quoteToken = here; result.quotePrice = M.Decimal(1, 0); result.quoteValid = true; }
                return trim(result, n);
            }
            visited[hop] = normalized; bool advanced;
            for (uint256 i; i < s.anchorsPath.length; ++i) {
                bytes32 id = poolId(s.anchorsPath[i]);
                for (uint256 j; j < used; ++j) if (pools[j].id == id && pools[j].valid) {
                    Observation calldata p = pools[j]; address from = here;
                    if (from != p.token0 && from != p.token1 && normalized == s.wrappedNative) from = here == address(0) ? s.wrappedNative : address(0);
                    if (from != p.token0 && from != p.token1) continue;
                    address next = from == p.token0 ? p.token1 : p.token0;
                    bool seen; for (uint256 k; k <= hop; ++k) if (visited[k] == (next == address(0) ? s.wrappedNative : next)) seen = true;
                    if (seen) continue;
                    (here, cumulative) = step(s.anchorsPath[i], from, cumulative, pools, used); result.poolIds[n++] = id;
                    if (!result.quoteValid) { result.quoteToken = here; result.quotePrice = cumulative; result.quoteValid = true; }
                    advanced = true; break;
                }
                if (advanced) break;
            }
            if (!advanced) break;
        }
        result.status = result.quoteValid ? M.PriceStatus.NoUsdAnchor : M.PriceStatus.NoPriceSource; return trim(result, n);
    }
    function trim(M.PriceResult memory value, uint256 n) private pure returns (M.PriceResult memory) {
        bytes32[] memory ids = value.poolIds; assembly ("memory-safe") { mstore(ids, n) } return value;
    }
    function requestStep(M.Pool memory pool, address token, M.Decimal memory cumulative, M.Classification calldata c,
        M.PriceSources calldata s, Observation[] calldata values, uint256 used) private view returns (address next, M.Decimal memory price)
    {
        bytes32 id = poolId(pool);
        for (uint256 i; i < used; ++i) if (values[i].id == id && values[i].valid) return step(pool, token, cumulative, values, used);
        // A launch pool can sit at a range boundary with L=0. Only the currently verified
        // fundraising market may use its initialized spot price; never relax ordinary pools.
        require(c.readStatus == M.ReadStatus.Matched && c.launchStage == M.Stage.Raising && (c.validFields & M.MARKET) != 0
            && (c.executionProtocol == M.Protocol.V3 || c.executionProtocol == M.Protocol.V4) && poolId(c.pool) == id, "NO_PRICE_SOURCE");
        bool configured;
        for (uint256 i; i < s.markets.length; ++i) if (keccak256(abi.encode(s.markets[i])) == keccak256(abi.encode(c.marketRef.source))) configured = true;
        require(configured, "MARKET_SOURCE");
        M.Classification memory fresh = marketLens.probeSource{gas: 600000}(c.token, c.marketRef.source);
        require(fresh.readStatus == M.ReadStatus.Matched && fresh.launchStage == M.Stage.Raising
            && (fresh.validFields & M.MARKET) != 0 && fresh.executionProtocol == c.executionProtocol
            && fresh.marketRef.marketId == c.marketRef.marketId && poolId(fresh.pool) == id, "MARKET_CHANGED");
        Observation memory p = observePoolState(fresh.pool, s.nativeDecimals, true);
        require((p.token0 == fresh.token && p.token1 == fresh.quoteToken) || (p.token1 == fresh.token && p.token0 == fresh.quoteToken), "MARKET_PAIR");
        require(token == p.token0 || token == p.token1, "PRICE_PATH");
        return (token == p.token0 ? p.token1 : p.token0, P.multiply(cumulative, token == p.token0 ? p.price0 : P.inverse(p.price0)));
    }
    function step(M.Pool memory pool, address token, M.Decimal memory cumulative, Observation[] calldata values, uint256 used)
        private view returns (address next, M.Decimal memory price)
    {
        bytes32 id = poolId(pool);
        for (uint256 i; i < used; ++i) if (values[i].id == id && values[i].valid) {
            Observation calldata p = values[i]; require(token == p.token0 || token == p.token1, "PRICE_PATH");
            return (token == p.token0 ? p.token1 : p.token0, P.multiply(cumulative, token == p.token0 ? p.price0 : P.inverse(p.price0)));
        }
        revert R.InvalidMarket();
    }
}
