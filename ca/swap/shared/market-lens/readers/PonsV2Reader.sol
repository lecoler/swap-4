// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "../MarketTypes.sol";
import {MarketRead as R} from "../MarketRead.sol";
import {ReaderBase} from "../ReaderBase.sol";

contract PonsV2Reader is ReaderBase {
    function probe(address token, M.Source calldata s) public view override returns (M.Classification memory c) {
        c = blank(token, s); if (c.readStatus == M.ReadStatus.Unsupported) return c;
        (bool ok, bytes memory f) = R.optional(token, abi.encodeWithSignature("launchFactory()"), 32);
        if (!ok || R.addr(f, 0) != s.registry) return c;
        bytes memory l = R.read(s.registry, abi.encodeWithSignature("getLaunchedToken(address)", token), 480);
        if (R.word(l, 14) == 0) return c;
        address curve = R.addr(l, 1);
        if (R.word(l, 14) != 1 || R.addr(l, 0) != token || curve == address(0)
            || R.addressOf(token, "curve()") != curve || R.addressOf(curve, "token()") != token
            || R.addressOf(curve, "factory()") != s.registry) revert R.InvalidMarket();
        c.quoteToken = R.addr(l, 4);
        if (R.addressOf(curve, "pairToken()") != c.quoteToken) revert R.InvalidMarket();
        c.rawStatus = R.word(l, 10); c.platformId = keccak256("pons-v2"); c.supportsRecipient = true;
        if (c.rawStatus == 0) {
            c.launchStage = M.Stage.Raising; c.executionProtocol = M.Protocol.Curve;
            if (R.number(curve, "graduated()") != 0 || R.number(curve, "readyToGraduate()") != 0) c.launchStage = M.Stage.Transition;
            else { c.canBuy = true; c.canSell = true; }
            c.validFields |= M.MARKET;
        } else if (c.rawStatus == 2) {
            c.launchStage = M.Stage.Graduated; c.executionProtocol = M.Protocol.V4;
            (c.pool.manager, c.pool.stateView) = abi.decode(s.config, (address, address));
            c.pool.protocol = M.Protocol.V4;
            require(R.word(l, 6) <= type(uint24).max && int256(R.word(l, 7)) > 0
                && int256(R.word(l, 7)) <= type(int24).max, "POOL_PARAMETERS");
            c.pool.key = M.PoolKey(token < c.quoteToken ? token : c.quoteToken, token < c.quoteToken ? c.quoteToken : token,
                uint24(R.word(l, 6)), int24(int256(R.word(l, 7))), R.addressOf(s.registry, "memeHook()"));
            c.canBuy = true; c.canSell = true; c.validFields |= M.MARKET;
        } else c.launchStage = c.rawStatus == 1 || c.rawStatus == 3 ? M.Stage.Transition : M.Stage.Unknown;
        return finish(c, curve);
    }
    function inspect(address token, address, M.Source calldata s) external view override returns (M.Info memory info) {
        info.classification = probe(token, s);
        M.Classification memory c = info.classification;
        if (c.readStatus != M.ReadStatus.Matched || c.executionProtocol != M.Protocol.Curve) return info;
        address curve = c.marketRef.market;
        info.raisedAmount = R.number(curve, "realQuoteReserve()"); info.targetRaisedAmount = R.number(curve, "graduationThreshold()");
        info.availableAmount = R.number(curve, "sellableTokens()"); info.availableToken = token;
        info.protocolFeeBps = R.number(curve, "feeBps()"); info.creatorFeeBps = R.number(curve, "creatorTaxBps()");
        if (info.protocolFeeBps + info.creatorFeeBps >= 10000) revert R.InvalidMarket();
        info.buyTaxBps = info.sellTaxBps = info.protocolFeeBps + info.creatorFeeBps;
        info.classification.validFields |= M.RAISED | M.TARGET | M.AVAILABLE | M.BUY_TAX | M.SELL_TAX | M.PROTOCOL_FEE | M.CREATOR_FEE;
        if (info.targetRaisedAmount != 0) {
            info.progressBps = bps(info.raisedAmount, info.targetRaisedAmount); info.progressBasis = keccak256("REAL_QUOTE_RESERVE");
            info.classification.validFields |= M.PROGRESS;
        }
    }
    function price(address token, M.Source calldata s) external view override returns (M.Info memory info) {
        info.classification = probe(token, s);
        if (info.classification.readStatus != M.ReadStatus.Matched || info.classification.launchStage != M.Stage.Raising) return info;
        bytes memory reserves = R.read(info.classification.marketRef.market, abi.encodeWithSignature("getReserves()"), 64);
        uint256 q = R.word(reserves, 0); uint256 t = R.word(reserves, 1);
        if (q == 0 || t == 0) return info;
        // Decimal conversion is performed by TokenPriceLens, keeping Reader observations in raw units.
        info.raisedAmount = q; info.availableAmount = t; info.classification.validFields |= M.RAW_PRICE;
    }
}
