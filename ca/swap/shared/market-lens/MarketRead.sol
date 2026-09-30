// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// Fixed getter reads: cap gas and return data before allocating memory.
library MarketRead {
    error ReadFailed(address target, bytes4 selector);
    error InvalidMarket();
    function optional(address target, bytes memory data, uint256 minimum) internal view returns (bool ok, bytes memory result) {
        (ok, result) = attempt(target, data);
        if (!ok || result.length < minimum) return (false, new bytes(0));
    }
    function attempt(address target, bytes memory data) internal view returns (bool ok, bytes memory result) {
        uint256 size;
        assembly ("memory-safe") {
            ok := staticcall(100000, target, add(data, 32), mload(data), 0, 0)
            size := returndatasize()
        }
        if (size > 8192) return (false, new bytes(0));
        result = new bytes(size);
        assembly ("memory-safe") { returndatacopy(add(result, 32), 0, size) }
    }
    function read(address target, bytes memory data, uint256 minimum) internal view returns (bytes memory result) {
        bool ok;
        (ok, result) = optional(target, data, minimum);
        if (!ok) revert ReadFailed(target, bytes4(data));
    }
    function word(bytes memory data, uint256 index) internal pure returns (uint256 value) {
        if (index >= data.length / 32) revert InvalidMarket();
        assembly ("memory-safe") { value := mload(add(add(data, 32), mul(index, 32))) }
    }
    function addr(bytes memory data, uint256 index) internal pure returns (address) {
        uint256 value = word(data, index);
        if (value > type(uint160).max) revert InvalidMarket();
        return address(uint160(value));
    }
    function number(address target, string memory signature) internal view returns (uint256) {
        return word(read(target, abi.encodeWithSignature(signature), 32), 0);
    }
    function addressOf(address target, string memory signature) internal view returns (address) {
        return addr(read(target, abi.encodeWithSignature(signature), 32), 0);
    }
    function decimals(address token, uint8 nativeDecimals) internal view returns (uint8) {
        if (token == address(0)) return nativeDecimals;
        uint256 d = number(token, "decimals()");
        if (d > 255) revert InvalidMarket();
        return uint8(d);
    }
}
