// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {LegacyCandidatePools as CandidatePools} from "./LegacyCandidatePools.sol";
import {SwapTypes as T} from "../SwapTypes.sol";

/// @notice Read-only benchmark, not the production candidate ABI.
/// Discovers candidates and reads their depths in ONE EVM invocation.
/// Keeps the original graph and returns a parallel eligibility mask so the
/// benchmark does not claim to implement post-filter connectivity pruning.
contract CandidateDepthProbe is CandidatePools {
    function findCandidatesWithDepth(T.DiscoveryRequest calldata r)
        external view returns (T.Candidates memory candidates, uint256[] memory depths, uint8[] memory states)
    {
        candidates = this.findCandidates(r);
        depths = new uint256[](candidates.pools.length);
        states = new uint8[](candidates.pools.length);
        for (uint256 i; i < candidates.pools.length; ++i) {
            try this.readDepth(candidates.pools[i]) returns (uint256 d) {
                depths[i] = d;
                states[i] = eligible(candidates.pools[i], d) ? 1 : 2;
            } catch { states[i] = 3; }
        }
    }

    // 1 = eligible; 2 = known zero-depth filter; 3 = depth read failed.
    function eligible(T.Pool memory p, uint256 depth) public pure returns (bool) {
        return depth != 0 || (p.protocol == T.Protocol.V4 && p.key.hooks != address(0));
    }

    function readDepth(T.Pool calldata p) external view returns (uint256 depth) {
        address target = p.protocol == T.Protocol.V4 ? p.reader : p.pool;
        bytes memory payload = p.protocol == T.Protocol.V4
            ? abi.encodeWithSignature("getLiquidity(bytes32)", keccak256(abi.encode(p.key)))
            : p.protocol == T.Protocol.V3 ? abi.encodeWithSignature("liquidity()")
            : abi.encodeWithSignature("getReserves()");
        (bool ok, bytes memory result) = target.staticcall(payload);
        require(ok, "depth read failed");
        if (p.protocol == T.Protocol.V2) {
            (uint112 a, uint112 b,) = abi.decode(result, (uint112, uint112, uint32));
            uint256 x = uint256(a) * b;
            if (x == 0) return 0;
            depth = x;
            uint256 y = x / 2 + 1;
            while (y < depth) { depth = y; y = (x / y + y) / 2; }
        } else depth = abi.decode(result, (uint128));
    }
}

contract CandidateDepthV2Mock {
    uint112 private immutable a;
    uint112 private immutable b;
    constructor(uint112 a_, uint112 b_) { a = a_; b = b_; }
    function getReserves() external view returns (uint112, uint112, uint32) { return (a, b, 0); }
}
