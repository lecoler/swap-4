// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {CurveTestToken,CurveTestPonsState} from "../../robinhood/test/CurveMocks.sol";
import {SwapAssets} from "../../robinhood/SwapAssets.sol";
import {IGeniusFactory as G} from "../interfaces/Genius.sol";

contract GeniusTestToken is CurveTestToken(18) {
    address public launchFactory;
    function setFactory(address f) external {launchFactory=f;}
}
/// Independent implementation of the published CP curve and separately rounded fees.
contract GeniusTestCurve is CurveTestPonsState {
    address public taxedRecipient;
    uint256 public snipeBps;
    uint256 public graduationThreshold=100000;
    constructor(address f,address a,address b) CurveTestPonsState(f,a,b) {}
    function setSnipe(address a,uint256 b) external {taxedRecipient=a;snipeBps=b;}
    function currentSnipeTaxBps(address a) public view returns(uint256) {return a==taxedRecipient?snipeBps:0;}
    function _creator(bool) internal view virtual returns(uint256){return creatorTaxBps;}
    function _afterFees(uint256 input,uint256 creator,uint256 snipe) internal view virtual returns(uint256){return input-input*feeBps/10000-input*creator/10000-input*snipe/10000;}
    function buy(uint256 input,uint256 minOut,address recipient) external payable returns(uint256 out) {
        uint256 creator=_creator(true);
        uint256 snipe=currentSnipeTaxBps(recipient);uint256 cap=9900-feeBps-creator;if(snipe>cap)snipe=cap;
        uint256 net=_afterFees(input,creator,snipe);
        out=net*t/(q+net);uint256 spent=input;
        if(out>sellableTokens){out=sellableTokens;net=out*q/(t-out)+1;uint256 d=10000-feeBps-creator-snipe;spent=(net*10000+d-1)/d;if(spent>input)spent=input;}
        require(spent*minOut<=input*out,"price bound");
        if(pairToken==address(0)) require(msg.value==input);else SwapAssets.pull(pairToken,msg.sender,address(this),input);
        q+=net;t-=out;realQuoteReserve+=net;sellableTokens-=out;
        SwapAssets.send(token,recipient,out);SwapAssets.send(pairToken,msg.sender,input-spent);
    }
    function sell(uint256 input,uint256 minOut,address recipient) external returns(uint256 out) {
        uint256 gross=input*q/(t+input);require(gross<=realQuoteReserve,"reserve");out=_afterFees(gross,_creator(false),0);
        require(out>=minOut,"minimum");SwapAssets.pull(token,msg.sender,address(this),input);
        q-=gross;t+=input;realQuoteReserve-=gross;sellableTokens+=input;SwapAssets.send(pairToken,recipient,out);
    }
    receive() external payable {}
}

contract GeniusConfigurableTestCurve is GeniusTestCurve {
    uint256 public maxTotalBps=9900;
    uint16 public buyBps;
    uint16 public sellBps;
    bool public expired;
    constructor(address f,address a,address b) GeniusTestCurve(f,a,b) {}
    function terms(uint16 buy_,uint16 sell_,bool expired_) external {buyBps=buy_;sellBps=sell_;expired=expired_;}
    function creatorRate(bool buy_) public view returns(uint16){return expired?0:buy_?buyBps:sellBps;}
    function _creator(bool buy_) internal view override returns(uint256){return creatorRate(buy_);}
    function _afterFees(uint256 input,uint256 creator,uint256 snipe) internal view override returns(uint256){return input-input*(feeBps+creator+snipe)/10000;}
}

contract GeniusGraduatedTestFactory {
    G.Launch private launch;
    G.Key private key;
    function set(address token,address curve,address quote,G.Key calldata k) external {
        launch.token=token;launch.curve=curve;launch.pairToken=quote;launch.exists=true;launch.phase=2;key=k;
    }
    function getLaunchedToken(address) external view returns(G.Launch memory){return launch;}
    function poolKeyFor(address) external view returns(G.Key memory){return key;}
    function poolIdFor(address) external view returns(bytes32){return keccak256(abi.encode(key));}
}
contract GeniusConfigurableTestHook {
    struct Registration { address token; address quote; address processor; bytes32 policyHash; uint16 platformBps; uint16 buyBps; uint16 sellBps; uint48 expiresAt; }
    mapping(bytes32=>Registration) public registrations;
    function set(bytes32 id,Registration calldata r) external {registrations[id]=r;}
}
