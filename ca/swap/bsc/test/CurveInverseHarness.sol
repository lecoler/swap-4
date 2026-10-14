// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MonotonicCurveAdapter} from "../adapters/MonotonicCurveAdapter.sol";
import {SwapTypes as T} from "../../robinhood/SwapTypes.sol";
contract CurveInverseHarness is MonotonicCurveAdapter {
    uint256 public numerator; uint256 public denominator; uint256 public capacity;
    constructor() MonotonicCurveAdapter(msg.sender) {}
    function configure(uint256 n,uint256 d,uint256 cap) external {numerator=n;denominator=d;capacity=cap;}
    function solve(uint256 target) external returns(uint256 input,uint256 output){Market memory m;return _output(m,target);}
    function _market(T.SegmentParams calldata) internal pure override returns(Market memory m){}
    function _input(Market memory,uint256 amount) internal view override returns(uint256){require(amount<=capacity,"capacity");return amount*numerator/denominator;}
    function _swap(Market memory,uint256,uint256,address) internal pure override returns(uint256){return 0;}
}
