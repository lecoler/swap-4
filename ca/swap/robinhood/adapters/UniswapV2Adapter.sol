// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T} from "../SwapTypes.sol";
import {SwapMath} from "../SwapMath.sol";
import {SwapAssets} from "../SwapAssets.sol";
import {AdapterBase} from "./AdapterBase.sol";
import "../SwapErrors.sol";

interface IV2FactorySwap { function getPair(address, address) external view returns (address); }
interface IV2PairSwap {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function getReserves() external view returns (uint112, uint112, uint32);
    function swap(uint256, uint256, address, bytes calldata) external;
}

/// @notice Direct user/Executor -> first pair and pair -> pair settlement.
contract UniswapV2Adapter is AdapterBase {
    address public immutable factory;
    constructor(address executor_, address factory_) AdapterBase(executor_) {
        if (factory_.code.length == 0) revert InvalidContract(factory_);
        factory = factory_;
    }
    function getFundingPlan(T.SegmentParams calldata s, uint256) external view returns (T.FundingPlan memory) {
        address[] memory pairs = _validate(s);
        return T.FundingPlan(T.FundingMode.Prepay, pairs[0]);
    }
    function getQuoteScope(T.SegmentParams calldata s) external view returns (bytes32[] memory ids,address[] memory hooks) {
        address[] memory ps = _validate(s); ids = new bytes32[](ps.length); hooks = new address[](0);
        for (uint256 i;i<ps.length;++i) ids[i] = keccak256(abi.encode(block.chainid,ps[i]));
    }
    function quoteExactInput(T.SegmentParams calldata s, uint256 amount) external view returns (T.SegmentAmounts memory) {
        if (amount == 0) revert InvalidAmount("amountIn", amount);
        address[] memory pairs = _validate(s);
        T.TransferLoss memory loss = _v2Loss(s);
        uint256 current = SwapMath.net(amount, loss.fundingBps);
        for (uint256 i; i < pairs.length; ++i) {
            (uint256 a, uint256 b) = _reserves(pairs[i], s.tokens[i]);
            current = SwapMath.net(_out(current, a, b), loss.outputBps[i]);
        }
        return _result(amount, current);
    }
    function quoteExactOutput(T.SegmentParams calldata s, uint256 amount) external view returns (T.SegmentAmounts memory) {
        if (amount == 0) revert InvalidAmount("amountOut", amount);
        address[] memory pairs = _validate(s);
        T.TransferLoss memory loss = _v2Loss(s);
        uint256 current = amount;
        for (uint256 j = pairs.length; j != 0; --j) {
            uint256 i = j - 1;
            (uint256 a, uint256 b) = _reserves(pairs[i], s.tokens[i]);
            current = _in(SwapMath.gross(current, loss.outputBps[i]), a, b);
        }
        return _result(SwapMath.gross(current, loss.fundingBps), amount);
    }
    function executeExactInput(T.SegmentParams calldata s, uint256 amount, uint256 minimum, T.FundingReceipt calldata funding)
        external payable onlyExecutor locked returns (T.SegmentAmounts memory)
    {
        if (funding.sourceDebit > amount) revert InputLimitExceeded(funding.sourceDebit, amount);
        return _execute(s, minimum, funding, false);
    }
    function executeExactOutput(T.SegmentParams calldata s, uint256 amount, uint256 maximum, T.FundingReceipt calldata funding)
        external payable onlyExecutor locked returns (T.SegmentAmounts memory)
    {
        if (funding.sourceDebit > maximum) revert InputLimitExceeded(funding.sourceDebit, maximum);
        return _execute(s, amount, funding, true);
    }
    function _execute(T.SegmentParams calldata s, uint256 minimum, T.FundingReceipt calldata funding, bool eo)
        private returns (T.SegmentAmounts memory)
    {
        if (msg.value != 0) revert InvalidNativeValue(0, msg.value);
        address[] memory pairs = _validate(s);
        T.TransferLoss memory loss = _v2Loss(s);
        uint256 current = funding.received;
        if (current == 0 || SwapAssets.balance(s.tokens[0], pairs[0]) < funding.targetBaseline + current) {
            revert InvalidAdapterData();
        }
        if (current > funding.sourceDebit) current = funding.sourceDebit;
        uint256 outBefore = SwapAssets.balance(s.tokens[s.tokens.length-1], s.recipient);
        uint256 previousOutput;
        for (uint256 i; i < pairs.length; ++i) {
            address to = i+1 == pairs.length ? s.recipient : pairs[i+1];
            uint256 beforeBalance = SwapAssets.balance(s.tokens[i+1], to);
            (uint256 a, uint256 b) = _reserves(pairs[i], s.tokens[i]);
            // A transfer can perform a swapback and update reserves before it
            // returns. Its balance delta includes that unrelated reserve move;
            // only the balance above the refreshed reserve funds this swap.
            // Cap it by this payment/previous hop, leaving old excess in the pool.
            uint256 balance = SwapAssets.balance(s.tokens[i], pairs[i]);
            uint256 available = balance > a ? balance-a : 0;
            if (current > available) current = available;
            if (eo && i == 0) _checkReceived(s,0,0,s.tokens[0],funding.sourceDebit,current,loss.fundingBps);
            if (eo && i != 0) _checkReceived(s,1,i-1,s.tokens[i],previousOutput,current,loss.outputBps[i-1]);
            uint256 output = _out(current, a, b);
            if (output == 0) revert InsufficientOutput(0, 1);
            bool zeroForOne = s.tokens[i] < s.tokens[i+1];
            try IV2PairSwap(pairs[i]).swap(zeroForOne ? 0 : output, zeroForOne ? output : 0, to, "") {}
            catch (bytes memory reason) {
                revert LegExecutionFailed(address(this), pairs[i], s.tokens[i], s.tokens[i+1], reason);
            }
            current = _increase(s.tokens[i+1], to, beforeBalance);
            // An intermediate pair may sync during this transfer. Check its
            // effective input in the next iteration; only final delivery uses
            // the raw recipient balance increase for transfer evidence.
            if (eo && i+1 == pairs.length) _checkReceived(s,1,i,s.tokens[i+1],output,current,loss.outputBps[i]);
            if (current > output) current = output;
            previousOutput = output;
        }
        uint256 received = _increase(s.tokens[s.tokens.length-1], s.recipient, outBefore);
        if (received < minimum) revert InsufficientOutput(received, minimum);
        return _result(funding.sourceDebit, received);
    }
    function _validate(T.SegmentParams calldata s) private view returns (address[] memory pairs) {
        _shape(s);
        pairs = new address[](s.hopData.length);
        for (uint256 i; i < pairs.length; ++i) {
            if (s.tokens[i] == address(0) || s.tokens[i+1] == address(0)) revert UnsupportedAsset(address(0));
            pairs[i] = abi.decode(s.hopData[i], (T.V2Hop)).pair;
            if (pairs[i] == address(0) || IV2FactorySwap(factory).getPair(s.tokens[i], s.tokens[i+1]) != pairs[i]) {
                revert InvalidAdapterData();
            }
        }
    }
    function _v2Loss(T.SegmentParams calldata s) private pure returns (T.TransferLoss memory loss) {
        loss = _loss(s);
        for (uint256 i; i < loss.paymentBps.length; ++i) if (loss.paymentBps[i] != 0) revert InvalidAdapterData();
    }
    function _reserves(address pool, address tokenIn) private view returns (uint256 a, uint256 b) {
        (uint112 r0, uint112 r1,) = IV2PairSwap(pool).getReserves();
        (a,b) = tokenIn == IV2PairSwap(pool).token0() ? (uint256(r0), uint256(r1)) : (uint256(r1), uint256(r0));
        if (a == 0 || b == 0) revert QuoteUnavailable(tokenIn, address(0), 0);
    }
    function _out(uint256 x, uint256 a, uint256 b) internal pure virtual returns (uint256) {
        if (x > type(uint112).max) revert InvalidAmount("amountIn", x);
        return x*997*b/(a*1000+x*997);
    }
    function _in(uint256 y, uint256 a, uint256 b) internal pure virtual returns (uint256) {
        if (y == 0 || y >= b) revert InsufficientOutput(b, y);
        return a*y*1000/((b-y)*997)+1;
    }
}
