// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "./MarketTypes.sol";
import {MarketLens} from "./MarketLens.sol";

contract PoolClassifier {
    MarketLens public immutable marketLens;
    constructor(address lens) { require(lens.code.length != 0, "INVALID_LENS"); marketLens = MarketLens(lens); }
    function classifyTokens(M.Request[] calldata requests, M.Source[] calldata sources) external view returns (M.Classification[] memory results) {
        results = new M.Classification[](requests.length);
        for (uint256 i; i < requests.length; ++i) {
            bool found;
            for (uint256 j; j < i; ++j) if (requests[i].token == requests[j].token) { results[i] = results[j]; found = true; break; }
            if (!found) results[i] = marketLens.classify(requests[i], sources);
        }
    }
}
