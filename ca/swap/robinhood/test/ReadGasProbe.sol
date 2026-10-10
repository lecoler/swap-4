// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @dev Read-only local state-override probe; never deployed or used by the app.
contract ReadGasProbe {
    function measure(address target, bytes calldata data, uint256 budget)
        external returns (bool ok, uint256 used, bytes memory result)
    {
        // Match eth_call's warm transaction target; cold dependency costs remain intact.
        require(target.code.length > 0, "missing target");
        uint256 started = gasleft();
        (ok, result) = target.call{gas: budget}(data);
        used = started - gasleft();
    }
}
