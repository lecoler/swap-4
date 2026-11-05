// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {AdapterBase} from "./AdapterBase.sol";
import {SwapTypes as T, ISwapFunding} from "../SwapTypes.sol";
import {SwapAssets} from "../SwapAssets.sol";
import {SwapMath} from "../SwapMath.sol";
import "../SwapErrors.sol";

abstract contract CurveAdapterBase is AdapterBase {
    struct Market { address protocol; address token; address quoteToken; bool sell; bool forward; bytes extension; }
    constructor(address e) AdapterBase(e) {}
    receive() external payable {}
    function _market(T.SegmentParams calldata s) internal view virtual returns (Market memory);
    function _input(Market memory m, uint256 amount) internal virtual returns (uint256 out);
    function _output(Market memory m, uint256 amount) internal virtual returns (uint256 input, uint256 output);
    function _swap(Market memory m, uint256 amount, uint256 minimum, address recipient) internal virtual returns (uint256 reported);
    function getFundingPlan(T.SegmentParams calldata s, uint256) public view virtual returns (T.FundingPlan memory) {
        _market(s);
        return T.FundingPlan(s.tokens[0] == address(0) ? T.FundingMode.Native : T.FundingMode.Callback, address(this));
    }
    function getQuoteScope(T.SegmentParams calldata s) external view returns (bytes32[] memory ids, address[] memory hooks) {
        Market memory m = _market(s); ids = new bytes32[](1); hooks = new address[](1);
        ids[0] = keccak256(abi.encode(chainId, address(this), m.protocol, m.token, m.quoteToken));
    }
    function quoteExactInput(T.SegmentParams calldata s, uint256 amount) external locked returns (T.SegmentAmounts memory) {
        Market memory m = _market(s); T.TransferLoss memory loss = _loss(s);
        uint256 input = SwapMath.net(SwapMath.net(amount, loss.fundingBps), loss.paymentBps[0]);
        uint256 output = _input(m, input);
        return _result(amount, SwapMath.net(output, loss.outputBps[0]));
    }
    function quoteExactOutput(T.SegmentParams calldata s, uint256 amount) external locked returns (T.SegmentAmounts memory) {
        Market memory m = _market(s); T.TransferLoss memory loss = _loss(s);
        (uint256 input, uint256 output) = _output(m, SwapMath.gross(amount, loss.outputBps[0]));
        return _result(SwapMath.gross(SwapMath.gross(input, loss.paymentBps[0]), loss.fundingBps), SwapMath.net(output, loss.outputBps[0]));
    }
    function executeExactInput(T.SegmentParams calldata s, uint256 amount, uint256 minimum, T.FundingReceipt calldata f)
        public payable virtual onlyExecutor locked returns (T.SegmentAmounts memory)
    { return _execute(s, amount, minimum, f, false); }
    function executeExactOutput(T.SegmentParams calldata s, uint256 amount, uint256 maximum, T.FundingReceipt calldata f)
        public payable virtual onlyExecutor locked returns (T.SegmentAmounts memory)
    { return _execute(s, maximum, amount, f, true); }
    function _execute(T.SegmentParams calldata s, uint256 maximum, uint256 minimum, T.FundingReceipt memory f, bool eo)
        internal returns (T.SegmentAmounts memory result)
    {
        Market memory m = _market(s); T.TransferLoss memory loss = _loss(s);
        uint256 required = maximum;
        if (eo) {
            (uint256 input,) = _output(m, SwapMath.gross(minimum, loss.outputBps[0]));
            required = SwapMath.gross(SwapMath.gross(input, loss.paymentBps[0]), loss.fundingBps);
            if (required > maximum) revert InputLimitExceeded(required, maximum);
        }
        uint256 beforeOutput = SwapAssets.balance(s.tokens[1], s.recipient);
        uint256 outputBaseline = SwapAssets.balance(s.tokens[1], address(this));
        uint256 nativeBaseline = address(this).balance - msg.value;
        if (s.tokens[0] == address(0)) {
            if (msg.value != f.received || msg.value != f.sourceDebit || f.targetBaseline != nativeBaseline || f.received > maximum || f.received < required) revert InvalidNativeValue(required, msg.value);
        } else {
            if (msg.value != 0 || f.sourceDebit != 0 || f.received != 0) revert InvalidAdapterData();
            f = ISwapFunding(executor).payActiveSegment(required);
        }
        _checkReceived(s, 0, 0, s.tokens[0], f.sourceDebit, f.received, loss.fundingBps);
        if (f.sourceDebit > maximum || SwapAssets.balance(s.tokens[0], address(this)) < f.targetBaseline + f.received) revert InvalidAdapterData();
        uint256 amount = eo ? SwapMath.net(required, loss.fundingBps) : f.received;
        if (amount > f.received) revert InputLimitExceeded(amount, f.received);
        if (s.tokens[0] != address(0)) SwapAssets.approve(s.tokens[0], m.protocol, amount);
        uint256 expected = _input(m, SwapMath.net(amount, loss.paymentBps[0]));
        // Protocol minima remain gross. Absolute/net protection is checked independently below.
        uint256 reported;
        try this.executeCurveSwap(m, amount, eo ? SwapMath.gross(minimum, loss.outputBps[0]) : 1, m.forward ? address(this) : s.recipient)
            returns(uint256 output) { reported=output; }
        catch(bytes memory reason){ _failLeg(s,0,reason); }
        if (s.tokens[0] != address(0)) SwapAssets.approve(s.tokens[0], m.protocol, 0);
        if (m.forward) {
            uint256 received = _increase(s.tokens[1], address(this), outputBaseline);
            // A protocol return is evidence to check, never the final amount credited to a user.
            if (reported > received) _checkReceived(s, 1, 0, s.tokens[1], reported, received, loss.outputBps[0]);
            SwapAssets.send(s.tokens[1], s.recipient, received);
        }
        uint256 got = _increase(s.tokens[1], s.recipient, beforeOutput);
        _checkReceived(s, 1, 0, s.tokens[1], expected, got, loss.outputBps[0]);
        if (got < minimum) revert InsufficientOutput(got, minimum);
        uint256 remaining = _increase(s.tokens[0], address(this), f.targetBaseline);
        uint256 beforeRefund = SwapAssets.balance(s.tokens[0], executor);
        SwapAssets.send(s.tokens[0], executor, remaining);
        uint256 refunded = _increase(s.tokens[0], executor, beforeRefund);
        if (refunded > f.sourceDebit) revert InvalidBalanceDelta(s.tokens[0], f.sourceDebit, refunded);
        result = _result(f.sourceDebit - refunded, got);
        // Any native refund from an ERC20-funded protocol also belongs to this call, not adapter inventory.
        if (s.tokens[0] != address(0) && s.tokens[1] != address(0)) {
            uint256 extra = _increase(address(0), address(this), nativeBaseline);
            if (extra != 0) {
                SwapAssets.send(address(0), executor, extra);
                result.refunds = new T.AssetAmount[](1); result.refunds[0] = T.AssetAmount(address(0), extra);
            }
        }
        if (SwapAssets.balance(s.tokens[0], address(this)) != f.targetBaseline || SwapAssets.balance(s.tokens[1], address(this)) != outputBaseline) revert InvalidAdapterData();
    }
    function _curveShape(T.SegmentParams calldata s) internal view {
        _shape(s); if (s.tokens.length != 2 || s.hopData.length != 1) revert InvalidAdapterData();
    }
    // Isolate the protocol invocation from funding, approval, refunds and user delivery.
    function executeCurveSwap(Market calldata m,uint256 amount,uint256 minimum,address recipient) external returns(uint256){
        if(msg.sender!=address(this))revert UnauthorizedCaller(msg.sender);
        return _swap(m,amount,minimum,recipient);
    }
}
