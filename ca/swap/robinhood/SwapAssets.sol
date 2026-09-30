// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "./SwapErrors.sol";

interface IERC20Swap {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}
interface IWrappedSwap { function deposit() external payable; function withdraw(uint256) external; }

library SwapAssets {
    function balance(address token, address account) internal view returns (uint256) {
        return token == address(0) ? account.balance : IERC20Swap(token).balanceOf(account);
    }
    function send(address token, address to, uint256 amount) internal {
        if (amount == 0) return;
        if (token == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert NativeTransferFailed(to, amount);
        } else callToken(token, abi.encodeCall(IERC20Swap.transfer, (to, amount)));
    }
    function pull(address token, address from, address to, uint256 amount) internal {
        if (amount != 0) callToken(token, abi.encodeCall(IERC20Swap.transferFrom, (from, to, amount)));
    }
    function approve(address token, address spender, uint256 amount) internal {
        uint256 old = IERC20Swap(token).allowance(address(this), spender);
        if (old == amount) return;
        if (old != 0) callToken(token, abi.encodeCall(IERC20Swap.approve, (spender, 0)));
        if (amount != 0) callToken(token, abi.encodeCall(IERC20Swap.approve, (spender, amount)));
    }
    function callToken(address token, bytes memory data) internal {
        if (token.code.length == 0) revert InvalidContract(token);
        (bool ok, bytes memory result) = token.call(data);
        if (!ok) bubble(result);
        if (result.length != 0 && (result.length != 32 || abi.decode(result, (uint256)) != 1)) {
            revert ERC20OperationFailed(token, bytes4(data));
        }
    }
    function bubble(bytes memory reason) internal pure {
        assembly ("memory-safe") { revert(add(reason, 32), mload(reason)) }
    }
}
