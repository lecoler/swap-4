// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "../MarketTypes.sol";
import {MarketRead as R} from "../MarketRead.sol";
import {ReaderBase} from "../ReaderBase.sol";

contract PonsV1Reader is ReaderBase {
    function probe(address token, M.Source calldata s) public view override returns (M.Classification memory c) {
        c = blank(token, s); if (c.readStatus == M.ReadStatus.Unsupported) return c;
        (bool ok, bytes memory f) = R.optional(token, abi.encodeWithSignature("launchFactory()"), 32);
        if (!ok || R.addr(f, 0) != s.registry) return c;
        bytes memory launch = R.read(s.registry, abi.encodeWithSignature("getLaunchedToken(address)", token), 416);
        if (R.word(launch, 11) == 0) return c;
        if (R.addr(launch, 0) != token || R.word(launch, 11) != 1) revert R.InvalidMarket();
        address factory = abi.decode(s.config, (address));
        address pool = R.addressOf(token, "liquidityPool()");
        c.quoteToken = R.addr(launch, 2); pair(pool, token, c.quoteToken, factory);
        if (R.number(pool, "fee()") != R.word(launch, 10)) revert R.InvalidMarket();
        bytes memory status = R.read(s.registry, abi.encodeWithSignature("graduationStatus(address)", token), 96);
        if (R.word(status, 2) > 1) revert R.InvalidMarket();
        c.launchStage = R.word(status, 2) == 1 ? M.Stage.Graduated : M.Stage.Raising;
        c.rawStatus = R.word(status, 2); c.executionProtocol = M.Protocol.V3;
        c.platformId = keccak256("pons-v1"); c.pool.protocol = M.Protocol.V3; c.pool.pool = pool; c.pool.factory = factory;
        c.canBuy = true; c.canSell = true; c.supportsRecipient = true; c.validFields |= M.MARKET;
        return finish(c, pool);
    }
    function inspect(address token, address, M.Source calldata s) external view override returns (M.Info memory info) {
        info.classification = probe(token, s);
        if (info.classification.readStatus != M.ReadStatus.Matched) return info;
        bytes memory status = R.read(s.registry, abi.encodeWithSignature("graduationStatus(address)", token), 96);
        if (R.word(status, 1) != 0) {
            info.progressBps = bps(R.word(status, 0), R.word(status, 1));
            info.progressBasis = keccak256("PAIRED_PRINCIPAL"); info.classification.validFields |= M.PROGRESS;
        }
        // Principal is not cumulative fundraising; do not publish it as raisedAmount.
    }
}
