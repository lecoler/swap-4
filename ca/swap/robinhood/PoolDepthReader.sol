// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @notice Ordered, read-only batches. No discovery, deduplication or route policy.
abstract contract PoolDepthReader {
    /// @dev Indicative routing inputs only; quotes still execute the protocol.
    struct Snapshot {
        uint256 depth;
        uint8 state;
        // V2: reserve0 | reserve1 << 112. V3: price | uint24(tick) << 160. V4: raw slot0.
        uint256 data;
    }

    function readV2Snapshots(address[] calldata pools) external view returns (Snapshot[] memory values) {
        values = new Snapshot[](pools.length);
        for (uint256 i; i < pools.length; ++i) {
            if (pools[i].code.length == 0) continue;
            (bool ok, uint256 a, uint256 b) = _readWords(pools[i], 0x0902f1ac, 96);
            if (!ok || a > type(uint112).max || b > type(uint112).max) { values[i].state = 3; continue; }
            values[i].data = a | (b << 112);
            values[i].depth = _sqrtDepth(a*b); values[i].state = values[i].depth == 0 ? 2 : 1;
        }
    }

    function readV3Snapshots(address[] calldata pools) external view returns (Snapshot[] memory values) {
        values = new Snapshot[](pools.length);
        for (uint256 i; i < pools.length; ++i) {
            if (pools[i].code.length == 0) continue;
            (bool ok, uint256 price, uint256 tick) = _readWords(pools[i], 0x3850c7bd, 224);
            if (!ok || price > type(uint160).max || int256(tick) != int256(int24(uint24(tick)))) { values[i].state = 3; continue; }
            if (price == 0) continue;
            (bool valid, uint256 depth,) = _readWords(pools[i], 0x1a686502, 32);
            if (!valid || depth > type(uint128).max) { values[i].state = 3; continue; }
            values[i].depth = depth; values[i].state = depth == 0 ? 2 : 1;
            values[i].data = price | (uint256(uint24(tick)) << 160);
        }
    }

    function readV4Snapshots(address manager, bytes32[] calldata poolIds) external view returns (Snapshot[] memory values) {
        uint256 n = poolIds.length;
        values = new Snapshot[](n);
        if (n == 0) return values;
        bytes memory payload = new bytes(68 + n*64);
        bytes memory result = new bytes(64 + n*64);
        uint256 selector = uint32(bytes4(keccak256("extsload(bytes32[])")));
        assembly ("memory-safe") {
            mstore(add(payload,32),shl(224,selector))
            mstore(add(payload,36),32) mstore(add(payload,68),mul(n,2))
        }
        for (uint256 i; i < n; ++i) {
            bytes32 id = poolIds[i];
            assembly ("memory-safe") {
                let scratch := mload(0x40)
                mstore(scratch,id) mstore(add(scratch,32),6)
                let slot := keccak256(scratch,64)
                let dest := add(add(payload,100),mul(i,64))
                mstore(dest,slot) mstore(add(dest,32),add(slot,3))
            }
        }
        bool ok; uint256 size; uint256 offset; uint256 length;
        uint256 budget = 50_000 + n*10_000;
        assembly ("memory-safe") {
            ok := staticcall(budget,manager,add(payload,32),mload(payload),add(result,32),mload(result))
            size := returndatasize() offset := mload(add(result,32)) length := mload(add(result,64))
        }
        if (!ok || size < 64+n*64 || offset != 32 || length != n*2) {
            for (uint256 i; i < n; ++i) values[i].state = 3;
            return values;
        }
        for (uint256 i; i < n; ++i) {
            uint256 slot0; uint256 depth;
            assembly ("memory-safe") {
                let ptr := add(add(result,96),mul(i,64))
                slot0 := mload(ptr) depth := and(mload(add(ptr,32)),0xffffffffffffffffffffffffffffffff)
            }
            uint160 price = uint160(slot0);
            if (price == 0) continue;
            values[i] = Snapshot(depth, depth == 0 ? 2 : 1, slot0);
        }
    }

    // States: 0 absent/uninitialized, 1 positive depth, 2 initialized zero depth,
    // 3 unreadable. A failed item never becomes a zero-depth success.
    function readV2Depths(address[] calldata pools) external view returns (uint256[] memory depths, uint8[] memory states) {
        depths = new uint256[](pools.length); states = new uint8[](pools.length);
        for (uint256 i; i < pools.length; ++i) {
            if (pools[i].code.length == 0) continue;
            (bool ok, uint256 a, uint256 b) = _readWords(pools[i], 0x0902f1ac, 96);
            if (!ok || a > type(uint112).max || b > type(uint112).max) { states[i] = 3; continue; }
            depths[i] = _sqrtDepth(a*b); states[i] = depths[i] == 0 ? 2 : 1;
        }
    }

    function readV3Depths(address[] calldata pools) external view returns (uint256[] memory depths, uint8[] memory states) {
        depths = new uint256[](pools.length); states = new uint8[](pools.length);
        for (uint256 i; i < pools.length; ++i) {
            if (pools[i].code.length == 0) continue;
            (bool ok, uint256 price,) = _readWords(pools[i], 0x3850c7bd, 224);
            if (!ok || price > type(uint160).max) { states[i] = 3; continue; }
            if (price == 0) continue;
            (bool valid, uint256 depth,) = _readWords(pools[i], 0x1a686502, 32);
            if (!valid || depth > type(uint128).max) { states[i] = 3; continue; }
            depths[i] = depth; states[i] = depth == 0 ? 2 : 1;
        }
    }

    /// @dev Standard Uniswap V4 layout: pools mapping slot 6, liquidity offset 3.
    /// PoolIds are provided by the caller; PoolKeys are not enumerated on chain.
    function readV4Depths(address manager, bytes32[] calldata poolIds)
        external view returns (uint256[] memory depths, uint8[] memory states)
    {
        uint256 n = poolIds.length;
        depths = new uint256[](n); states = new uint8[](n);
        if (n == 0) return (depths, states);
        bytes memory payload = new bytes(68 + n*64);
        bytes memory result = new bytes(64 + n*64);
        uint256 selector = uint32(bytes4(keccak256("extsload(bytes32[])")));
        assembly ("memory-safe") {
            mstore(add(payload,32),shl(224,selector))
            mstore(add(payload,36),32) mstore(add(payload,68),mul(n,2))
        }
        for (uint256 i; i < n; ++i) {
            bytes32 id = poolIds[i];
            assembly ("memory-safe") {
                let scratch := mload(0x40)
                mstore(scratch,id) mstore(add(scratch,32),6)
                let slot := keccak256(scratch,64)
                let dest := add(add(payload,100),mul(i,64))
                mstore(dest,slot) mstore(add(dest,32),add(slot,3))
            }
        }
        bool ok; uint256 size; uint256 offset; uint256 length;
        // Bound external work and return-data copying, including malicious readers.
        uint256 budget = 50_000 + n*10_000;
        assembly ("memory-safe") {
            ok := staticcall(budget,manager,add(payload,32),mload(payload),add(result,32),mload(result))
            size := returndatasize() offset := mload(add(result,32)) length := mload(add(result,64))
        }
        if (!ok || size < 64+n*64 || offset != 32 || length != n*2) {
            for (uint256 i; i < n; ++i) states[i] = 3;
            return (depths, states);
        }
        for (uint256 i; i < n; ++i) {
            uint256 price; uint256 depth;
            assembly ("memory-safe") {
                let ptr := add(add(result,96),mul(i,64))
                price := and(mload(ptr),0xffffffffffffffffffffffffffffffffffffffff)
                depth := and(mload(add(ptr,32)),0xffffffffffffffffffffffffffffffff)
            }
            if (price == 0) continue;
            depths[i] = depth; states[i] = depth == 0 ? 2 : 1;
        }
    }

    function _readWords(address target, uint32 selector, uint256 required)
        private view returns (bool ok, uint256 a, uint256 b)
    {
        uint256 size;
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            mstore(ptr,shl(224,selector))
            ok := staticcall(40000,target,ptr,4,ptr,64)
            size := returndatasize() a := mload(ptr) b := mload(add(ptr,32))
        }
        ok = ok && size >= required;
    }

    function _sqrtDepth(uint256 x) private pure returns (uint256 z) {
        if (x == 0) return 0;
        z = x; uint256 y = x/2+1;
        while (y < z) { z = y; y = (x/y+y)/2; }
    }
}
