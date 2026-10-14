// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T, ISwapAdapter} from "../robinhood/SwapTypes.sol";
import {SwapAssets, IERC20Swap, IWrappedSwap} from "../robinhood/SwapAssets.sol";
import {SwapMath} from "../robinhood/SwapMath.sol";
import "../robinhood/SwapErrors.sol";

/// @notice BSC execution kernel with measured official-protocol payer debits.
/// Based on the frozen cross-chain V4 kernel; its deployed bytecode stays unchanged.
contract SwapExecutorBsc {
    uint256 public constant NO_FEE_NODE = type(uint256).max;
    address public immutable wrappedNative;
    address public immutable fourManagerV1;
    address public immutable fourManagerV2;
    address public owner;
    address public pendingOwner;
    T.FeeConfig private config;
    bool transient internal entered;
    address transient internal activeAdapter;
    address transient private activeToken;
    address transient private activeSource;
    address transient private activeTarget;
    uint256 transient private activeBudget;
    uint256 transient private activeSpent;
    uint256 transient private activeBalanceFloor;
    bool transient private activeCallback;
    bool transient private activePaying;
    address transient internal payer;
    address transient private inputToken;
    uint256 transient private inputLimit;
    uint256 transient private inputDebited;

    struct Session {
        address[] assets;
        uint256[] baselines;
        uint256 assetCount;
        address reservedToken;
        uint256 reservedFee;
        uint256 wrappedInputRemainder;
        bool initialInputProcessed;
    }

    event Swap(address indexed payer, address indexed recipient, address tokenIn, address tokenOut,
        bool exactOutput, uint256 inputDebited, uint256 inputRefundReceived, uint256 amountOutReceived);
    event FeePaid(address indexed token, address indexed recipient, uint256 amount);
    event Refunded(address indexed payer, address indexed token, uint256 amount);
    event FeeConfigChanged(address recipient, uint256 bps, address[] tokens);
    event OwnershipTransferStarted(address indexed owner, address indexed pendingOwner);
    event OwnershipTransferred(address indexed oldOwner, address indexed newOwner);

    constructor(address owner_, address wrappedNative_, address usdg, address fourV1, address fourV2) {
        if (owner_ == address(0)) revert InvalidAddress("owner", owner_);
        if (wrappedNative_.code.length == 0) revert InvalidContract(wrappedNative_);
        if (usdg.code.length == 0) revert InvalidContract(usdg);
        if (fourV1.code.length == 0) revert InvalidContract(fourV1);
        if (fourV2.code.length == 0) revert InvalidContract(fourV2);
        fourManagerV1 = fourV1; fourManagerV2 = fourV2;
        owner = owner_; wrappedNative = wrappedNative_;
        config.recipient = 0x8f12d7c9f691b242A00D47Ea4D9Cdef4B83D2f88;
        config.bps = 80;
        config.tokens.push(wrappedNative_); config.tokens.push(usdg);
    }
    modifier idleOwner() {
        if (msg.sender != owner) revert UnauthorizedCaller(msg.sender);
        if (entered) revert ReentrantCall();
        _;
    }
    modifier lock() {
        if (entered) revert ReentrantCall();
        entered = true;
        _;
        entered = false;
    }
    function getFeeConfig() external view returns (T.FeeConfig memory) { return config; }
    function isFeeToken(address token) public view returns (bool) {
        if (token == address(0)) token = wrappedNative;
        for (uint256 i; i < config.tokens.length; ++i) if (config.tokens[i] == token) return true;
        return false;
    }
    function setFeeConfig(T.FeeConfig calldata next) external idleOwner {
        if (next.recipient == address(0) || next.recipient == address(this)) revert InvalidAddress("feeRecipient", next.recipient);
        for (uint256 i; i < next.tokens.length; ++i) {
            if (next.tokens[i].code.length == 0) revert InvalidContract(next.tokens[i]);
            for (uint256 j; j < i; ++j) if (next.tokens[i] == next.tokens[j]) revert InvalidFeePlan("feeTokens");
        }
        config = next;
        emit FeeConfigChanged(next.recipient, next.bps, next.tokens);
    }
    function transferOwnership(address next) external idleOwner {
        if (next == address(0)) revert InvalidAddress("owner", next);
        pendingOwner = next; emit OwnershipTransferStarted(owner, next);
    }
    function acceptOwnership() external {
        if (entered) revert ReentrantCall();
        if (msg.sender != pendingOwner) revert UnauthorizedCaller(msg.sender);
        emit OwnershipTransferred(owner, msg.sender); owner = msg.sender; pendingOwner = address(0);
    }
    function swapExactInput(T.SwapRequest calldata request) external payable lock returns (T.SwapResult memory) {
        return _swap(request, false);
    }
    function swapExactOutput(T.SwapRequest calldata request) external payable lock returns (T.SwapResult memory) {
        return _swap(request, true);
    }

    function _swap(T.SwapRequest calldata r, bool eo) private returns (T.SwapResult memory result) {
        if (r.amount == 0) revert InvalidAmount(eo ? bytes32("amountOut") : bytes32("amountIn"), 0);
        if (eo && r.limit == 0) revert InvalidAmount("amountInMax", 0);
        if (r.recipient == address(0) || r.recipient == address(this)) revert InvalidAddress("recipient", r.recipient);
        uint256 maximum = eo ? r.limit : r.amount;
        if (msg.value != (r.tokenIn == address(0) ? maximum : 0)) revert InvalidNativeValue(r.tokenIn == address(0) ? maximum : 0, msg.value);
        _validatePlan(r);
        Session memory session;
        uint256 capacity = 4;
        for (uint256 i; i < r.plan.segments.length; ++i) capacity += r.plan.segments[i].segment.params.tokens.length;
        session.assets = new address[](capacity); session.baselines = new uint256[](capacity);
        payer = msg.sender; inputToken = r.tokenIn; inputLimit = maximum;
        inputDebited = r.tokenIn == address(0) ? maximum : 0;
        _track(session, r.tokenIn); _track(session, r.tokenOut); _track(session, wrappedNative); _track(session, address(0));
        _trackRoute(session, r.plan.segments);
        uint256 current = maximum;
        uint256 outReceived;
        bool charge = r.plan.feeNode != NO_FEE_NODE;
        bool inputFee = charge && r.plan.feeNode == 0;
        if (inputFee) {
            if (eo) {
                if (config.bps >= 10_000) revert FeeExceedsAmount(r.tokenIn, maximum, maximum);
                uint256 f = SwapMath.fee(maximum, config.bps);
                if (f >= maximum) revert FeeExceedsAmount(r.tokenIn, maximum, f);
                current = maximum - f;
            } else current -= _reserve(session, r.tokenIn, maximum, r.tokenIn != address(0));
        }
        for (uint256 i; i < r.plan.segments.length; ++i) {
            T.SegmentPlan memory step = r.plan.segments[i];
            bool last = i+1 == r.plan.segments.length;
            bool finalFee = charge && r.plan.feeNode == i+1;
            address receiver = last && !finalFee ? r.recipient : address(this);
            step.segment.params.recipient = receiver;
            uint256 budget = eo ? step.amountInMax : current;
            if (i == 0) {
                if (budget > current) budget = current;
            } else {
                uint256 available = _available(session, step.segment.params.tokens[0]);
                if (budget > available) budget = available;
            }
            if (budget == 0) revert InvalidAmount("amountIn", 0);
            (, uint256 got) = _run(session, step, budget, eo, i == 0 && r.tokenIn != address(0));
            session.initialInputProcessed = true;
            current = got;
            if (finalFee) current -= _reserve(session, step.segment.params.tokens[step.segment.params.tokens.length-1], got, false);
            if (last) {
                if (receiver == address(this)) outReceived = _sendMeasured(r.tokenOut, r.recipient, current);
                else outReceived = got;
            }
        }
        if (inputFee && eo) {
            uint256 unused = _available(session, r.tokenIn);
            if (r.tokenIn == address(0)) {
                uint256 wrappedUnused = _available(session, wrappedNative);
                unused += wrappedUnused < session.wrappedInputRemainder ? wrappedUnused : session.wrappedInputRemainder;
            }
            if (unused > inputDebited) revert InvalidAdapterData();
            uint256 tradeSpent = inputDebited-unused;
            uint256 gross = SwapMath.gross(tradeSpent,config.bps);
            _reserveAmount(session, r.tokenIn,gross-tradeSpent,r.tokenIn != address(0));
        }
        if (charge) (result.feeToken, result.feeReceived) = _settleFee(session);
        result.refunds = _refund(session);
        for (uint256 i; i < result.refunds.length; ++i) if (result.refunds[i].token == r.tokenIn) {
            result.inputRefundReceived += result.refunds[i].amount;
        }
        result.inputDebited = inputDebited;
        if (result.inputRefundReceived > inputDebited) revert InvalidAdapterData();
        result.amountInSpent = inputDebited - result.inputRefundReceived;
        result.amountOutReceived = outReceived;
        if (outReceived < (eo ? r.amount : r.limit)) revert InsufficientOutput(outReceived, eo ? r.amount : r.limit);
        if (inputDebited > maximum) revert InputLimitExceeded(inputDebited, maximum);
        for (uint256 i; i < session.assetCount; ++i) {
            uint256 b = SwapAssets.balance(session.assets[i], address(this));
            if (b != session.baselines[i]) revert AssetBalanceMismatch(session.assets[i], session.baselines[i], b);
        }
        emit Swap(payer, r.recipient, r.tokenIn, r.tokenOut, eo, inputDebited, result.inputRefundReceived, outReceived);
        delete payer; delete inputToken; delete inputLimit; delete inputDebited;
    }

    function _validatePlan(T.SwapRequest calldata r) private view {
        T.SegmentPlan[] calldata steps = r.plan.segments;
        _routeShape(steps, r.tokenIn, r.tokenOut, 0);
        bool exempt = config.bps == 0 || (isFeeToken(r.tokenIn) && isFeeToken(r.tokenOut));
        if (exempt) {
            if (r.plan.feeNode != NO_FEE_NODE) revert InvalidFeePlan("feeNode");
            return;
        }
        uint256 first = NO_FEE_NODE;
        for (uint256 i; i < steps.length; ++i) {
            address[] calldata tokens = steps[i].segment.params.tokens;
            for (uint256 j; j < tokens.length; ++j) if (first == NO_FEE_NODE && isFeeToken(tokens[j])) {
                if (j != 0 && j != tokens.length-1) revert InvalidFeePlan("feeNode");
                first = j == 0 ? i : i+1;
            }
        }
        if (r.plan.feeNode != first) revert InvalidFeePlan("feeNode");
    }
    function _routeShape(T.SegmentPlan[] calldata route, address start, address end, uint8 kind) private view {
        if (route.length == 0) revert EmptyRoute(kind);
        address expected = start;
        uint256 hop;
        for (uint256 i; i < route.length; ++i) {
            T.RouteSegment calldata segment = route[i].segment;
            if (segment.params.tokens.length < 2) revert EmptySegment(kind, i);
            if (segment.params.tokens.length != segment.params.hopData.length+1) revert InvalidAdapterData();
            if (segment.params.tokens[0] != expected) revert RouteTokenMismatch(kind, hop, expected, segment.params.tokens[0]);
            if (segment.adapter == address(0)) {
                if (segment.params.tokens.length != 2 || !_wrapPair(segment.params.tokens[0], segment.params.tokens[1])) revert InvalidAdapterData();
            } else if (segment.adapter.code.length == 0) revert InvalidContract(segment.adapter);
            expected = segment.params.tokens[segment.params.tokens.length-1];
            hop += segment.params.hopData.length;
        }
        if (expected != end) revert RouteEndpointMismatch(kind, start, route[0].segment.params.tokens[0], end, expected);
    }
    function _run(Session memory session, T.SegmentPlan memory step, uint256 budget, bool eo, bool fromPayer)
        private returns (uint256 spent, uint256 got)
    {
        T.SegmentParams memory s = step.segment.params;
        address token = s.tokens[0]; address out = s.tokens[s.tokens.length-1];
        uint256 fundingAmount = eo ? step.fundingAmount : budget;
        if (fundingAmount > budget) revert InputLimitExceeded(fundingAmount, budget);
        if (fundingAmount == 0) revert InvalidAmount("fundingAmount", 0);
        if (step.segment.adapter == address(0)) return _convert(session, s, eo ? step.amountOut : budget, budget, fromPayer);
        address adapter = step.segment.adapter;
        T.FundingPlan memory fp = ISwapAdapter(adapter).getFundingPlan(s, budget);
        if (fp.target == address(0) || fp.target == payer || fp.target == address(this)) revert InvalidAddress("fundingTarget", fp.target);
        if (fp.target.code.length == 0) revert InvalidContract(fp.target);
        uint256 beforeOut = SwapAssets.balance(out, s.recipient);
        uint256 beforeIn = SwapAssets.balance(token, address(this));
        uint256 beforePayerDebited = inputDebited;
        bool externalDebit = _externalDebit(fp);
        uint256 payerBalance;
        if (externalDebit) {
            if (!fromPayer || token == address(0) || token == out) revert InvalidAdapterData();
            payerBalance = SwapAssets.balance(token, payer);
        }
        activeAdapter = adapter; activeToken = token; activeSource = fromPayer ? payer : address(this);
        activeTarget = fp.target; activeBudget = budget; activeSpent = 0;
        activeBalanceFloor = fromPayer ? 0 : _floor(session, token);
        activeCallback = fp.mode == T.FundingMode.Callback && !externalDebit; activePaying = false;
        T.FundingReceipt memory receipt;
        uint256 callValue;
        if (externalDebit) { /* The official protocol pulls from the authenticated payer. */ }
        else if (fp.mode == T.FundingMode.Prepay) receipt = _pay(fundingAmount);
        else if (fp.mode == T.FundingMode.Native) {
            if (token != address(0) || fp.target != adapter || fromPayer) revert InvalidAdapterData();
            if (fundingAmount > _available(session, token)) revert InputLimitExceeded(fundingAmount, _available(session, token));
            activeSpent = fundingAmount; callValue = fundingAmount;
            receipt = T.FundingReceipt(fundingAmount, fundingAmount, fp.target.balance);
        } else if (fp.mode == T.FundingMode.Approval) {
            // Approval is only from this call's Executor inventory, never the user's allowance.
            if (token == address(0) || fromPayer) revert InvalidAdapterData();
            if (budget > _available(session, token)) revert InputLimitExceeded(budget, _available(session, token));
            SwapAssets.approve(token, fp.target, budget);
        } else if (token == address(0)) revert InvalidAdapterData();
        T.SegmentAmounts memory reported = eo
            ? ISwapAdapter(adapter).executeExactOutput{value: callValue}(s, step.amountOut, budget, receipt)
            : ISwapAdapter(adapter).executeExactInput{value: callValue}(s, budget, 0, receipt);
        if (fp.mode == T.FundingMode.Approval) SwapAssets.approve(token, fp.target, 0);
        if (externalDebit) {
            uint256 remaining = SwapAssets.balance(token, payer);
            if (remaining > payerBalance) revert InvalidBalanceDelta(token, payerBalance, remaining);
            activeSpent = payerBalance - remaining;
            if (activeSpent > budget) revert InputLimitExceeded(activeSpent, budget);
            _recordDebit(activeSpent);
        }
        uint256 paid = activeSpent;
        activeAdapter = address(0); activeToken = address(0); activeSource = address(0); activeTarget = address(0);
        activeBudget = 0; activeSpent = 0; activeBalanceFloor = 0; activeCallback = false; activePaying = false;
        uint256 afterIn = SwapAssets.balance(token, address(this));
        if (fromPayer) {
            if (afterIn < beforeIn || afterIn-beforeIn > paid) revert InvalidBalanceDelta(token, beforeIn, afterIn);
            spent = paid - (afterIn-beforeIn);
        } else {
            if (afterIn > beforeIn) revert InvalidBalanceDelta(token, beforeIn, afterIn);
            spent = beforeIn-afterIn;
        }
        if (spent > budget) revert InputLimitExceeded(spent, budget);
        if (reported.amountInSpent != spent) revert AdapterResultMismatch(adapter, token, reported.amountInSpent, spent);
        uint256 afterOut = SwapAssets.balance(out, s.recipient);
        uint256 correction = s.recipient == payer && out == inputToken ? inputDebited-beforePayerDebited : 0;
        if (afterOut+correction < beforeOut) revert InvalidBalanceDelta(out, beforeOut, afterOut);
        got = afterOut+correction-beforeOut;
        if (reported.amountOutReceived != got) revert AdapterResultMismatch(adapter, out, reported.amountOutReceived, got);
        if (eo && got < step.amountOut) revert InsufficientOutput(got, step.amountOut);
        if (session.wrappedInputRemainder != 0 && token == wrappedNative) {
            session.wrappedInputRemainder = spent >= session.wrappedInputRemainder ? 0 : session.wrappedInputRemainder-spent;
        }
    }

    function _externalDebit(T.FundingPlan memory fp) private view returns (bool) {
        return fp.mode == T.FundingMode.Callback && (fp.target == fourManagerV1 || fp.target == fourManagerV2);
    }
    function activePayer() external view returns (address) {
        if (!entered || msg.sender != activeAdapter) revert InvalidCallback(msg.sender);
        return payer;
    }

    function payActiveSegment(uint256 amount) external returns (T.FundingReceipt memory) {
        if (!entered || msg.sender != activeAdapter || !activeCallback || activePaying) revert InvalidCallback(msg.sender);
        return _pay(amount);
    }
    function _pay(uint256 amount) private returns (T.FundingReceipt memory receipt) {
        if (amount > activeBudget-activeSpent) revert InputLimitExceeded(activeSpent+amount, activeBudget);
        activeSpent += amount; // Reserve before the token can invoke external code.
        activePaying = true;
        uint256 sourceBefore = SwapAssets.balance(activeToken, activeSource);
        receipt.targetBaseline = SwapAssets.balance(activeToken, activeTarget);
        if (activeSource == payer) SwapAssets.pull(activeToken, payer, activeTarget, amount);
        else SwapAssets.send(activeToken, activeTarget, amount);
        uint256 sourceAfter = SwapAssets.balance(activeToken, activeSource);
        uint256 targetAfter = SwapAssets.balance(activeToken, activeTarget);
        if (sourceAfter > sourceBefore || targetAfter < receipt.targetBaseline) revert InvalidAdapterData();
        receipt.sourceDebit = sourceBefore-sourceAfter; receipt.received = targetAfter-receipt.targetBaseline;
        activeSpent = activeSpent-amount+receipt.sourceDebit;
        if (activeSpent > activeBudget) revert InputLimitExceeded(activeSpent, activeBudget);
        if (activeSource == payer) _recordDebit(receipt.sourceDebit);
        else if (sourceAfter < activeBalanceFloor) revert AssetBalanceMismatch(activeToken, activeBalanceFloor, sourceAfter);
        activePaying = false;
    }
    function _recordDebit(uint256 amount) private {
        inputDebited += amount;
        if (inputDebited > inputLimit) revert InputLimitExceeded(inputDebited, inputLimit);
    }
    function _convert(Session memory session, T.SegmentParams memory s, uint256 amount, uint256 budget, bool fromPayer)
        private returns (uint256 spent, uint256 got)
    {
        if (amount == 0 || amount > budget) revert InputLimitExceeded(amount, budget);
        if (fromPayer) {
            uint256 beforePayer = SwapAssets.balance(s.tokens[0], payer);
            SwapAssets.pull(s.tokens[0], payer, address(this), amount);
            _recordDebit(beforePayer-SwapAssets.balance(s.tokens[0], payer));
        }
        if (amount > _available(session, s.tokens[0])) revert InputLimitExceeded(amount, _available(session, s.tokens[0]));
        if (s.tokens[0] == address(0)) {
            IWrappedSwap(wrappedNative).deposit{value: amount}();
            if (inputToken == address(0) && !session.initialInputProcessed) session.wrappedInputRemainder += amount;
        } else IWrappedSwap(wrappedNative).withdraw(amount);
        got = s.recipient == address(this) ? amount : _sendMeasured(s.tokens[1], s.recipient, amount);
        if (s.recipient != address(this) && s.tokens[1] == wrappedNative && session.wrappedInputRemainder >= amount) session.wrappedInputRemainder -= amount;
        return (amount, got);
    }
    function _wrapPair(address a, address b) private view returns (bool) {
        return (a == address(0) && b == wrappedNative) || (b == address(0) && a == wrappedNative);
    }

    function _reserve(Session memory session, address token, uint256 amount, bool pullInput) private returns (uint256 f) {
        if (config.bps >= 10_000) revert FeeExceedsAmount(token, amount, amount);
        f = SwapMath.fee(amount, config.bps);
        if (f >= amount) revert FeeExceedsAmount(token, amount, f);
        _reserveAmount(session, token, f, pullInput);
    }
    function _reserveAmount(Session memory session, address token, uint256 amount, bool pullInput) private {
        if (session.reservedFee != 0) revert InvalidFeePlan("feeAmount");
        session.reservedToken = token;
        if (amount == 0) return;
        uint256 actual = amount;
        if (pullInput) {
            uint256 beforePayer = SwapAssets.balance(token, payer);
            uint256 beforeMain = SwapAssets.balance(token, address(this));
            SwapAssets.pull(token, payer, address(this), amount);
            _recordDebit(beforePayer-SwapAssets.balance(token, payer));
            actual = SwapAssets.balance(token, address(this))-beforeMain;
        } else if (amount > _available(session, token)) revert InputLimitExceeded(amount, _available(session, token));
        session.reservedToken = token; session.reservedFee = actual;
        if (actual == 0) revert InsufficientFeeReceived(token, 0, 1);
        if (token == wrappedNative && session.wrappedInputRemainder != 0) {
            session.wrappedInputRemainder = actual >= session.wrappedInputRemainder ? 0 : session.wrappedInputRemainder-actual;
        }
    }
    function _settleFee(Session memory session) private returns (address token, uint256 received) {
        uint256 amount = session.reservedFee; token = session.reservedToken; session.reservedFee = 0;
        if (amount == 0) return (token == address(0) ? wrappedNative : token, 0);
        if (token == address(0)) {
            IWrappedSwap(wrappedNative).deposit{value: amount}(); token = wrappedNative;
        }
        received = _sendMeasured(token, config.recipient, amount);
        if (received == 0) revert InsufficientFeeReceived(token, 0, 1);
        emit FeePaid(token, config.recipient, received);
    }

    function _trackRoute(Session memory session, T.SegmentPlan[] calldata route) private {
        for (uint256 i; i < route.length; ++i) for (uint256 j; j < route[i].segment.params.tokens.length; ++j) {
            _track(session, route[i].segment.params.tokens[j]);
        }
    }
    function _track(Session memory session, address token) private {
        for (uint256 i; i < session.assetCount; ++i) if (session.assets[i] == token) return;
        uint256 index = session.assetCount++;
        session.assets[index] = token;
        session.baselines[index] = SwapAssets.balance(token, address(this)) - (token == address(0) ? msg.value : 0);
    }
    function _floor(Session memory session, address token) private view returns (uint256) {
        for (uint256 i; i < session.assetCount; ++i) if (session.assets[i] == token) {
            return session.baselines[i] + (token == session.reservedToken ? session.reservedFee : 0);
        }
        revert UnsupportedAsset(token);
    }
    function _available(Session memory session, address token) private view returns (uint256) {
        uint256 floor = _floor(session, token); uint256 b = SwapAssets.balance(token, address(this));
        if (b < floor) revert AssetBalanceMismatch(token, floor, b);
        return b-floor;
    }
    function _sendMeasured(address token, address recipient, uint256 amount) private returns (uint256) {
        uint256 beforeBalance = SwapAssets.balance(token, recipient);
        SwapAssets.send(token, recipient, amount);
        uint256 afterBalance = SwapAssets.balance(token, recipient);
        if (afterBalance < beforeBalance) revert InvalidBalanceDelta(token, beforeBalance, afterBalance);
        return afterBalance-beforeBalance;
    }
    function _refund(Session memory session) private returns (T.AssetAmount[] memory refunds) {
        if (inputToken == address(0) && session.wrappedInputRemainder != 0) {
            uint256 remainder = _available(session, wrappedNative);
            if (remainder > session.wrappedInputRemainder) remainder = session.wrappedInputRemainder;
            if (remainder != 0) IWrappedSwap(wrappedNative).withdraw(remainder);
        }
        refunds = new T.AssetAmount[](session.assetCount);
        uint256 count;
        for (uint256 i; i < session.assetCount; ++i) {
            uint256 amount = _available(session, session.assets[i]);
            if (amount == 0) continue;
            uint256 received = _sendMeasured(session.assets[i], payer, amount);
            refunds[count++] = T.AssetAmount(session.assets[i], received);
            emit Refunded(payer, session.assets[i], received);
        }
        assembly ("memory-safe") { mstore(refunds, count) }
    }
    receive() external payable { if (!entered) revert UnauthorizedCaller(msg.sender); }
}
