// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

/// @notice BSC token market classifier. Uncertain or conflicting detection always degrades to STANDARD.
contract PoolClassifierV1 {
    enum PoolKind { STANDARD, FOURMEME, OPENFOUR, FLAP, CHEESE }

    struct Classification {
        PoolKind kind;
        address quoteToken;
        uint8 marketState;
        uint256 diagnostics;
    }

    struct CheesePoolState {
        address token;
        address quoteToken;
        uint8 state;
    }

    address private constant WBNB = 0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c;
    address private constant FOURMEME = 0x5c952063c7fc8610FFDB798152D69F0B9550762b;
    address private constant OPENFOUR = 0xebe7b6C1089D9F72aD07f34E36d898e44E5e27f3;
    address private constant FLAP = 0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0;
    address private constant CHEESE = 0xD9CcE715619fA9082d21375B6B37A3a0d99138F4;

    bytes4 private constant OWNER_SELECTOR = 0x8da5cb5b;
    bytes4 private constant CONFIGURATOR_SELECTOR = bytes4(keccak256("configurator()"));
    bytes4 private constant FOURMEME_TOKEN_INFO_SELECTOR = bytes4(keccak256("_tokenInfos(address)"));
    bytes4 private constant OPENFOUR_TOKENS_SELECTOR = bytes4(keccak256("tokens(address)"));
    bytes4 private constant FLAP_TOKEN_SELECTOR = bytes4(keccak256("getTokenV8Safe(address)"));
    bytes4 private constant CHEESE_POOL_SELECTOR = bytes4(keccak256("getBondingCurvePoolByToken(address)"));

    uint256 private constant DIAG_INVALID_TOKEN = 1 << 0;
    uint256 private constant DIAG_OWNER_READ_FAILED = 1 << 1;
    uint256 private constant DIAG_PLATFORM_READ_FAILED = 1 << 2;
    uint256 private constant DIAG_CONFLICT = 1 << 3;
    uint256 private constant DIAG_INACTIVE = 1 << 4;

    function classifyTokens(address[] calldata tokens) external view returns (Classification[] memory results) {
        results = new Classification[](tokens.length);
        for (uint256 i; i < tokens.length; ++i) results[i] = _classify(tokens[i]);
    }

    function _classify(address token) private view returns (Classification memory result) {
        if (token == address(0) || token == WBNB || _isKnownQuoteToken(token)) return result;
        if (token.code.length == 0) {
            result.diagnostics = DIAG_INVALID_TOKEN;
            return result;
        }

        (bool ownerOk, address tokenOwner) = _readAddress(token, OWNER_SELECTOR);
        (bool configuratorOk, address configurator) = _readAddress(token, CONFIGURATOR_SELECTOR);
        if (!ownerOk && !configuratorOk) result.diagnostics |= DIAG_OWNER_READ_FAILED;

        Classification memory candidate;
        uint256 matches;

        if (ownerOk && tokenOwner == FOURMEME) {
            (bool ok, address quoteToken, uint8 state) = _readFourMeme(token);
            if (!ok) result.diagnostics |= DIAG_PLATFORM_READ_FAILED;
            else if (state == 0) {
                candidate = Classification(PoolKind.FOURMEME, quoteToken, state, result.diagnostics);
                ++matches;
            } else result.diagnostics |= DIAG_INACTIVE;
        }

        if (ownerOk && tokenOwner == FLAP) {
            (bool ok, address quoteToken, uint8 state) = _readFlap(token);
            if (!ok) result.diagnostics |= DIAG_PLATFORM_READ_FAILED;
            else if (state == 1) {
                candidate = Classification(PoolKind.FLAP, quoteToken, state, result.diagnostics);
                ++matches;
            } else result.diagnostics |= DIAG_INACTIVE;
        }

        (bool openOk, bool openActive, address openQuote, uint8 openState) = _readOpenFour(token);
        if (openOk && openActive) {
            candidate = Classification(PoolKind.OPENFOUR, openQuote, openState, result.diagnostics);
            ++matches;
        }

        if (configuratorOk && configurator == CHEESE) {
            (bool ok, CheesePoolState memory pool) = _readCheese(token);
            if (!ok) result.diagnostics |= DIAG_PLATFORM_READ_FAILED;
            else if (pool.state == 0) {
                candidate = Classification(PoolKind.CHEESE, pool.quoteToken, pool.state, result.diagnostics);
                ++matches;
            } else result.diagnostics |= DIAG_INACTIVE;
        }

        if (matches == 1 && result.diagnostics & DIAG_PLATFORM_READ_FAILED == 0) {
            candidate.diagnostics = result.diagnostics;
            return candidate;
        }
        if (matches > 1) result.diagnostics |= DIAG_CONFLICT;
    }

    function _readFourMeme(address token) private view returns (bool, address, uint8) {
        (bool ok, bytes memory data) = FOURMEME.staticcall(abi.encodeWithSelector(FOURMEME_TOKEN_INFO_SELECTOR, token));
        if (!ok || data.length != 13 * 32) return (false, address(0), 0);
        uint256 quoteWord;
        uint256 templateWord;
        uint256 statusWord;
        assembly {
            quoteWord := mload(add(data, 64))
            templateWord := mload(add(data, 96))
            statusWord := mload(add(data, 416))
        }
        if (quoteWord > type(uint160).max || statusWord > type(uint8).max) return (false, address(0), 0);
        if (templateWord == 65_536) return (true, address(uint160(quoteWord)), 1);
        return (true, address(uint160(quoteWord)), uint8(statusWord));
    }

    function _readOpenFour(address token) private view returns (bool ok, bool active, address quoteToken, uint8 state) {
        bytes memory data;
        (ok, data) = OPENFOUR.staticcall(abi.encodeWithSelector(OPENFOUR_TOKENS_SELECTOR, token));
        if (!ok) return (false, false, address(0), 0);
        if (data.length < 20 * 32) return (false, false, address(0), 0);
        uint256 quoteWord;
        uint256 existsWord;
        uint256 pausedWord;
        assembly {
            quoteWord := mload(add(data, 320))
            existsWord := mload(add(data, 576))
            pausedWord := mload(add(data, 608))
        }
        if (quoteWord > type(uint160).max || existsWord > 1 || pausedWord > 1) return (false, false, address(0), 0);
        if (existsWord == 0) return (true, false, address(0), 0);
        state = uint8(pausedWord);
        active = pausedWord == 0;
        quoteToken = address(uint160(quoteWord));
    }

    function _readFlap(address token) private view returns (bool, address, uint8) {
        (bool ok, bytes memory data) = FLAP.staticcall(abi.encodeWithSelector(FLAP_TOKEN_SELECTOR, token));
        if (!ok || data.length != 18 * 32) return (false, address(0), 0);
        uint256 statusWord;
        uint256 quoteWord;
        assembly {
            let start := add(data, 32)
            statusWord := mload(start)
            quoteWord := mload(add(start, 288))
        }
        if (statusWord > type(uint8).max || quoteWord > type(uint160).max) return (false, address(0), 0);
        return (true, address(uint160(quoteWord)), uint8(statusWord));
    }

    function _readCheese(address token) private view returns (bool, CheesePoolState memory pool) {
        (bool ok, bytes memory data) = CHEESE.staticcall(abi.encodeWithSelector(CHEESE_POOL_SELECTOR, token));
        if (!ok || data.length < 18 * 32) return (false, pool);
        uint256 offset;
        assembly { offset := mload(add(data, 32)) }
        if (offset != 32 || data.length < offset + 17 * 32) return (false, pool);
        uint256 tokenWord;
        uint256 quoteWord;
        uint256 stateWord;
        assembly {
            let start := add(add(data, 32), offset)
            tokenWord := mload(add(start, 64))
            quoteWord := mload(add(start, 96))
            stateWord := mload(add(start, 352))
        }
        if (tokenWord > type(uint160).max || quoteWord > type(uint160).max || stateWord > type(uint8).max) return (false, pool);
        pool = CheesePoolState(address(uint160(tokenWord)), address(uint160(quoteWord)), uint8(stateWord));
        return (pool.token == token, pool);
    }

    function _readAddress(address target, bytes4 selector) private view returns (bool, address) {
        (bool ok, bytes memory data) = target.staticcall(abi.encodeWithSelector(selector));
        if (!ok || data.length != 32) return (false, address(0));
        uint256 word = abi.decode(data, (uint256));
        if (word > type(uint160).max) return (false, address(0));
        return (true, address(uint160(word)));
    }

    function _isKnownQuoteToken(address token) private pure returns (bool) {
        return token == 0x55d398326f99059fF775485246999027B3197955
            || token == 0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82
            || token == 0x9eC02756A559700d8D9e79ECe56809f7bcC5dC27
            || token == 0x0782b6d8c4551B9760e74c0545a9bCD90bdc41E5
            || token == 0xF4C8E32EaDEC4BFe97E0F595AdD0f4450a863a11
            || token == 0xf2c88757f8d03634671208935974B60a2a28Bdb3
            || token == 0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d
            || token == 0x000Ae314E2A2172a039B26378814C252734f556A;
    }
}
