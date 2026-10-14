// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {SwapTypes as T, ISwapFunding} from "../SwapTypes.sol";
import {SwapAssets} from "../SwapAssets.sol";
import {SwapMath} from "../SwapMath.sol";
import {AdapterBase} from "../adapters/AdapterBase.sol";
import {UniswapV4Adapter as V4} from "../adapters/UniswapV4Adapter.sol";
import {SwapExecutor} from "../SwapExecutor.sol";

contract MockToken {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint16 public tax;
    bool public rejectZeroTransfer;
    address public restrictedSender;
    constructor(uint16 tax_) { tax = tax_; }
    function mint(address to, uint256 amount) external { balanceOf[to] += amount; }
    function setRejectZeroTransfer(bool value) external { rejectZeroTransfer = value; }
    function setTax(uint16 t) external { tax = t; }
    function setRestrictedSender(address s) external { restrictedSender = s; }
    function approve(address to, uint256 amount) external returns (bool) { allowance[msg.sender][to] = amount; return true; }
    function transfer(address to, uint256 amount) external returns (bool) { _transfer(msg.sender, to, amount); return true; }
    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 a = allowance[from][msg.sender]; require(a >= amount, "allowance");
        if (a != type(uint256).max) allowance[from][msg.sender] = a-amount;
        _transfer(from, to, amount); return true;
    }
    function _transfer(address from, address to, uint256 amount) internal virtual {
        require(!rejectZeroTransfer || amount != 0, "zero transfer");
        require(from != restrictedSender || restrictedSender == address(0), "restricted");
        balanceOf[from] -= amount; balanceOf[to] += amount-amount*tax/10000;
    }
}
contract MockWrapped is MockToken(0) {
    function deposit() external payable { balanceOf[msg.sender] += msg.value; }
    function withdraw(uint256 amount) external { balanceOf[msg.sender] -= amount; (bool ok,) = msg.sender.call{value:amount}(""); require(ok); }
    receive() external payable { balanceOf[msg.sender] += msg.value; }
}
contract MockPair {
    address public immutable factory;
    address public immutable token0;
    address public immutable token1;
    uint112 private reserve0;
    uint112 private reserve1;
    uint16 public feeBps = 30;
    constructor(address a, address b) { factory = msg.sender; token0 = a; token1 = b; }
    function sync() external { _sync(); }
    function setFeeBps(uint16 value) external { require(value < 10000); feeBps=value; }
    function _sync() private {
        reserve0 = uint112(MockToken(token0).balanceOf(address(this)));
        reserve1 = uint112(MockToken(token1).balanceOf(address(this)));
    }
    function getReserves() external view returns (uint112, uint112, uint32) { return (reserve0, reserve1, 0); }
    function swap(uint256 a, uint256 b, address to, bytes calldata) external {
        require(a < reserve0 && b < reserve1 && a+b != 0, "liquidity");
        if (a != 0) MockToken(token0).transfer(to, a);
        if (b != 0) MockToken(token1).transfer(to, b);
        uint256 b0 = MockToken(token0).balanceOf(address(this));
        uint256 b1 = MockToken(token1).balanceOf(address(this));
        uint256 in0 = b0 > reserve0-a ? b0-(reserve0-a) : 0;
        uint256 in1 = b1 > reserve1-b ? b1-(reserve1-b) : 0;
        require((b0*10000-in0*feeBps)*(b1*10000-in1*feeBps) >= uint256(reserve0)*reserve1*1e8, "K");
        _sync();
    }
}
contract MockFactory {
    mapping(address => mapping(address => address)) public getPair;
    function createPair(address a, address b) external returns (address p) {
        (address x, address y) = a < b ? (a,b) : (b,a);
        p = address(new MockPair(x,y)); getPair[a][b] = p; getPair[b][a] = p;
    }
}
contract MockV4State {
    bool private brokenDepth;
    function setBrokenDepth(bool value) external { brokenDepth=value; }
    mapping(bytes32 => uint160) public prices;
    mapping(bytes32 => uint128) public liquidity;
    function set(T.PoolKey calldata key, uint160 price) external { prices[keccak256(abi.encode(key))] = price; }
    function setLiquidity(T.PoolKey calldata key, uint128 amount) external { liquidity[keccak256(abi.encode(key))] = amount; }
    function getSlot0(bytes32 id) external view returns (uint160, int24, uint24, uint24) { return (prices[id], 0, 0, 0); }
    function getLiquidity(bytes32 id) external view returns (uint128) { require(!brokenDepth,"depth unavailable");return liquidity[id]; }
}

