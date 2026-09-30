// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M, IMarketReader} from "./MarketTypes.sol";
import {MarketRead as R} from "./MarketRead.sol";

abstract contract ReaderBase is IMarketReader {
    function blank(address token, M.Source calldata s) internal view returns (M.Classification memory c) {
        c.schemaVersion = M.SCHEMA; c.token = token;
        c.marketRef.chainId = block.chainid; c.marketRef.token = token; c.marketRef.source = s;
        c.marketRef.sourceRevision = keccak256(abi.encode(s));
        if (s.reader != address(this) || s.version != 1 || s.registry == address(0)) c.readStatus = M.ReadStatus.Unsupported;
    }
    function finish(M.Classification memory c, address market) internal view returns (M.Classification memory) {
        c.readStatus = M.ReadStatus.Matched;
        c.validFields |= M.IDENTITY | M.CAPABILITIES;
        c.marketRef.market = market;
        c.marketRef.stage = c.launchStage; c.marketRef.protocol = c.executionProtocol;
        c.marketRef.marketId = keccak256(abi.encode(block.chainid, c.token, c.marketRef.source.registry, market, c.pool));
        return c;
    }
    function pair(address pool, address token, address quote, address factory) internal view {
        address a = R.addressOf(pool, "token0()"); address b = R.addressOf(pool, "token1()");
        if (factory == address(0) || R.addressOf(pool, "factory()") != factory
            || !((a == token && b == quote) || (b == token && a == quote))) revert R.InvalidMarket();
    }
    function bps(uint256 n, uint256 d) internal pure returns (uint16) {
        if (d == 0) revert R.InvalidMarket();
        if (n >= d) return 10000;
        // Exact for normal protocol amounts; avoid overflow for malicious states.
        if (n > type(uint256).max / 10000) revert R.InvalidMarket();
        return uint16(n * 10000 / d);
    }
    function price(address token, M.Source calldata s) external view virtual returns (M.Info memory) {
        return this.inspect(token, address(0), s);
    }
}
