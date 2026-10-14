// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {PoolDepthReader} from "./PoolDepthReader.sol";
import {SwapTypes as T} from "./SwapTypes.sol";

/// @notice Resolve only identities requested by the caller, together with their current snapshots.
abstract contract PoolIdentityReader is PoolDepthReader {
    struct IdentityQuery { uint8 protocol; address source; address reader; bytes32 id; }
    struct IdentitySnapshot { bool valid; address source; T.PoolKey key; Snapshot snapshot; }
    struct PoolPage {
        IdentitySnapshot[] identities;
        uint256 nextIdentity;
        SnapshotPage snapshots;
    }

    /// @dev Identity results correspond to queries[identityIndex:nextIdentity]. Known
    /// identities use the unchanged compact snapshot jobs, without re-reading their keys.
    function readPoolPage(SnapshotJob[] calldata jobs, IdentityQuery[] calldata queries,
        uint256 identityIndex, uint256 job, uint256 index) external view returns (PoolPage memory page)
    {
        if (identityIndex > queries.length || job > jobs.length ||
            (job == jobs.length ? index != 0 : index > jobs[job].ids.length)) revert InvalidSnapshotCursor();
        for (uint256 i; i < jobs.length; ++i) if (!_supportedProtocol(jobs[i].protocol)) revert InvalidSnapshotCursor();
        uint256 capacity = gasleft() / 160_000;
        if (capacity > queries.length - identityIndex) capacity = queries.length - identityIndex;
        page.identities = new IdentitySnapshot[](capacity);
        uint256 reserve = 300_000 + capacity * 4000;
        uint256 firstIdentity = identityIndex;
        uint256 count;
        while (identityIndex < queries.length && count < capacity && gasleft() > reserve + 220_000) {
            IdentityQuery calldata query = queries[identityIndex];
            if (query.protocol > 2 || (query.protocol < 2 && uint256(query.id) > type(uint160).max)) revert InvalidSnapshotCursor();
            page.identities[count] = _identitySnapshot(query);
            // Keep V4 reads batched by Manager, with a separate reserved budget.
            if (query.protocol == 2 && page.identities[count].valid) reserve += 100_000;
            ++count;
            ++identityIndex;
        }
        assembly ("memory-safe") { mstore(mload(page), count) }
        _v4Snapshots(queries, firstIdentity, page.identities);
        page.nextIdentity = identityIndex;
        page.snapshots.nextJob = job; page.snapshots.nextIndex = index;
        // Always return a valid empty array, including a budget-exhausted page.
        page.snapshots.values = new Snapshot[](0);
        if (identityIndex == queries.length) {
            if (job == jobs.length) page.snapshots.done = true;
            else if (gasleft() > reserve + 400_000) {
                bytes memory payload = abi.encodeCall(this.readSnapshotPage, (jobs, job, index));
                uint256 left = gasleft();
                if (left > reserve + 400_000) {
                    (bool ok, bytes memory result) = address(this).staticcall{gas: left - reserve}(payload);
                    if (ok) page.snapshots = abi.decode(result, (SnapshotPage));
                }
            }
        }
    }

    function _identitySnapshot(IdentityQuery calldata query) private view returns (IdentitySnapshot memory result) {
        T.PoolKey memory key;
        if (query.protocol == 2) {
            // PositionManager indexes a truncated ID; verify all 32 bytes after reading.
            bytes memory payload = abi.encodeWithSignature("poolKeys(bytes25)", bytes25(query.id));
            uint256[5] memory words;
            bool ok; uint256 size;
            address reader = query.reader;
            assembly ("memory-safe") {
                ok := staticcall(35000, reader, add(payload,32), mload(payload), words, 160)
                size := returndatasize()
            }
            if (!ok || size < 160 || words[0] > type(uint160).max || words[1] > type(uint160).max ||
                words[0] >= words[1] || words[4] > type(uint160).max || words[3] == 0 || words[3] > 32767 ||
                (words[2] > 1_000_000 && words[2] != 0x800000)) return result;
            key = T.PoolKey(address(uint160(words[0])), address(uint160(words[1])), uint24(words[2]), int24(uint24(words[3])), address(uint160(words[4])));
            if (keccak256(abi.encode(key)) != query.id) return result;
            result.source = query.source;
        } else {
            address pool = address(uint160(uint256(query.id)));
            (bool ok0, uint256 token0) = _identityWord(pool, 0x0dfe1681);
            (bool ok1, uint256 token1) = _identityWord(pool, 0xd21220a7);
            (bool okF, uint256 factory) = _identityWord(pool, 0xc45a0155);
            if (!ok0 || !ok1 || !okF || token0 == 0 || token0 >= token1 || token1 > type(uint160).max ||
                factory == 0 || factory > type(uint160).max) return result;
            uint256 fee;
            if (query.protocol == 1) {
                (bool ok, uint256 value) = _identityWord(pool, 0xddca3f43);
                if (!ok || value >= 1_000_000) return result;
                fee = value;
            }
            // Factory/CREATE2 provenance is checked against the frontend's chain configuration.
            key = T.PoolKey(address(uint160(token0)), address(uint160(token1)), uint24(fee), 0, address(0));
            result.source = address(uint160(factory));
        }
        result.valid = true; result.key = key;
        if (query.protocol != 2) {
            address[] memory pools = new address[](1); pools[0] = address(uint160(uint256(query.id)));
            result.snapshot = query.protocol == 0 ? this.readV2Snapshots(pools)[0] : this.readV3Snapshots(pools)[0];
        }
    }

    function _v4Snapshots(IdentityQuery[] calldata queries, uint256 first, IdentitySnapshot[] memory rows) private view {
        bool[] memory done = new bool[](rows.length);
        for (uint256 i; i < rows.length; ++i) {
            if (done[i] || !rows[i].valid || queries[first+i].protocol != 2) continue;
            address manager = queries[first+i].source;
            bytes32[] memory ids = new bytes32[](rows.length-i);
            uint256[] memory positions = new uint256[](rows.length-i);
            uint256 count;
            for (uint256 j=i; j<rows.length; ++j) {
                if (rows[j].valid && queries[first+j].protocol == 2 && queries[first+j].source == manager) {
                    ids[count] = queries[first+j].id; positions[count++] = j; done[j] = true;
                }
            }
            assembly ("memory-safe") { mstore(ids, count) }
            Snapshot[] memory values = this.readV4Snapshots(manager, ids);
            for (uint256 j; j<count; ++j) rows[positions[j]].snapshot = values[j];
        }
    }

    function _identityWord(address target, uint32 selector) internal view virtual returns (bool ok, uint256 value) {
        uint256 size;
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            mstore(ptr, shl(224,selector))
            ok := staticcall(25000,target,ptr,4,ptr,32)
            size := returndatasize()
            value := mload(ptr)
        }
        ok = ok && size >= 32;
    }
}
