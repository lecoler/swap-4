// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @notice Ordered, read-only batches. No discovery, deduplication or route policy.
abstract contract PoolDepthReader {
    struct SnapshotJob { uint8 protocol; address source; bytes32[] ids; }
    struct SnapshotPage {
        Snapshot[] values;
        uint256 nextJob;
        uint256 nextIndex;
        bool done;
    }
    error InvalidSnapshotCursor();
    /// @dev Indicative routing inputs only; quotes still execute the protocol.
    struct Snapshot {
        uint256 depth;
        uint8 state;
        // V2: reserve0 | reserve1 << 112. V3: price | uint24(tick) << 160. V4: raw slot0.
        uint256 data;
    }

    /// @notice Resume the same ordered input at (job,index). Capacity follows the
    /// supplied gas; it is not a fixed number of pools. No state is persisted.
    function readSnapshotPage(SnapshotJob[] calldata jobs, uint256 job, uint256 index)
        external view returns (SnapshotPage memory page)
    {
      // Indices are checked against calldata lengths; arithmetic below is
      // bounded by those lengths or this frame's gas budget.
      unchecked {
        if (job > jobs.length || (job == jobs.length ? index != 0 : index > jobs[job].ids.length)) revert InvalidSnapshotCursor();
        uint256 remaining;
        for (uint256 j = job; j < jobs.length; ++j) {
            if (!_supportedProtocol(jobs[j].protocol)) revert InvalidSnapshotCursor();
            remaining += jobs[j].ids.length - (j == job ? index : 0);
        }
        // Bound allocation before touching the pools. Reserve scales with the
        // possible response, including memory expansion and ABI encoding.
        uint256 capacity = gasleft() / 8000;
        if (capacity > remaining) capacity = remaining;
        page.values = new Snapshot[](capacity);
        uint256 reserve = 250_000 + capacity * 1000;
        uint256 count;
        while (job < jobs.length) {
            SnapshotJob calldata work = jobs[job];
            if (index == work.ids.length) { ++job; index = 0; continue; }
            uint256 left = gasleft();
            if (left <= reserve + 100_000) break;
            // Worst-case bounded external read costs; unused gas is recycled in
            // this call. V4 keeps one extsload array per dynamically sized group.
            uint256 perItem = _snapshotBudget(work.protocol);
            uint256 n = (left - reserve - 100_000) / (perItem + perItem / 63);
            if (n > work.ids.length - index) n = work.ids.length - index;
            if (n > capacity - count) n = capacity - count;
            if (n == 0) break;
            uint256 budget = 40_000 + n * perItem;
            bytes memory payload;
            if (work.protocol >= 2) payload = _managerSnapshotPayload(work.protocol, work.source, work.ids[index:index+n]);
            else {
                for (uint256 i; i < n; ++i) {
                    uint256 raw = uint256(work.ids[index+i]);
                    if (raw > type(uint160).max) revert InvalidSnapshotCursor();
                }
                // Validated zero-padded address words have the same ABI layout.
                payload = abi.encodeWithSelector(work.protocol == 0 ? this.readV2Snapshots.selector : this.readV3Snapshots.selector, work.ids[index:index+n]);
            }
            if (gasleft() <= reserve + budget + budget / 63) break;
            (bool ok, bytes memory result) = address(this).staticcall{gas: budget}(payload);
            // An unfinished isolated chunk keeps its cursor for the next call.
            if (!ok) break;
            Snapshot[] memory values = abi.decode(result, (Snapshot[]));
            for (uint256 i; i < n; ++i) page.values[count++] = values[i];
            index += n;
        }
        assembly ("memory-safe") { mstore(mload(page), count) }
        page.nextJob = job; page.nextIndex = index; page.done = job == jobs.length;
      }
    }

    function _supportedProtocol(uint8 protocol) internal pure virtual returns (bool) { return protocol <= 2; }
    function _snapshotBudget(uint8 protocol) internal pure virtual returns (uint256) {
        return protocol == 0 ? 60_000 : protocol == 1 ? 105_000 : 15_000;
    }
    function _managerSnapshotPayload(uint8, address source, bytes32[] calldata ids) internal view virtual returns (bytes memory) {
        return abi.encodeCall(this.readV4Snapshots, (source, ids));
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

    function readV3Snapshots(address[] calldata pools) public view virtual returns (Snapshot[] memory values) {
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

    // Legacy depth interfaces reuse snapshot reads instead of duplicating protocol parsing.
    function readV2Depths(address[] calldata pools) external view returns (uint256[] memory, uint8[] memory) {
        return _depths(this.readV2Snapshots(pools));
    }
    function readV3Depths(address[] calldata pools) external view returns (uint256[] memory, uint8[] memory) {
        return _depths(this.readV3Snapshots(pools));
    }
    function readV4Depths(address manager, bytes32[] calldata ids) external view returns (uint256[] memory, uint8[] memory) {
        return _depths(this.readV4Snapshots(manager, ids));
    }
    function _depths(Snapshot[] memory values) private pure returns(uint256[] memory depths, uint8[] memory states) {
      unchecked {
        depths = new uint256[](values.length); states = new uint8[](values.length);
        for(uint256 i; i < values.length; ++i) { depths[i] = values[i].depth; states[i] = values[i].state; }
      }
    }

    function _readWords(address target, uint32 selector, uint256 required)
        internal view returns (bool ok, uint256 a, uint256 b)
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

    function _sqrtDepth(uint256 x) internal pure returns (uint256 z) {
      // x is the product of two validated uint112 reserves.
      unchecked {
        if (x == 0) return 0;
        z = x; uint256 y = x/2+1;
        while (y < z) { z = y; y = (x/y+y)/2; }
      }
    }
}