contract MockPoolKeys {
    mapping(bytes25 => T.PoolKey) public poolKeys;
    function set(T.PoolKey calldata key) external { poolKeys[bytes25(keccak256(abi.encode(key)))] = key; }
}

contract MockIdentityV3 {
    address public immutable token0;
    address public immutable token1;
    address public immutable factory;
    uint24 public constant fee = 500;
    constructor(address a, address b) { token0=a; token1=b; factory=msg.sender; }
    function liquidity() external pure returns(uint128) { return 1000; }
    function slot0() external pure returns(uint160,int24,uint16,uint16,uint16,uint8,bool) { return (1<<96,-10,0,0,0,0,true); }
}

// Independent standard-layout manager, with malformed batch modes to exercise
// the fallback path without changing the individual StateView getters.
contract MockV4DiscoveryManager {
    function setSlot0(bytes32 id, uint256 value) external {
        bytes32 slot = keccak256(abi.encode(id, uint256(6)));
        assembly ("memory-safe") { sstore(slot, value) }
    }
    uint256 private batchMode;
    mapping(bytes32=>bool) private depthSlots;
    function setBatchMode(uint256 mode) external { batchMode=mode; }
    function set(T.PoolKey calldata key,uint160 price,uint128 liquidity) external {
        bytes32 slot=keccak256(abi.encode(keccak256(abi.encode(key)),uint256(6)));
        assembly("memory-safe"){sstore(slot,price)sstore(add(slot,3),liquidity)}
        depthSlots[bytes32(uint256(slot)+3)]=true;
    }
    function word(bytes32 slot) external view returns(bytes32 value){assembly("memory-safe"){value:=sload(slot)}}
    function extsload(bytes32[] calldata slots) external view returns(bytes32[] memory values){
        if(batchMode==1)revert("batch unavailable");
        if(batchMode==2)assembly("memory-safe"){mstore(0,32)return(0,32)}
        if(batchMode==3)assembly("memory-safe"){mstore(0,64)mstore(32,0)return(0,64)}
        require(slots.length!=0,"empty batch");
        if(batchMode==4&&depthSlots[slots[0]])revert("batch depth unavailable");
        values=new bytes32[](slots.length);
        for(uint256 i;i<slots.length;++i){bytes32 slot=slots[i];assembly("memory-safe"){mstore(add(add(values,32),mul(i,32)),sload(slot))}}
    }
}
contract MockV4DiscoveryView {
    MockV4DiscoveryManager public immutable poolManager;
    bool private brokenDepth;
    constructor(address manager){poolManager=MockV4DiscoveryManager(manager);}
    function setBrokenDepth(bool value) external {brokenDepth=value;}
    function getSlot0(bytes32 id) external view returns(uint160,int24,uint24,uint24){
        return(uint160(uint256(poolManager.word(keccak256(abi.encode(id,uint256(6)))))),0,0,0);
    }
    function getLiquidity(bytes32 id) external view returns(uint128){
        require(!brokenDepth,"depth unavailable");
        return uint128(uint256(poolManager.word(bytes32(uint256(keccak256(abi.encode(id,uint256(6))))+3))));
    }
}

contract MockDepthFailure {
    uint256 private mode;
    function setMode(uint256 value) external { mode=value; }
    fallback() external {
        uint256 m=mode;
        if(m==0)revert("unreadable");
        if(m==1)assembly("memory-safe"){mstore(0,1)return(0,31)}
        if(m==2)assembly("memory-safe"){mstore(0,not(0))return(0,224)}
        if(m==3)assembly("memory-safe"){for {} 1 {} {}}
        if(m==4)assembly("memory-safe"){mstore(0,1)return(0,160000)}
    }
}

contract MockTaxQuoterFailure {
    address public immutable executor;
    bytes private reason;
    bool private burn;
    constructor(address executor_) { executor = executor_; }
    function setFailure(bytes calldata reason_, bool burn_) external { reason = reason_; burn = burn_; }
    fallback() external {
        if (burn) assembly ("memory-safe") { for {} 1 {} {} }
        bytes memory data = reason;
        assembly ("memory-safe") { revert(add(data, 32), mload(data)) }
    }
}

