// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {MockToken, MockPair} from "../../robinhood/test/Mocks.sol";

/// @dev Models a transfer-triggered swapback changing the destination reserve
/// before this payment is credited, followed by an ordinary input deduction.
contract V2ReserveMovingToken is MockToken(0) {
    address public movingPair;
    uint256 public reserveIncrease;
    uint16 public sellBps;
    function configure(address pair,uint256 increase,uint16 bps) external {
        require(bps < 10000);movingPair=pair;reserveIncrease=increase;sellBps=bps;
    }
    function _transfer(address from,address to,uint256 amount) internal override {
        if(to != movingPair || from == movingPair) { super._transfer(from,to,amount);return; }
        balanceOf[from]-=amount;
        if(reserveIncrease != 0) {
            balanceOf[to]+=reserveIncrease;
            MockPair(to).sync();
        }
        balanceOf[to]+=amount-amount*sellBps/10000;
    }
}
