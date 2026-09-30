// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "../MarketTypes.sol";
import {MarketRead as R} from "../MarketRead.sol";
import {ReaderBase} from "../ReaderBase.sol";

contract DopplerReader is ReaderBase {
    struct Config { address initializer; address businessHook; bytes32 platformId; address manager; address stateView; }
    function probe(address token, M.Source calldata s) public view override returns (M.Classification memory c) {
        c = blank(token, s); if (c.readStatus == M.ReadStatus.Unsupported) return c;
        Config memory cfg = abi.decode(s.config, (Config));
        bytes memory asset = R.read(s.registry, abi.encodeWithSignature("getAssetData(address)", token), 320);
        if (R.addr(asset, 4) != cfg.initializer || cfg.initializer == address(0)) return c;
        bytes memory data = R.read(cfg.initializer, abi.encodeWithSignature("getState(address)", token), 352);
        (address numeraire,, address hook,, uint8 status, M.PoolKey memory key,) =
            abi.decode(data, (address, uint256, address, bytes, uint8, M.PoolKey, int24));
        if (hook != cfg.businessHook || cfg.businessHook == address(0)) return c;
        if (numeraire != R.addr(asset, 0) || key.currency0 >= key.currency1
            || !((key.currency0 == token && key.currency1 == numeraire) || (key.currency1 == token && key.currency0 == numeraire))) revert R.InvalidMarket();
        uint256 flags = R.word(R.read(cfg.initializer, abi.encodeWithSignature("isDopplerHookEnabled(address)", hook), 32), 0);
        c.rawStatus = status; c.quoteToken = numeraire; c.platformId = cfg.platformId;
        c.pool.protocol = M.Protocol.V4; c.pool.key = key; c.pool.manager = cfg.manager; c.pool.stateView = cfg.stateView;
        c.executionProtocol = M.Protocol.V4; c.supportsRecipient = true;
        if (status == 1 || status == 2) {
            c.launchStage = status == 2 && (flags & 4) == 0 ? M.Stage.Live : M.Stage.Raising;
            c.canBuy = (flags & 2) != 0; c.canSell = c.canBuy; c.validFields |= M.MARKET;
        } else if (status == 3 || status == 4) c.launchStage = M.Stage.Transition;
        else c.launchStage = M.Stage.Unknown;
        return finish(c, cfg.initializer);
    }
    function inspect(address token, address, M.Source calldata s) external view override returns (M.Info memory info) {
        info.classification = probe(token, s);
        // No protocol-defined fundraising progress for the verified locked markets.
    }
}
