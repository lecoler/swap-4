// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// The official launch record and PoolKey ABI are shared by the 4.1, 4.2 and 5.2 stacks.
interface IGeniusFactory {
    struct Launch {
        address token; address curve; address deployer; address creatorFeeRecipient; address pairToken;
        uint256 graduationThreshold; uint24 poolFee; int24 tickSpacing; uint16 creatorTaxBps;
        bool buybackEnabled; uint8 phase; uint256 sweptQuote; uint256 sweptTokens; uint256 sweptAt; bool exists;
    }
    struct Key { address currency0; address currency1; address hooks; address poolManager; uint24 fee; bytes32 parameters; }
    function getLaunchedToken(address token) external view returns (Launch memory);
    function poolKeyFor(address token) external view returns (Key memory);
    function poolIdFor(address token) external view returns (bytes32);
}
