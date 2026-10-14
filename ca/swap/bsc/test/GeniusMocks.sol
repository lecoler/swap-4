// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {CurveTestToken,CurveTestPonsState} from "../../robinhood/test/CurveMocks.sol";
import {SwapAssets} from "../../robinhood/SwapAssets.sol";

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
    function buy(uint256 input,uint256 minOut,address recipient) external payable returns(uint256 out) {
        uint256 snipe=currentSnipeTaxBps(recipient);uint256 cap=9900-feeBps-creatorTaxBps;if(snipe>cap)snipe=cap;
        uint256 net=input-input*feeBps/10000-input*creatorTaxBps/10000-input*snipe/10000;
        out=net*t/(q+net);uint256 spent=input;
        if(out>sellableTokens){out=sellableTokens;net=out*q/(t-out)+1;uint256 d=10000-feeBps-creatorTaxBps-snipe;spent=(net*10000+d-1)/d;if(spent>input)spent=input;}
        require(spent*minOut<=input*out,"price bound");
        if(pairToken==address(0)) require(msg.value==input);else SwapAssets.pull(pairToken,msg.sender,address(this),input);
        q+=net;t-=out;realQuoteReserve+=net;sellableTokens-=out;
        SwapAssets.send(token,recipient,out);SwapAssets.send(pairToken,msg.sender,input-spent);
    }
    function sell(uint256 input,uint256 minOut,address recipient) external returns(uint256 out) {
        uint256 gross=input*q/(t+input);require(gross<=realQuoteReserve,"reserve");out=gross-gross*feeBps/10000-gross*creatorTaxBps/10000;
        require(out>=minOut,"minimum");SwapAssets.pull(token,msg.sender,address(this),input);
        q-=gross;t+=input;realQuoteReserve-=gross;sellableTokens+=input;SwapAssets.send(pairToken,recipient,out);
    }
    receive() external payable {}
}
