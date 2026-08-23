// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

library UnifiedV7Types {
    struct Leg {
        uint8 protocolType;
        bytes32 venueKey;
        address adapter;
        address tokenIn;
        address tokenOut;
        address pool;
        uint24 fee;
        bytes adapterData;
        uint8 poolHops;
    }

    struct Route {
        Leg[] legs;
        uint8 poolHopCount;
        bytes32 routeHash;
    }

    struct ExecutionPlan {
        Route mainRoute;
        Route feeRoute;
        address feeAnchor;
        address feeSettlement;
        uint256 sourceFeeAmount;
        uint256 expectedUserAmountOut;
        uint256 userAmountOutMin;
        uint256 expectedSettledFee;
        uint256 feeAmountOutMin;
        uint256 behaviorFlags;
        bytes32 planHash;
    }

    struct ExactInputRequest {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint16 slippageBps;
    }

    struct ChildRoutingHint {
        address childToken;
        address router;
        address[] baseTokens;
    }
}

interface IUnifiedV7QuoteFacade {
    function quoteBestExactInputV7(UnifiedV7Types.ExactInputRequest calldata request)
        external
        returns (bool ok, UnifiedV7Types.ExecutionPlan memory plan, bytes32 reason);

    function quoteCachedExactInputV7(
        UnifiedV7Types.ExactInputRequest calldata request,
        UnifiedV7Types.ExecutionPlan calldata cachedPlan
    ) external returns (bool ok, UnifiedV7Types.ExecutionPlan memory plan, bytes32 reason);

    function quoteChildExactInputV7(
        UnifiedV7Types.ExactInputRequest calldata request,
        UnifiedV7Types.ChildRoutingHint[] calldata hints
    ) external returns (bool ok, UnifiedV7Types.ExecutionPlan memory plan, bytes32 reason);
}

interface IUnifiedV7Executor {
    function swapExactInputV7(
        UnifiedV7Types.ExactInputRequest calldata request,
        UnifiedV7Types.ExecutionPlan calldata plan,
        address recipient,
        uint256 userMinOut,
        uint256 attemptGasLimit
    ) external payable returns (uint256 amountOut);
}

interface IERC20Minimal {
    function balanceOf(address account) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address recipient, uint256 amount) external returns (bool);
    function decimals() external view returns (uint8);
}

library FullMathV1 {
    function mulDiv(uint256 x, uint256 y, uint256 denominator) internal pure returns (uint256 result) {
        unchecked {
            uint256 prod0;
            uint256 prod1;
            assembly {
                let mm := mulmod(x, y, not(0))
                prod0 := mul(x, y)
                prod1 := sub(sub(mm, prod0), lt(mm, prod0))
            }
            if (prod1 == 0) return prod0 / denominator;
            require(denominator > prod1, "MULDIV_OVERFLOW");

            uint256 remainder;
            assembly {
                remainder := mulmod(x, y, denominator)
                prod1 := sub(prod1, gt(remainder, prod0))
                prod0 := sub(prod0, remainder)
            }
            uint256 twos = denominator & (~denominator + 1);
            assembly {
                denominator := div(denominator, twos)
                prod0 := div(prod0, twos)
                twos := add(div(sub(0, twos), twos), 1)
            }
            prod0 |= prod1 * twos;
            uint256 inverse = (3 * denominator) ^ 2;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            inverse *= 2 - denominator * inverse;
            result = prod0 * inverse;
        }
    }
}

library SafeTokenV1 {
    function safeApprove(address token, address spender, uint256 amount) internal returns (bool) {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(IERC20Minimal.approve.selector, spender, amount));
        return ok && (data.length == 0 || (data.length == 32 && abi.decode(data, (bool))));
    }

    function safeTransfer(address token, address recipient, uint256 amount) internal returns (bool) {
        (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(IERC20Minimal.transfer.selector, recipient, amount));
        return ok && (data.length == 0 || (data.length == 32 && abi.decode(data, (bool))));
    }
}
