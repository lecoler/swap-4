// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {CandidatePools} from "../robinhood/CandidatePools.sol";

/// @notice Infinity extends the same gas-aware snapshot jobs; it never uses Uniswap storage slots.
contract CandidatePoolsBsc is CandidatePools {
    struct InfinityKey { address currency0; address currency1; address hooks; address poolManager; uint24 fee; bytes32 parameters; }
    struct InfinityQuery { uint8 protocol; address manager; bytes32 id; }
    struct InfinityIdentity { bool valid; InfinityKey key; Snapshot snapshot; }
    struct InfinityPage { InfinityIdentity[] values; uint256 next; }

    function _supportedProtocol(uint8 p) internal pure override returns (bool) { return p <= 2 || p == 4 || p == 5; }
    function _snapshotBudget(uint8 p) internal pure override returns (uint256) {
        return p >= 4 ? 160_000 : super._snapshotBudget(p);
    }
    function _managerSnapshotPayload(uint8 p, address source, bytes32[] calldata ids) internal view override returns (bytes memory) {
        return p >= 4 ? abi.encodeCall(this.readInfinitySnapshots, (p, source, ids)) : super._managerSnapshotPayload(p, source, ids);
    }

    function readInfinityPage(InfinityQuery[] calldata queries, uint256 cursor) external view returns (InfinityPage memory page) {
        if (cursor > queries.length) revert InvalidSnapshotCursor();
        uint256 capacity = gasleft() / 260_000;
        if (capacity > queries.length-cursor) capacity = queries.length-cursor;
        page.values = new InfinityIdentity[](capacity);
        uint256 count;
        while (cursor < queries.length && count < capacity && gasleft() > 400_000 + capacity*4000) {
            InfinityQuery calldata q = queries[cursor];
            if (q.protocol != 4 && q.protocol != 5) revert InvalidSnapshotCursor();
            (bool ok, uint256[6] memory words) = _words(q.manager, abi.encodeWithSignature("poolIdToPoolKey(bytes32)", q.id), 6);
            if (ok && words[0] < words[1] && words[1] <= type(uint160).max && words[2] <= type(uint160).max &&
                words[3] == uint160(q.manager) && words[4] <= type(uint24).max) {
                InfinityKey memory key = InfinityKey(address(uint160(words[0])), address(uint160(words[1])),
                    address(uint160(words[2])), q.manager, uint24(words[4]), bytes32(words[5]));
                if (keccak256(abi.encode(key)) == q.id) {
                    page.values[count] = InfinityIdentity(true,key,_snapshot(q.protocol,q.manager,q.id));
                }
            }
            ++cursor; ++count;
        }
        assembly ("memory-safe") { mstore(mload(page),count) }
        page.next = cursor;
    }
    function readInfinitySnapshots(uint8 protocol, address manager, bytes32[] calldata ids) external view returns (Snapshot[] memory values) {
        if (protocol != 4 && protocol != 5) revert InvalidSnapshotCursor();
        values = new Snapshot[](ids.length);
        for (uint256 i; i < ids.length; ++i) values[i] = _snapshot(protocol,manager,ids[i]);
    }
    function _snapshot(uint8 protocol,address manager,bytes32 id) private view returns (Snapshot memory s) {
        (bool ok,uint256[6] memory a) = _words(manager,abi.encodeWithSignature("getSlot0(bytes32)",id),protocol==4?4:3);
        if (!ok) { s.state=3; return s; }
        if (a[0]==0) return s;
        if (protocol==4) {
            if (a[0]>type(uint160).max || int256(a[1])!=int256(int24(uint24(a[1]))) || a[2]>type(uint24).max || a[3]>type(uint24).max) { s.state=3; return s; }
            (bool valid,uint256[6] memory l)=_words(manager,abi.encodeWithSignature("getLiquidity(bytes32)",id),1);
            if (!valid || l[0]>type(uint128).max) { s.state=3; return s; }
            s.depth=l[0]; s.state=l[0]==0?2:1;
            s.data=a[0]|(uint256(uint24(a[1]))<<160)|(a[2]<<184)|(a[3]<<208);
        } else {
            if (a[0]>type(uint24).max || a[1]>type(uint24).max || a[2]>type(uint24).max) { s.state=3; return s; }
            (bool valid,uint256[6] memory bin)=_words(manager,abi.encodeWithSignature("getBin(bytes32,uint24)",id,uint24(a[0])),4);
            if (!valid || bin[0]>type(uint128).max || bin[1]>type(uint128).max) { s.state=3; return s; }
            // Active-bin liquidity is a ranking hint. Empty active bin is not proof that all bins are empty.
            s.depth=_sqrtDepth(bin[0]*bin[1]); s.state=1;
            s.data=a[0]|(a[1]<<24)|(a[2]<<48);
        }
    }
    function _words(address target,bytes memory payload,uint256 count) private view returns (bool ok,uint256[6] memory words) {
        uint256 size;
        assembly ("memory-safe") {
            ok := staticcall(45000,target,add(payload,32),mload(payload),words,mul(count,32))
            size := returndatasize()
        }
        ok=ok&&size>=count*32;
    }
}
