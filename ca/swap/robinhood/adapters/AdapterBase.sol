// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T, ISwapAdapter, ISwapFunding} from "../SwapTypes.sol";
import {SwapAssets} from "../SwapAssets.sol";
import {SwapMath} from "../SwapMath.sol";
import "../SwapErrors.sol";

abstract contract AdapterBase is ISwapAdapter {
    address public immutable executor;
    uint256 public immutable chainId;
    bool transient internal entered;

    constructor(address executor_) {
        if (executor_ == address(0)) revert InvalidAddress("executor", executor_);
        executor = executor_;
        chainId = block.chainid;
    }
    modifier onlyExecutor() {
        if (msg.sender != executor) revert OnlyExecutor(msg.sender);
        _;
    }
    modifier locked() {
        if (entered) revert ReentrantCall();
        entered = true;
        _;
        entered = false;
    }
    function _shape(T.SegmentParams calldata s) internal view {
        if (block.chainid != chainId || s.tokens.length < 2 || s.hopData.length != s.tokens.length - 1) revert InvalidAdapterData();
        if (s.recipient == address(0) || s.recipient == address(this)) revert InvalidAddress("recipient", s.recipient);
        for (uint256 i; i < s.tokens.length; ++i) {
            if (s.tokens[i] == address(this)) revert InvalidAdapterData();
            for (uint256 j; j < i; ++j) if (s.tokens[i] == s.tokens[j]) revert InvalidAdapterData();
        }
    }
    function _loss(T.SegmentParams calldata s) internal pure returns (T.TransferLoss memory loss) {
        if (s.context.length == 0) {
            loss.outputBps = new uint16[](s.hopData.length);
            loss.paymentBps = new uint16[](s.hopData.length);
        } else loss = abi.decode(s.context, (T.TransferLoss));
        if (loss.outputBps.length != s.hopData.length || loss.paymentBps.length != s.hopData.length
            || loss.fundingBps >= 10_000) revert InvalidAdapterData();
        for (uint256 i; i < s.hopData.length; ++i) if (loss.outputBps[i] >= 10_000 || loss.paymentBps[i] >= 10_000) {
            revert InvalidAdapterData();
        }
    }
    function _increase(address token, address account, uint256 beforeBalance) internal view returns (uint256) {
        uint256 afterBalance = SwapAssets.balance(token, account);
        if (afterBalance < beforeBalance) revert InvalidBalanceDelta(token, beforeBalance, afterBalance);
        return afterBalance - beforeBalance;
    }
    // Reports an existing payment check's raw observations. Rate estimation and
    // any new quote belong to the caller; no extra transfer is made to probe tax.
    function _checkReceived(T.SegmentParams memory s, uint8 boundary, uint256 hop, address token,
        uint256 sent, uint256 received, uint16 expectedBps) internal view
    {
        if (received < SwapMath.net(sent, expectedBps)) {
            revert TransferAmountMismatch(address(this), keccak256(abi.encode(s.tokens,s.hopData)),
                boundary, hop, token, sent, received);
        }
    }
    function _result(uint256 spent, uint256 received) internal pure returns (T.SegmentAmounts memory) {
        return T.SegmentAmounts(spent, received, new T.AssetAmount[](0));
    }
    function _failLeg(T.SegmentParams memory s, uint256 hop, bytes memory reason) internal view {
        revert SwapLegFailed(address(this),keccak256(s.hopData[hop]),s.tokens[hop],s.tokens[hop+1],reason);
    }
    function _payCallback(uint256 amount) internal returns (T.FundingReceipt memory receipt) {
        try ISwapFunding(executor).payActiveSegment(amount) returns (T.FundingReceipt memory paid) { return paid; }
        catch(bytes memory reason) { revert CallbackPaymentFailed(reason); }
    }
    function _unwrapPayment(bytes memory reason) internal pure {
        // This envelope is constructed by _payCallback, not decoded as a pool identity.
        bytes memory body = new bytes(reason.length-4);
        for(uint256 i;i<body.length;++i)body[i]=reason[i+4];
        SwapAssets.bubble(abi.decode(body,(bytes)));
    }
}
