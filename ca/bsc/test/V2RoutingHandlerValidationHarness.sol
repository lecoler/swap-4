// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

contract V2RoutingMockRouter {
    address private constant WBNB =
        0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;
    address private constant FACTORY =
        0x5600000000000000000000000000000000000100;
    address private constant BASE_EQUAL =
        0x5600000000000000000000000000000000000010;
    address private constant BASE_BETTER =
        0x5600000000000000000000000000000000000020;
    address private constant BASE_TIE_A =
        0x5600000000000000000000000000000000000030;
    address private constant BASE_TIE_B =
        0x5600000000000000000000000000000000000040;
    address private constant SMALL_OUTPUT =
        0x5600000000000000000000000000000000000050;
    address private constant MAX_INPUT =
        0x5600000000000000000000000000000000000060;

    function WETH() external pure returns (address) {
        return WBNB;
    }

    function factory() external pure returns (address) {
        return FACTORY;
    }

    function getAmountsOut(
        uint256 amountIn,
        address[] calldata path
    ) external pure returns (uint256[] memory amounts) {
        require(path.length >= 2 && path.length <= 4);
        amounts = new uint256[](path.length);
        for (uint256 i; i < path.length; ++i) amounts[i] = amountIn;
        if (path[path.length - 1] == SMALL_OUTPUT) {
            amounts[path.length - 1] = 1;
        } else if (path.length == 3) {
            if (path[1] == BASE_EQUAL) {
                amounts[2] = (amountIn * 10_050) / 10_000;
            } else if (path[1] == BASE_BETTER) {
                amounts[2] = (amountIn * 10_051) / 10_000;
            } else if (path[1] == BASE_TIE_A || path[1] == BASE_TIE_B) {
                amounts[2] = (amountIn * 11_000) / 10_000;
            }
        } else if (path.length == 4) {
            amounts[3] = (amountIn * 12_000) / 10_000;
        }
    }

    function getAmountsIn(
        uint256 amountOut,
        address[] calldata path
    ) external pure returns (uint256[] memory amounts) {
        require(path.length >= 2 && path.length <= 4);
        amounts = new uint256[](path.length);
        for (uint256 i; i < path.length; ++i) amounts[i] = amountOut;
        if (path[path.length - 1] == MAX_INPUT) {
            amounts[0] = type(uint256).max;
        } else if (path.length == 3) {
            amounts[0] = (amountOut * 9_000) / 10_000;
        } else if (path.length == 4) {
            amounts[0] = (amountOut * 8_000) / 10_000;
        }
    }
}

contract V2RoutingWrongWrappedRouter {
    function WETH() external pure returns (address) {
        return 0x5600000000000000000000000000000000000999;
    }
}

contract V2RoutingMalformedRouter {
    fallback() external {
        assembly ("memory-safe") {
            mstore(0, 1)
            return(0, 32)
        }
    }
}

contract V2RoutingForgedRouter {
    fallback() external {
        assembly ("memory-safe") {
            mstore(0, not(0))
            mstore(32, 2)
            mstore(64, 1)
            mstore(96, 1)
            return(0, 128)
        }
    }
}

contract V2RoutingInvalidOracle {
    function decimals() external pure returns (uint8) {
        return 8;
    }

    function latestRoundData()
        external
        pure
        returns (uint80, int256, uint256, uint256, uint80)
    {
        return (1, 0, 0, 1, 1);
    }
}

contract V2RoutingMalformedOracle {
    fallback() external {
        assembly ("memory-safe") {
            mstore(0, 8)
            return(0, 32)
        }
    }
}
