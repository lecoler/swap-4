// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M, IMarketReader} from "./MarketTypes.sol";

contract MarketLens {
    function classify(M.Request calldata request, M.Source[] calldata sources) public view returns (M.Classification memory result) {
        result.schemaVersion = M.SCHEMA; result.token = request.token;
        // Native currency cannot be a launchpad-issued token. Some official
        // helpers return default platform metadata for the zero address.
        if (request.token == address(0)) { result.validFields = M.IDENTITY; return result; }
        bool failed; bool unsupported;
        for (uint256 i; i < sources.length; ++i) {
            try this.probeSource{gas: 600000}(request.token, sources[i]) returns (M.Classification memory c) {
                if (c.readStatus == M.ReadStatus.ReadFailed) failed = true;
                if (c.readStatus == M.ReadStatus.Unsupported) unsupported = true;
                if (c.readStatus != M.ReadStatus.Matched) continue;
                if (result.readStatus == M.ReadStatus.Matched && (result.marketRef.marketId != c.marketRef.marketId || result.platformId != c.platformId)) {
                    result.readStatus = M.ReadStatus.Conflict; result.validFields = 0; result.diagnostics = keccak256("SOURCE_CONFLICT"); return result;
                }
                result = c;
            } catch { failed = true; }
        }
        if (result.readStatus != M.ReadStatus.Matched) {
            if (failed) result.readStatus = M.ReadStatus.ReadFailed;
            else if (unsupported) result.readStatus = M.ReadStatus.Unsupported;
            else result.validFields = M.IDENTITY; // Valid not-matched is distinct from a failed lookup.
        }
        if (failed) result.diagnostics = keccak256("SOURCE_READ_FAILED");
    }
    function probeSource(address token, M.Source calldata s) external view returns (M.Classification memory c) {
        c = IMarketReader(s.reader).probe(token, s);
        require(c.schemaVersion == M.SCHEMA && c.token == token, "INVALID_READER_RESULT");
        if (c.readStatus == M.ReadStatus.Matched) {
            require(c.marketRef.chainId == block.chainid && c.marketRef.token == token
                && c.marketRef.sourceRevision == keccak256(abi.encode(s))
                && keccak256(abi.encode(c.marketRef.source)) == keccak256(abi.encode(s)), "INVALID_MARKET_REF");
        }
    }
    function inspectTokens(M.Request[] calldata requests, address account, M.Source[] calldata sources) external view returns (M.Info[] memory results) {
        results = new M.Info[](requests.length);
        for (uint256 i; i < requests.length; ++i) {
            M.Classification memory c = classify(requests[i], sources);
            if (c.readStatus == M.ReadStatus.Matched) results[i] = inspectSafe(c.marketRef, account, false);
            else results[i].classification = c;
        }
    }
    function refreshMarkets(M.Ref[] calldata markets, address account) external view returns (M.Info[] memory results) {
        results = new M.Info[](markets.length);
        for (uint256 i; i < markets.length; ++i) results[i] = inspectSafe(markets[i], account, false);
    }
    function readPrice(M.Ref calldata market) external view returns (M.Info memory) { return inspectSafe(market, address(0), true); }
    function inspectSafe(M.Ref memory market, address account, bool priceOnly) private view returns (M.Info memory info) {
        try this.inspectSource{gas: 1200000}(market, account, priceOnly) returns (M.Info memory value) { return value; }
        catch {
            info.classification.token = market.token; info.classification.schemaVersion = M.SCHEMA;
            info.classification.readStatus = M.ReadStatus.ReadFailed; info.classification.diagnostics = keccak256("MARKET_READ_FAILED");
        }
    }
    function inspectSource(M.Ref calldata market, address account, bool priceOnly) external view returns (M.Info memory info) {
        require(market.chainId == block.chainid && market.sourceRevision == keccak256(abi.encode(market.source)), "INVALID_MARKET_REF");
        info = priceOnly ? IMarketReader(market.source.reader).price(market.token, market.source)
            : IMarketReader(market.source.reader).inspect(market.token, account, market.source);
        require(info.classification.schemaVersion == M.SCHEMA && info.classification.token == market.token, "INVALID_READER_RESULT");
        if (info.classification.readStatus == M.ReadStatus.Matched) {
            M.Ref memory fresh = info.classification.marketRef;
            require(fresh.chainId == block.chainid && fresh.token == market.token
                && fresh.sourceRevision == market.sourceRevision
                && keccak256(abi.encode(fresh.source)) == keccak256(abi.encode(market.source)), "INVALID_MARKET_REF");
        }
        // Refresh returns the current verified market; callers invalidate execution if its identity/stage changed.
    }
}