contract MockRepeatedSwaps {
    function run(address executor,T.SwapRequest calldata request) external {
        MockToken(request.tokenIn).approve(executor,type(uint256).max);
        for(uint256 i;i<2;++i)SwapExecutor(payable(executor)).swapExactInput(request);
    }
}

contract MockV4QuoteAdapter {
    function getQuoteScope(T.SegmentParams calldata s) external pure returns(bytes32[] memory ids,address[] memory hooks){
        ids=new bytes32[](s.hopData.length);hooks=new address[](s.hopData.length);
        for(uint256 i;i<ids.length;++i){
            T.PoolKey memory k=abi.decode(s.hopData[i],(T.V4Hop)).key;
            ids[i]=keccak256(abi.encode(k));hooks[i]=k.hooks;
        }
    }
    function quoteExactInput(T.SegmentParams calldata s,uint256 x) external pure returns(T.SegmentAmounts memory){
        T.PoolKey memory k=abi.decode(s.hopData[0],(T.V4Hop)).key;
        return T.SegmentAmounts(x,x*(k.fee==75?100:k.hooks==address(0)?1:2),new T.AssetAmount[](0));
    }
    function quoteExactOutput(T.SegmentParams calldata s,uint256 x) external pure returns(T.SegmentAmounts memory){
        T.PoolKey memory k=abi.decode(s.hopData[0],(T.V4Hop)).key;
        uint256 rate=k.fee==75?100:k.hooks==address(0)?1:2;
        return T.SegmentAmounts((x+rate-1)/rate,x,new T.AssetAmount[](0));
    }
}

// Checks the official V4Router traversal independently of the adapter encoder.
// This fixture tests payload compatibility, not real pool pricing or settlement.
contract MockV4PathRouter {
    error CombinedQuoteReached();
    bool private partialLast;
    function setPartialLast(bool value) external { partialLast=value; }
    error PoolNotInitialized();
    error RouterQuoteDeltas(int256[] deltas);
    mapping(bytes32=>bool) private pools;
    function setPool(T.PoolKey calldata key) external { pools[keccak256(abi.encode(key))]=true; }
    function execute(bytes calldata commands,bytes[] calldata inputs,uint256) external payable {
        require(keccak256(commands)==keccak256(hex"10")&&inputs.length==1);
        (bytes memory actions,bytes[] memory params)=abi.decode(inputs[0],(bytes,bytes[]));
        bool eo=actions[0]==bytes1(0x09);address current;uint256 amount;V4.PathKey[] memory path;
        if(eo){V4.ExactOutputParams memory p=abi.decode(params[0],(V4.ExactOutputParams));current=p.currencyOut;amount=p.amountOut;path=p.path;}
        else{V4.ExactInputParams memory p=abi.decode(params[0],(V4.ExactInputParams));current=p.currencyIn;amount=p.amountIn;path=p.path;}
        if(eo&&partialLast&&path.length>1)revert CombinedQuoteReached();
        for(uint256 j;j<path.length;++j){
            V4.PathKey memory next=path[eo?path.length-1-j:j];
            (address a,address b)=current<next.intermediateCurrency?(current,next.intermediateCurrency):(next.intermediateCurrency,current);
            T.PoolKey memory key=T.PoolKey(a,b,next.fee,next.tickSpacing,next.hooks);
            if(!pools[keccak256(abi.encode(key))])revert PoolNotInitialized();
            current=next.intermediateCurrency;
        }
        int256[] memory delta=new int256[](path.length+1);
        delta[0]=-int256(amount*(eo?2:1));delta[path.length]=int256(amount*(eo?1:2));
        if(eo&&partialLast)delta[path.length]=int256(amount/2);
        revert RouterQuoteDeltas(delta);
    }
}
contract MathHarness {
    function gross(uint256 x, uint256 bps) external pure returns (uint256) { return SwapMath.gross(x,bps); }
    function fee(uint256 x, uint256 bps) external pure returns (uint256) { return SwapMath.fee(x,bps); }
}
contract MockCallbackAdapter is AdapterBase {
    uint256 public extraPull;
    bool public lie;
    constructor(address e) AdapterBase(e) {}
    function configure(uint256 extra, bool lying) external { extraPull = extra; lie = lying; }
    function getFundingPlan(T.SegmentParams calldata, uint256) external view returns (T.FundingPlan memory) {
        return T.FundingPlan(T.FundingMode.Callback, address(this));
    }
    function getQuoteScope(T.SegmentParams calldata s) external view virtual returns (bytes32[] memory ids,address[] memory hooks) {
        ids = new bytes32[](s.hopData.length); hooks = new address[](0);
        for(uint256 i;i<ids.length;++i) ids[i] = keccak256(abi.encode(address(this),s.hopData[i]));
    }
    function quoteExactInput(T.SegmentParams calldata, uint256 x) external pure returns (T.SegmentAmounts memory) { return _result(x,x); }
    function quoteExactOutput(T.SegmentParams calldata, uint256 x) external pure returns (T.SegmentAmounts memory) { return _result(x,x); }
    function executeExactInput(T.SegmentParams calldata s, uint256 amount, uint256, T.FundingReceipt calldata)
        external payable onlyExecutor returns (T.SegmentAmounts memory) { return _exec(s,amount); }
    function executeExactOutput(T.SegmentParams calldata s, uint256 amount, uint256, T.FundingReceipt calldata)
        external payable onlyExecutor returns (T.SegmentAmounts memory) { return _exec(s,amount); }
    function _exec(T.SegmentParams calldata s, uint256 amount) private returns (T.SegmentAmounts memory) {
        T.FundingReceipt memory f = ISwapFunding(executor).payActiveSegment(amount);
        if (extraPull != 0) ISwapFunding(executor).payActiveSegment(extraPull);
        MockToken(s.tokens[s.tokens.length-1]).mint(s.recipient, amount);
        return _result(f.sourceDebit, lie ? amount+1 : amount);
    }
}

