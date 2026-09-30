// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MockToken} from "./Mocks.sol";
import {SwapAssets} from "../SwapAssets.sol";
import {CurveAdapterBase} from "../adapters/CurveAdapterBase.sol";
import {SwapTypes as T} from "../SwapTypes.sol";

contract CurveTestToken is MockToken(0) {
    uint8 public immutable decimals;
    address public curve;
    constructor(uint8 d) { decimals = d; }
    function setCurve(address c) external { curve = c; }
}
contract CurveTestFactory {
    mapping(address => address) public curves;
    mapping(address => address) public quotes;
    function set(address t,address c,address q) external { curves[t]=c;quotes[t]=q; }
    function getLaunchedToken(address t) external view returns(uint256[15] memory v) {
        v[0]=uint160(t);v[1]=uint160(curves[t]);v[4]=uint160(quotes[t]);v[14]=curves[t]==address(0)?0:1;
    }
}
contract CurveTestPonsState {
    address public immutable factory;
    address public immutable token;
    address public immutable pairToken;
    uint256 public q=10000;
    uint256 public t=10000;
    uint256 public realQuoteReserve=10000;
    uint256 public sellableTokens=9000;
    uint256 public feeBps;
    uint256 public creatorTaxBps;
    bool public graduated;
    bool public readyToGraduate;
    constructor(address f,address a,address b) { factory=f;token=a;pairToken=b; }
    function getReserves() external view returns(uint256,uint256) { return(q,t); }
    function configure(uint256 q_,uint256 t_,uint256 f,uint256 c,uint256 cap) external { q=q_;t=t_;feeBps=f;creatorTaxBps=c;sellableTokens=cap;realQuoteReserve=q_; }
    function setGraduated(bool v) external { graduated=v; }
}

// Base accounting fixture deliberately uses a linear protocol, independent of either curve's math.
contract CurveTestProtocol {
    uint256 public retained;
    address public reenter;
    bytes public reenterData;
    bool public reentryRejected;
    receive() external payable {}
    function setRetained(uint256 v) external { retained=v; }
    function attack(address target,bytes calldata payload) external { reenter=target;reenterData=payload; }
    function swap(address input,address output,uint256 amount,address recipient) external payable returns(uint256 out) {
        uint256 got=msg.value;
        if(input!=address(0)) { uint256 beforeIn=SwapAssets.balance(input,address(this));SwapAssets.pull(input,msg.sender,address(this),amount);got=SwapAssets.balance(input,address(this))-beforeIn; }
        uint256 consumed=retained==0||retained>got?got:retained;
        out=consumed*2;
        if(reenter!=address(0)) { (bool ok,)=reenter.call(reenterData);reentryRejected=!ok; }
        SwapAssets.send(output,recipient,out);SwapAssets.send(input,msg.sender,got-consumed);
    }
}
contract CurveAccountingHarness is CurveAdapterBase {
    address public immutable protocol;
    bool public immutable forward;
    constructor(address e,address p,bool f) CurveAdapterBase(e) { protocol=p;forward=f; }
    function _market(T.SegmentParams calldata s) internal view override returns(Market memory) {
        _curveShape(s);return Market(protocol,s.tokens[1],s.tokens[0],false,forward,"");
    }
    function _input(Market memory,uint256 amount) internal view override returns(uint256) {
        uint256 cap=CurveTestProtocol(payable(protocol)).retained();return (cap!=0&&cap<amount?cap:amount)*2;
    }
    function _output(Market memory,uint256 amount) internal pure override returns(uint256,uint256) { return ((amount+1)/2,(amount+1)/2*2); }
    function _swap(Market memory m,uint256 amount,uint256,address recipient) internal override returns(uint256) {
        return CurveTestProtocol(payable(protocol)).swap{value:m.quoteToken==address(0)?amount:0}(m.quoteToken,m.token,amount,recipient);
    }
}

// Recorded official Portal observations at block 0x48fb7cf; no curve formula is duplicated here.
contract FlapRecordedPortal {
    struct Input { address inputToken; address outputToken; uint256 inputAmount; }
    function getTokenV8Safe(address) external pure returns(uint256[18] memory v) {
        v[0]=1;v[1]=84444736685845238;v[2]=46661818290904868584169273;v[3]=1889354767;v[4]=6;
        v[5]=1918979700000000000;v[6]=107036752000000000000000000;v[7]=2124381054241934400000000000;
        v[8]=800000000000000000000000000;v[12]=200;v[13]=200;v[15]=16888947337169047;
    }
    function getFeeRate() external pure returns(uint256,uint256) { return (100,100); }
    function enableTaxOnBondingCurve() external pure returns(bool) { return true; }
    function quoteExactInput(Input calldata q) external pure returns(uint256) {
        if(q.inputToken==address(0)) {
            if(q.inputAmount==49598808890492)return 25463555136560626735592;
            if(q.inputAmount==49598808890491)return 25463555136560097479790;
        }else {
            if(q.inputAmount==6314923459363147255864)return 11573127901769;
            if(q.inputAmount==6314923459363147255863)return 11573127901768;
        }
        revert("UNRECORDED_INPUT");
    }
}
