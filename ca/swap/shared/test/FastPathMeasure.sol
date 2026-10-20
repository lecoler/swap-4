// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @dev Test-only meter installed through eth_call state overrides.
contract FastPathMeasure {
    function measure(address target, bytes calldata payload) external returns (bytes memory data, uint256 gasUsed) {
        uint256 start=gasleft(); bool ok;
        (ok,data)=target.call(payload);
        if(!ok) assembly ("memory-safe") { revert(add(data,32),mload(data)) }
        gasUsed=start-gasleft();
    }
}
