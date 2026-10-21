// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M, IMarketReader} from "../../shared/market-lens/MarketTypes.sol";
import {PriceMath as P} from "../../shared/market-lens/PriceMath.sol";
import {MarketRead as R} from "../../shared/market-lens/MarketRead.sol";

contract MetricPriceMockProvider {
    address public token0; address public token1; uint256 public reads; uint8 public mode;
    constructor(address a, address b) { token0=a; token1=b; }
    function set(uint8 m) external { mode=m; }
    function getQuote() external returns(uint128 bid,uint128 ask,uint128 referencePrice) {
        require(mode != 1, "FEED_STALLED"); ++reads;
        return (uint128(2<<64)-1,mode==2?type(uint128).max:uint128(2<<64)+1,uint128(2<<64));
    }
}
contract MetricPriceMockFactory {
    mapping(address=>bool) public isPool;
    function register(address pool,bool value) external { isPool[pool]=value; }
}
contract MetricPriceMockPool {
    address public factory; address public token0; address public token1; address public provider; bool public immutableProvider;
    constructor(address f,address a,address b,address p,bool immutable_) { factory=f;token0=a;token1=b;provider=p;immutableProvider=immutable_; }
    function getImmutables() external view returns(address,address,address,uint256,uint256,uint256,uint256,uint256,address) {
        return(factory,token0,token1,1,1,1,1,1,immutableProvider?provider:address(0));
    }
    function extsload(bytes32 slot) external view returns(bytes32){require(uint256(slot)==3);return bytes32(uint256(uint160(provider)));}
}

contract MarketMockReader is IMarketReader {
    uint256 public mode;
    uint256 public identity = 1;
    M.Stage public stage = M.Stage.Raising;
    M.Pool private marketPool;
    address private quoteToken;
    function setPool(M.Pool calldata p, address q) external { marketPool = p; quoteToken = q; }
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
        if (marketPool.protocol != M.Protocol.None) {
            c.executionProtocol = marketPool.protocol; c.marketRef.protocol = marketPool.protocol;
            c.pool = marketPool; c.quoteToken = quoteToken; c.validFields |= M.MARKET;
        }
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
contract MarketMockV3Pool {
    address public immutable token0; address public immutable token1; address public immutable factory;
    uint24 public constant fee = 10000;
    uint128 public liquidity;
    uint160 private sqrtPriceX96;
    constructor(address a, address b) { token0 = a < b ? a : b; token1 = a < b ? b : a; factory = msg.sender; }
    function set(uint160 sqrt, uint128 l) external { sqrtPriceX96 = sqrt; liquidity = l; }
    function slot0() external view returns (uint160,int24,uint16,uint16,uint16,uint8,bool) { return (sqrtPriceX96,0,0,1,1,0,true); }
}
contract MarketMockV3Factory {
    mapping(address => mapping(address => mapping(uint24 => address))) public getPool;
    function create(address a, address b) external returns (address pool) {
        pool = address(new MarketMockV3Pool(a,b)); getPool[a][b][10000] = pool; getPool[b][a][10000] = pool;
    }
}
contract MarketMockManager {
    mapping(bytes32 => bytes32) private slots;
    function set(M.PoolKey calldata key, uint160 sqrt, uint128 l) external {
        bytes32 slot = keccak256(abi.encode(keccak256(abi.encode(key)), uint256(6)));
        slots[slot] = bytes32(uint256(sqrt)); slots[bytes32(uint256(slot) + 3)] = bytes32(uint256(l));
    }
    function extsload(bytes32 slot) external view returns (bytes32) { return slots[slot]; }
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
contract MarketMockGraduatedFlap {
    address public pool;
    function setPool(address p) external { pool = p; }
    function getTokenV8Safe(address) external view returns (uint256[18] memory result) {
        result[0] = 4; result[4] = 2; result[14] = uint256(uint160(pool)); result[15] = 1e18;
    }
}
