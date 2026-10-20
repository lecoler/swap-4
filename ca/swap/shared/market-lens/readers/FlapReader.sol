// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "../MarketTypes.sol";
import {MarketRead as R} from "../MarketRead.sol";
import {ReaderBase} from "../ReaderBase.sol";

contract FlapReader is ReaderBase {
    struct Config { uint8 getterVersion; address v2Factory; address wrappedNative; }
    function state(address token, M.Source calldata s) internal view returns (bytes memory v, Config memory cfg) {
        cfg = abi.decode(s.config, (Config));
        if (cfg.getterVersion != 7 && cfg.getterVersion != 8) revert R.InvalidMarket();
        bytes memory query = abi.encodeWithSignature(cfg.getterVersion == 8 ? "getTokenV8Safe(address)" : "getTokenV7(address)", token);
        bool ok;
        (ok, v) = R.attempt(s.registry, query);
        if (!ok && keccak256(v) == keccak256(abi.encodeWithSignature("TokenNotFound(address)", token))) return (new bytes(576), cfg);
        if (!ok || v.length < (cfg.getterVersion == 8 ? 576 : 544)) revert R.ReadFailed(s.registry, bytes4(query));
        if (cfg.getterVersion == 7) {
            bytes memory normalized = new bytes(576);
            for (uint256 i; i < 18; ++i) {
                uint256 value = R.word(v, i < 13 ? i : i == 13 ? 12 : i - 1);
                assembly ("memory-safe") { mstore(add(add(normalized, 32), mul(i, 32)), value) }
            }
            v = normalized;
        }
    }
    function classify(address token, M.Source calldata s, bytes memory v, Config memory cfg) internal view returns (M.Classification memory c) {
        c = blank(token, s); if (c.readStatus == M.ReadStatus.Unsupported) return c;
        c.rawStatus = R.word(v, 0); if (c.rawStatus == 0) return c;
        uint256 tokenVersion = R.word(v, 4);
        // Brand classification is from the official token implementation version, not an address suffix.
        c.platformId = tokenVersion >= 4 && tokenVersion <= 6 ? keccak256("flap-tax") : keccak256("flap");
        c.quoteToken = R.addr(v, 9);
        if (c.rawStatus == 1 || c.rawStatus == 2) {
            c.launchStage = M.Stage.Raising; c.executionProtocol = M.Protocol.Curve;
            c.canBuy = true; c.canSell = c.rawStatus == 1; c.validFields |= M.MARKET;
        } else if (c.rawStatus == 4) {
            c.launchStage = M.Stage.Graduated;
            c.pool.pool = R.addr(v, 14); c.pool.factory = R.addressOf(c.pool.pool, "factory()");
            // Pool currencies use wrapped native, while curve currencies use native.
            if (c.quoteToken == address(0)) c.quoteToken = cfg.wrappedNative;
            if (c.pool.factory == cfg.v2Factory) {
                c.pool.protocol = M.Protocol.V2;
            } else {
                // Existing V2-only chains keep the three-word config; V3 graduation adds its factory.
                address v3Factory = s.config.length == 128 ? R.addr(s.config, 3) : address(0);
                if (v3Factory == address(0) || c.pool.factory != v3Factory) revert R.InvalidMarket();
                uint256 fee = R.number(c.pool.pool, "fee()");
                if (fee >= 1e6 || R.addr(R.read(v3Factory,
                    abi.encodeWithSignature("getPool(address,address,uint24)", token, c.quoteToken, uint24(fee)), 32), 0) != c.pool.pool) revert R.InvalidMarket();
                c.pool.protocol = M.Protocol.V3;
                c.pool.key.fee = uint24(fee);
            }
            pair(c.pool.pool, token, c.quoteToken, c.pool.factory);
            c.executionProtocol = c.pool.protocol;
            c.canBuy = true; c.canSell = true; c.supportsRecipient = true; c.validFields |= M.MARKET;
        } else c.launchStage = c.rawStatus == 3 || c.rawStatus == 5 ? M.Stage.Transition : M.Stage.Unknown;
        return finish(c, c.pool.pool == address(0) ? s.registry : c.pool.pool);
    }
    function probe(address token, M.Source calldata s) external view override returns (M.Classification memory c) {
        c = blank(token, s); if (c.readStatus == M.ReadStatus.Unsupported) return c;
        (bytes memory v, Config memory cfg) = state(token, s); return classify(token, s, v, cfg);
    }
    function inspect(address token, address, M.Source calldata s) external view override returns (M.Info memory info) {
        info.classification = blank(token, s); if (info.classification.readStatus == M.ReadStatus.Unsupported) return info;
        (bytes memory v, Config memory cfg) = state(token, s);
        info.classification = classify(token, s, v, cfg);
        if (info.classification.readStatus != M.ReadStatus.Matched) return info;
        info.buyTaxBps = R.word(v, 12); info.sellTaxBps = R.word(v, 13);
        if (info.buyTaxBps >= 10000 || info.sellTaxBps >= 10000) revert R.InvalidMarket();
        info.classification.validFields |= M.BUY_TAX | M.SELL_TAX;
        info.progressBps = bps(R.word(v, 15), 1e18); info.progressBasis = keccak256("OFFICIAL_PROGRESS_X18");
        info.classification.validFields |= M.PROGRESS;
        if (info.classification.executionProtocol != M.Protocol.Curve) return info;
        info.raisedAmount = R.word(v, 1); info.availableToken = token;
        uint256 limit = R.word(v, 8); uint256 circulation = R.word(v, 2);
        info.availableAmount = limit > circulation ? limit - circulation : 0;
        info.classification.validFields |= M.RAISED | M.AVAILABLE;
        bytes memory fees = R.read(s.registry, abi.encodeWithSignature("getFeeRate()"), 64);
        bool curveTax = R.number(s.registry, "enableTaxOnBondingCurve()") != 0;
        info.buyTaxBps = R.word(fees, 0) + (curveTax ? info.buyTaxBps : 0);
        info.sellTaxBps = R.word(fees, 1) + (curveTax ? info.sellTaxBps : 0);
        if (info.buyTaxBps >= 10000 || info.sellTaxBps >= 10000) revert R.InvalidMarket();
        if (R.word(fees, 0) == R.word(fees, 1)) {
            info.protocolFeeBps = R.word(fees, 0);
            info.classification.validFields |= M.PROTOCOL_FEE;
        }
        // No account quota is published without a versioned, verified unit/identity contract.
        info.capabilityRevision = keccak256(abi.encode(R.word(v, 0), tokenVersionOf(v), R.word(v, 11), limit));
    }
    function tokenVersionOf(bytes memory v) private pure returns (uint256) { return R.word(v, 4); }
    function price(address token, M.Source calldata s) external view override returns (M.Info memory info) {
        (bytes memory v, Config memory cfg) = state(token, s); info.classification = classify(token, s, v, cfg);
        if (info.classification.readStatus == M.ReadStatus.Matched && info.classification.executionProtocol == M.Protocol.Curve && R.word(v, 3) != 0) {
            info.quotePrice = M.Decimal(R.word(v, 3), -18); info.classification.validFields |= M.RAW_PRICE;
        }
    }
}
