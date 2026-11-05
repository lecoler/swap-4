// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {LegFailure} from "../../robinhood/LegFailure.sol";
import {SwapTypes as T} from "../../robinhood/SwapTypes.sol";

contract LegFailureHarness {
    function matches(bytes calldata reason,T.QuoteLeg calldata leg) external pure returns(bool){return LegFailure.matches(reason,leg);}
}
contract FailingManagerRouter {
    bytes private failure;
    function setFailure(bytes calldata value) external{failure=value;}
    function execute(bytes calldata,bytes[] calldata,uint256) external payable{
        bytes memory reason=failure;
        assembly ("memory-safe"){revert(add(reason,32),mload(reason))}
    }
}
