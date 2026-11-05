// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T} from "../SwapTypes.sol";
import {SwapMath} from "../SwapMath.sol";
import {SwapAssets} from "../SwapAssets.sol";
import {AdapterBase} from "./AdapterBase.sol";
import "../SwapErrors.sol";

interface IV3FactorySwap { function getPool(address, address, uint24) external view returns (address); }
interface IV3PoolSwap {
    function swap(address recipient, bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96, bytes calldata data)
        external returns (int256 amount0, int256 amount1);
}
interface IV3QuoterSwap {
    function quoteExactInput(bytes calldata path, uint256 amount) external returns (uint256, uint160[] memory, uint32[] memory, uint256);
    function quoteExactOutput(bytes calldata path, uint256 amount) external returns (uint256, uint160[] memory, uint32[] memory, uint256);
}

contract UniswapV3Adapter is AdapterBase {
    uint160 private constant MIN_SQRT = 4295128740;
    uint160 private constant MAX_SQRT = 1461446703485210103287273052203988822378723970341;
    address public immutable factory;
    address public immutable quoter;
    struct Session {
        T.SegmentParams executing;
        T.TransferLoss losses;
        address[] pools;
        uint256[] assetBaselines;
        bool exactOutput;
        uint256 inputMaximum;
    }
    uint256 transient private inputSpent;
    uint256 transient private callbackIndex;
    address transient private callbackPool;
    bool transient private callbackUsed;
    bytes32 transient private callbackDataHash;
    uint256 transient private grossBudget;
    uint256 transient private netSpecified;

    constructor(address e, address f, address q) AdapterBase(e) {
        if (f.code.length == 0) revert InvalidContract(f);
        if (q.code.length == 0) revert InvalidContract(q);
        factory = f; quoter = q;
    }
    function getFundingPlan(T.SegmentParams calldata s, uint256) external view returns (T.FundingPlan memory) {
        address[] memory ps = _validate(s);
        return T.FundingPlan(T.FundingMode.Callback, ps[0]);
    }
    function getQuoteScope(T.SegmentParams calldata s) external view returns (bytes32[] memory ids,address[] memory hooks) {
        address[] memory ps = _validate(s); ids = new bytes32[](ps.length); hooks = new address[](0);
        for (uint256 i;i<ps.length;++i) ids[i] = keccak256(abi.encode(block.chainid,ps[i]));
    }
    function quoteExactInput(T.SegmentParams calldata s, uint256 amount) external locked returns (T.SegmentAmounts memory) {
        _validate(s); T.TransferLoss memory loss = _v3Loss(s, false);
        uint256 x = amount;
        for (uint256 i; i < s.hopData.length; ++i) {
            T.V3Hop memory h = abi.decode(s.hopData[i], (T.V3Hop));
            x = _quote(s.tokens[i],s.tokens[i+1],h.fee,SwapMath.net(x,loss.paymentBps[i]),false);
            x = SwapMath.net(x,loss.outputBps[i]);
        }
        return _result(amount,x);
    }
    function quoteExactOutput(T.SegmentParams calldata s, uint256 amount) external locked returns (T.SegmentAmounts memory) {
        _validate(s); T.TransferLoss memory loss = _v3Loss(s, true);
        uint256 x = amount;
        for (uint256 j = s.hopData.length; j != 0; --j) {
            uint256 i = j-1; T.V3Hop memory h = abi.decode(s.hopData[i], (T.V3Hop));
            x = _quote(s.tokens[i],s.tokens[i+1],h.fee,SwapMath.gross(x,loss.outputBps[i]),true);
        }
        return _result(SwapMath.gross(x,loss.paymentBps[0]),amount);
    }
    function executeExactInput(T.SegmentParams calldata s, uint256 amount, uint256 minimum, T.FundingReceipt calldata)
        external payable onlyExecutor locked returns (T.SegmentAmounts memory result)
    {
        Session memory session = _start(s,amount,false);
        uint256 current = amount;
        uint256 recipientBefore = SwapAssets.balance(s.tokens[s.tokens.length-1],s.recipient);
        for (uint256 i; i < session.pools.length; ++i) {
            address to = i+1 == session.pools.length ? s.recipient : address(this);
            uint256 beforeOut = SwapAssets.balance(s.tokens[i+1],to);
            grossBudget = current; netSpecified = SwapMath.net(current,session.losses.paymentBps[i]);
            _invoke(session, i,int256(netSpecified),to);
            current = _increase(s.tokens[i+1],to,beforeOut);
        }
        uint256 got = _increase(s.tokens[s.tokens.length-1],s.recipient,recipientBefore);
        if (got < minimum) revert InsufficientOutput(got,minimum);
        result = _finish(session, got);
    }
    function executeExactOutput(T.SegmentParams calldata s, uint256 amount, uint256 maximum, T.FundingReceipt calldata)
        external payable onlyExecutor locked returns (T.SegmentAmounts memory result)
    {
        Session memory session = _start(s,maximum,true);
        uint256 got = _output(session, session.pools.length-1,amount,s.recipient);
        if (got < amount) revert InsufficientOutput(got,amount);
        result = _finish(session, got);
    }
    function _start(T.SegmentParams calldata s, uint256 maximum, bool eo) private view returns (Session memory session) {
        if (msg.value != 0) revert InvalidNativeValue(0,msg.value);
        if (maximum == 0 || maximum > uint256(type(int256).max)) revert InvalidAmount("amountInMax",maximum);
        session.executing = s; session.pools = _validate(s); session.losses = _v3Loss(s,eo);
        session.exactOutput = eo; session.inputMaximum = maximum;
        session.assetBaselines = new uint256[](s.tokens.length);
        for (uint256 i; i < s.tokens.length; ++i) session.assetBaselines[i] = SwapAssets.balance(s.tokens[i],address(this));
    }
    function _output(Session memory session, uint256 i, uint256 netAmount, address to) private returns (uint256 received) {
        uint256 desired = SwapMath.gross(netAmount,session.losses.outputBps[i]);
        if (desired > uint256(type(int256).max)) revert InvalidAmount("amountOut",desired);
        uint256 beforeOut = SwapAssets.balance(session.executing.tokens[i+1],to);
        uint256 sent = _invoke(session, i,-int256(desired),to);
        if (sent < desired) revert InsufficientOutput(sent,desired);
        received = _increase(session.executing.tokens[i+1],to,beforeOut);
        _checkReceived(session.executing,1,i,session.executing.tokens[i+1],sent,received,session.losses.outputBps[i]);
        if (received < netAmount) revert InsufficientOutput(received,netAmount);
    }
    function _invoke(Session memory session, uint256 i, int256 amount, address to) private returns (uint256 amountOut) {
        address oldPool = callbackPool; uint256 oldIndex = callbackIndex; bool oldUsed = callbackUsed;
        bytes32 oldHash = callbackDataHash;
        bytes memory payload = abi.encode(i,session); callbackDataHash = keccak256(payload);
        callbackPool = session.pools[i]; callbackIndex = i; callbackUsed = false;
        bool zeroForOne = session.executing.tokens[i] < session.executing.tokens[i+1];
        int256 d0; int256 d1;
        try IV3PoolSwap(session.pools[i]).swap(to,zeroForOne,amount,zeroForOne ? MIN_SQRT : MAX_SQRT,payload)
            returns(int256 a,int256 b) { d0=a;d1=b; }
        catch(bytes memory reason) {
            if(reason.length>=4&&bytes4(reason)==CallbackPaymentFailed.selector){
                if(!session.exactOutput||i+1==session.pools.length)_unwrapPayment(reason);
                SwapAssets.bubble(reason);
            }
            // EO recurses into an earlier pool from the callback. Keep that pool's identity.
            if(reason.length>=4&&bytes4(reason)==SwapLegFailed.selector)SwapAssets.bubble(reason);
            _failLeg(session.executing,i,reason);
        }
        if (!callbackUsed) revert InvalidCallback(session.pools[i]);
        int256 paid = zeroForOne ? d0 : d1;
        int256 output = zeroForOne ? d1 : d0;
        if (paid <= 0 || (!session.exactOutput && uint256(paid) != netSpecified)) revert InvalidAdapterData();
        if (output >= 0) revert InsufficientOutput(0,1);
        amountOut = uint256(-output);
        callbackPool = oldPool; callbackIndex = oldIndex; callbackUsed = oldUsed; callbackDataHash = oldHash;
    }
    function uniswapV3SwapCallback(int256 amount0, int256 amount1, bytes calldata data) public {
        if (!entered || msg.sender != callbackPool || callbackUsed || keccak256(data) != callbackDataHash) revert InvalidCallback(msg.sender);
        (uint256 i, Session memory session) = abi.decode(data,(uint256,Session));
        if (i != callbackIndex) revert InvalidCallback(msg.sender);
        bool zeroForOne = session.executing.tokens[i] < session.executing.tokens[i+1];
        int256 d = zeroForOne ? amount0 : amount1;
        int256 other = zeroForOne ? amount1 : amount0;
        if (d <= 0 || other > 0) revert InvalidCallback(msg.sender);
        uint256 debt = uint256(d);
        callbackUsed = true;
        if (session.exactOutput && i != 0) {
            _output(session, i-1,debt,msg.sender);
            return;
        }
        uint256 gross = session.exactOutput ? SwapMath.gross(debt,session.losses.paymentBps[i]) : grossBudget;
        if (!session.exactOutput && debt != netSpecified) revert InvalidAdapterData();
        if (i == 0) {
            if (gross > session.inputMaximum-inputSpent) revert InputLimitExceeded(inputSpent+gross,session.inputMaximum);
            T.FundingReceipt memory receipt = _payCallback(gross);
            if (session.exactOutput) _checkReceived(session.executing,2,i,session.executing.tokens[i],receipt.sourceDebit,receipt.received,session.losses.paymentBps[i]);
            if (receipt.received < debt) revert InsufficientOutput(receipt.received,debt);
            inputSpent += receipt.sourceDebit;
            if (inputSpent > session.inputMaximum) revert InputLimitExceeded(inputSpent,session.inputMaximum);
        } else {
            address token = session.executing.tokens[i];
            uint256 balance = SwapAssets.balance(token,address(this));
            if (balance < session.assetBaselines[i] || gross > balance-session.assetBaselines[i]) revert InputLimitExceeded(gross,balance >= session.assetBaselines[i] ? balance-session.assetBaselines[i] : 0);
            uint256 beforePool = SwapAssets.balance(token,msg.sender);
            SwapAssets.send(token,msg.sender,gross);
            uint256 received = _increase(token,msg.sender,beforePool);
            if (received < debt) revert InsufficientOutput(received,debt);
        }
    }
    function _finish(Session memory session, uint256 got) private returns (T.SegmentAmounts memory result) {
        T.AssetAmount[] memory refunds = new T.AssetAmount[](session.executing.tokens.length);
        uint256 count;
        for (uint256 i; i < session.executing.tokens.length; ++i) {
            address token = session.executing.tokens[i];
            uint256 balance = SwapAssets.balance(token,address(this));
            if (balance < session.assetBaselines[i]) revert AssetBalanceMismatch(token,session.assetBaselines[i],balance);
            uint256 remainder = balance-session.assetBaselines[i];
            if (remainder != 0) {
                uint256 beforeExecutor = SwapAssets.balance(token,executor);
                SwapAssets.send(token,executor,remainder);
                uint256 actual = _increase(token,executor,beforeExecutor);
                if (i == 0) inputSpent -= actual;
                refunds[count++] = T.AssetAmount(token,actual);
                uint256 finalBalance = SwapAssets.balance(token,address(this));
                if (finalBalance != session.assetBaselines[i]) revert AssetBalanceMismatch(token,session.assetBaselines[i],finalBalance);
            }
        }
        assembly ("memory-safe") { mstore(refunds,count) }
        result = T.SegmentAmounts(inputSpent,got,refunds);
        delete inputSpent; delete grossBudget; delete netSpecified;
    }
    function _validate(T.SegmentParams calldata s) private view returns (address[] memory ps) {
        _shape(s); ps = new address[](s.hopData.length);
        for (uint256 i; i < ps.length; ++i) {
            if (s.tokens[i] == address(0) || s.tokens[i+1] == address(0)) revert UnsupportedAsset(address(0));
            T.V3Hop memory h = abi.decode(s.hopData[i],(T.V3Hop));
            if (h.pool == address(0) || _pool(s.tokens[i],s.tokens[i+1],h.fee) != h.pool) revert InvalidAdapterData();
            ps[i] = h.pool;
        }
    }
    function _pool(address a,address b,uint24 fee) internal view virtual returns(address) {
        return IV3FactorySwap(factory).getPool(a,b,fee);
    }
    function _quote(address a,address b,uint24 fee,uint256 amount,bool eo) internal virtual returns(uint256 result) {
        if (eo) (result,,,) = IV3QuoterSwap(quoter).quoteExactOutput(abi.encodePacked(b,fee,a),amount);
        else (result,,,) = IV3QuoterSwap(quoter).quoteExactInput(abi.encodePacked(a,fee,b),amount);
    }
    function _v3Loss(T.SegmentParams calldata s, bool eo) private pure returns (T.TransferLoss memory loss) {
        loss = _loss(s);
        if (loss.fundingBps != 0) revert InvalidAdapterData();
        if (eo) for (uint256 i=1;i<loss.paymentBps.length;++i) if (loss.paymentBps[i] != 0) revert InvalidAdapterData();
    }
}