interface IV3MockCallback { function uniswapV3SwapCallback(int256,int256,bytes calldata) external; }
contract MockV3Pool {
    uint128 public liquidity = 1;
    function setLiquidity(uint128 value) external { liquidity = value; }
    address public immutable factory;
    address public immutable token0;
    address public immutable token1;
    constructor(address a,address b){factory=msg.sender;token0=a;token1=b;}
    function slot0() external pure returns(uint160,int24,uint16,uint16,uint16,uint8,bool){return(1,0,0,0,0,0,true);}
    function swap(address recipient,bool z,int256 amount,uint160,bytes calldata data) external returns(int256 a,int256 b){
        uint256 exact=uint256(amount>0?amount:-amount);
        address input=z?token0:token1;address output=z?token1:token0;
        uint256 beforeIn=MockToken(input).balanceOf(address(this));
        MockToken(output).transfer(recipient,exact);
        a=z?int256(exact):-int256(exact);b=-a;
        IV3MockCallback(msg.sender).uniswapV3SwapCallback(a,b,data);
        require(MockToken(input).balanceOf(address(this))>=beforeIn+exact,"debt");
    }
}
contract MockV3Factory {
    mapping(address=>mapping(address=>mapping(uint24=>address))) public getPool;
    function createPool(address a,address b,uint24 fee) external returns(address p){
        (address x,address y)=a<b?(a,b):(b,a);p=address(new MockV3Pool(x,y));getPool[a][b][fee]=p;getPool[b][a][fee]=p;
    }
}
contract MockV3Quoter {
    function quoteExactInput(bytes calldata,uint256 amount) external pure returns(uint256,uint160[] memory,uint32[] memory,uint256){return(amount,new uint160[](0),new uint32[](0),0);}
    function quoteExactOutput(bytes calldata,uint256 amount) external pure returns(uint256,uint160[] memory,uint32[] memory,uint256){return(amount,new uint160[](0),new uint32[](0),0);}
}
contract MockHookAdapter is MockCallbackAdapter {
    constructor(address e) MockCallbackAdapter(e){}
    function getQuoteScope(T.SegmentParams calldata s) external view override returns(bytes32[] memory ids,address[] memory hooks){
        ids=new bytes32[](s.hopData.length);hooks=new address[](1);hooks[0]=address(this);
        for(uint256 i;i<ids.length;++i)ids[i]=keccak256(abi.encode(s.hopData[i]));
    }
}

contract MockLargeRevertAdapter {
    function getQuoteScope(T.SegmentParams calldata s) external pure returns(bytes32[] memory ids,address[] memory hooks){
        ids=new bytes32[](s.hopData.length);hooks=new address[](0);
        for(uint256 i;i<ids.length;++i)ids[i]=keccak256(s.hopData[i]);
    }
    function quoteExactInput(T.SegmentParams calldata,uint256) external pure returns(T.SegmentAmounts memory){
        bytes memory data=new bytes(160_000);
        assembly("memory-safe"){revert(add(data,32),mload(data))}
    }
}
