// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {CandidatePools} from "../robinhood/CandidatePools.sol";

/// @notice PGP pairs use CREATE with constructor arguments, not the V2 CREATE2 formula.
contract CandidatePoolsPgp is CandidatePools {
    struct Pair { address token0; address token1; }
    struct PairSnapshot { address pool; Snapshot snapshot; }

    function readV2Pairs(address factory, Pair[] calldata pairs, uint256 cursor)
        external view returns (PairSnapshot[] memory values, uint256 nextCursor)
    {
        if (cursor > pairs.length) revert InvalidSnapshotCursor();
        uint256 capacity = gasleft() / 10_000;
        if (capacity > pairs.length - cursor) capacity = pairs.length - cursor;
        values = new PairSnapshot[](capacity);
        uint256 reserve = 100_000 + capacity * 1500;
        uint256 count;
        while (cursor < pairs.length && count < capacity && gasleft() > reserve + 130_000) {
            Pair calldata pair = pairs[cursor];
            bytes memory payload = abi.encodeWithSignature("getPair(address,address)", pair.token0, pair.token1);
            bool ok; uint256 raw; uint256 size;
            assembly ("memory-safe") {
                let ptr := mload(0x40)
                ok := staticcall(40000,factory,add(payload,32),mload(payload),ptr,32)
                size := returndatasize() raw := mload(ptr)
            }
            if (!ok || size < 32 || raw > type(uint160).max) values[count].snapshot.state = 3;
            else {
                address pool = address(uint160(raw));
                values[count].pool = pool;
                if (pool.code.length != 0) {
                    (bool valid, uint256 a, uint256 b) = _readWords(pool, 0x0902f1ac, 96);
                    if (!valid || a > type(uint112).max || b > type(uint112).max) values[count].snapshot.state = 3;
                    else {
                        uint256 depth = _sqrtDepth(a*b);
                        values[count].snapshot = Snapshot(depth, depth == 0 ? 2 : 1, a | (b << 112));
                    }
                }
            }
            ++cursor; ++count;
        }
        assembly ("memory-safe") { mstore(values,count) }
        return (values,cursor);
    }
}
