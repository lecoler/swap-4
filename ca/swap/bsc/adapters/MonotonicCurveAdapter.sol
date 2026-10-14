// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {CurveAdapterBase} from "../../robinhood/adapters/CurveAdapterBase.sol";
import "../../robinhood/SwapErrors.sol";

/// EO inversion for official curve APIs that expose EI only. Returns a verified
/// upper bound, with the same one-ppm stopping criterion as the existing BSC engine.
abstract contract MonotonicCurveAdapter is CurveAdapterBase {
    constructor(address e) CurveAdapterBase(e) {}
    function probeInput(Market calldata m, uint256 input) external returns (uint256) {
        if (msg.sender != address(this)) revert InvalidCallback(msg.sender);
        return _input(m, input);
    }
    function _tryInput(Market memory m, uint256 input) private returns (bool, uint256) {
        try this.probeInput(m,input) returns (uint256 output) { return (true,output); }
        catch { return (false,0); }
    }
    function _output(Market memory m, uint256 target) internal virtual override returns (uint256 input, uint256 output) {
        if (target == 0) revert InvalidAmount("amountOut",0);
        uint256 probe = target;
        bool usable;
        for (uint256 i; i < 8; ++i) {
            (bool ok,uint256 got) = _tryInput(m,probe);
            if (ok) { output=got; usable=true; break; }
            probe = probe / 1000; if (probe == 0) probe = 1;
        }
        if (!usable) revert QuoteUnavailable(m.token,m.quoteToken,0);
        uint256 low;
        if (output >= target) {
            input = probe;
            // Output units may differ by many orders of magnitude from input
            // units. Tighten the upper bracket before a bounded binary search.
            for (uint256 i; i < 24 && input > 1; ++i) {
                uint256 smaller = input / 1000;
                if (smaller == 0) smaller = 1;
                (bool ok,uint256 got) = _tryInput(m,smaller);
                if (!ok || got < target) { low = smaller; break; }
                input = smaller; output = got;
            }
        }
        else {
            low=probe;
            if (probe > type(uint256).max / target) revert InvalidAmount("amountOut",target);
            uint256 guess=output==0 ? probe*1000 : probe*target/output+1;
            for (uint256 i; i < 20; ++i) {
                (bool ok,uint256 got)=_tryInput(m,guess);
                // A capacity-reverting estimate can still bracket a reachable
                // target. Shrink that upper bound instead of rejecting EO.
                if (!ok) { input=guess; break; }
                if (got>=target) { input=guess; output=got; break; }
                low=guess; guess*=2;
            }
        }
        if (input==0) revert InsufficientOutput(output,target);
        for (uint256 i; i<24 && input>low+1; ++i) {
            if (input-low<=input/1_000_000) break;
            uint256 mid=low+(input-low)/2;
            (bool ok,uint256 got)=_tryInput(m,mid);
            if (!ok || got>=target) { input=mid; if(ok)output=got; } else low=mid;
        }
        output=_input(m,input);
        if(output<target) revert InsufficientOutput(output,target);
    }
}
