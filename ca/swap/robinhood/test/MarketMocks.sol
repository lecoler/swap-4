// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M, IMarketReader} from "../../shared/market-lens/MarketTypes.sol";
import {PriceMath as P} from "../../shared/market-lens/PriceMath.sol";
import {MarketRead as R} from "../../shared/market-lens/MarketRead.sol";

contract MarketMockReader is IMarketReader {
    uint256 public mode;
    uint256 public identity = 1;
    M.Stage public stage = M.Stage.Raising;
    function configure(uint256 m, uint256 id, M.Stage s) external { mode = m; identity = id; stage = s; }
    function probe(address token, M.Source calldata s) public view returns (M.Classification memory c) {
        if (mode == 1) revert("UNAVAILABLE");
        if (mode == 2) assembly { for {} 1 {} {} }
        if (mode == 3) assembly { return(0, 1) }
        c.schemaVersion = M.SCHEMA; c.token = token;
        if (mode == 4) return c;
        c.readStatus = M.ReadStatus.Matched; c.validFields = M.IDENTITY | M.CAPABILITIES;
        c.launchStage = stage; c.executionProtocol = M.Protocol.Curve; c.platformId = keccak256("mock");
        c.marketRef = M.Ref(block.chainid, token, s, keccak256(abi.encode(s)), bytes32(identity), stage, c.executionProtocol, s.registry);
    }
    function inspect(address token, address account, M.Source calldata s) external view returns (M.Info memory info) {
        info.classification = probe(token, s);
        if (account != address(0)) { info.accountQuota = 42; info.classification.validFields |= M.QUOTA; }
    }
    function price(address token, M.Source calldata s) external view returns (M.Info memory info) {
        info.classification = probe(token, s); info.classification.quoteToken = s.registry;
        info.quotePrice = M.Decimal(5e17, -18); info.classification.validFields |= M.RAW_PRICE;
    }
}
contract MarketMockToken {
    uint8 public immutable decimals;
    constructor(uint8 d) { decimals = d; }
}
contract MarketMockPair {
    address public immutable token0; address public immutable token1; address public immutable factory;
    uint112 public reserve0; uint112 public reserve1;
    constructor(address a, address b) { token0 = a < b ? a : b; token1 = a < b ? b : a; factory = msg.sender; }
    function set(uint112 a, uint112 b) external { reserve0 = a; reserve1 = b; }
    function getReserves() external view returns (uint112, uint112, uint32) { return (reserve0, reserve1, 0); }
}
contract MarketMockFactory {
    mapping(address => mapping(address => address)) public getPair;
    function create(address a, address b) external returns (address pool) {
        pool = address(new MarketMockPair(a,b)); getPair[a][b] = pool; getPair[b][a] = pool;
    }
}
contract MarketMathHarness {
    function sqrtPrice(uint160 sqrt, bool is0, uint8 a, uint8 b) external pure returns (M.Decimal memory) { return P.sqrtPrice(sqrt,is0,a,b); }
    function ratio(uint256 a, uint256 b, int32 e) external pure returns (M.Decimal memory) { return P.ratio(a,b,e); }
}
contract MarketMockPortal {
    error TokenNotFound(address token);
    uint256 public mode;
    function set(uint256 n) external { mode = n; }
    function getTokenV8Safe(address token) external view returns (uint256) {
        if (mode == 0) revert TokenNotFound(token);
        if (mode == 1) revert("RPC_OR_PROTOCOL_FAILURE");
        if (mode == 2) revert TokenNotFound(address(7));
        return 0; // malformed short return
    }
}
