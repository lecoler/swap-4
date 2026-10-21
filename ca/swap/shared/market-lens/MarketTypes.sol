// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

library MarketTypes {
    uint16 internal constant SCHEMA = 1;
    enum ReadStatus { NotMatched, Matched, ReadFailed, Conflict, Unsupported }
    enum Stage { NotLaunchpad, Raising, Transition, Graduated, Live, Unknown }
    enum Protocol { None, V2, V3, V4, Curve, InfinityCL, InfinityBin, Metric }
    enum PriceStatus { Unavailable, Ready, NoPriceSource, ReadFailed, StageChanged, NoUsdAnchor }
    uint256 internal constant IDENTITY = 1;
    uint256 internal constant MARKET = 2;
    uint256 internal constant CAPABILITIES = 4;
    uint256 internal constant PROGRESS = 8;
    uint256 internal constant RAISED = 16;
    uint256 internal constant TARGET = 32;
    uint256 internal constant AVAILABLE = 64;
    uint256 internal constant BUY_TAX = 128;
    uint256 internal constant SELL_TAX = 256;
    uint256 internal constant TRANSFER_TAX = 512;
    uint256 internal constant PROTOCOL_FEE = 1024;
    uint256 internal constant CREATOR_FEE = 2048;
    uint256 internal constant QUOTA = 4096;
    uint256 internal constant RAW_PRICE = 8192;
    struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }
    struct Source { address reader; uint16 version; address registry; bytes config; }
    struct Hint { uint32 sourceIndex; bool hasPositionId; uint256 positionId; }
    struct Request { address token; Hint[] hints; }
    struct Pool { Protocol protocol; address factory; address pool; address manager; address stateView; PoolKey key; bytes32 parameters; }
    struct Ref {
        uint256 chainId; address token; Source source; bytes32 sourceRevision;
        bytes32 marketId; Stage stage; Protocol protocol; address market;
    }
    struct Classification {
        uint16 schemaVersion; ReadStatus readStatus; uint256 validFields;
        address token; bytes32 platformId; Stage launchStage; uint256 rawStatus;
        Protocol executionProtocol; address quoteToken; Pool pool; Ref marketRef;
        bool canBuy; bool canSell; bool supportsRecipient; bytes32 diagnostics;
    }
    struct Decimal { uint256 mantissa; int32 exponent10; }
    struct Info {
        Classification classification;
        uint256 raisedAmount; uint256 targetRaisedAmount; uint256 availableAmount; address availableToken;
        uint16 progressBps; bytes32 progressBasis;
        uint256 buyTaxBps; uint256 sellTaxBps; uint256 transferTaxBps; uint256 protocolFeeBps; uint256 creatorFeeBps;
        uint256 accountQuota; bytes32 capabilityRevision;
        Decimal quotePrice;
    }
    struct Snapshot { bool provided; uint256 chainId; address lens; bytes32 sourcesRevision; Classification classification; }
    struct PriceRequest { address token; Snapshot snapshot; Pool[] path; }
    struct Anchor { address token; address oracle; uint256 maxAge; }
    struct PriceSources { Source[] markets; address wrappedNative; uint8 nativeDecimals; Anchor[] anchors; Pool[] anchorsPath; }
    struct PriceResult {
        address token; PriceStatus status; address quoteToken; Decimal quotePrice; Decimal usdPrice;
        bool quoteValid; bool usdValid; bytes32[] poolIds; bytes32 diagnostics;
    }
}

interface IMarketReader {
    function probe(address token, MarketTypes.Source calldata source) external view returns (MarketTypes.Classification memory);
    function inspect(address token, address account, MarketTypes.Source calldata source) external view returns (MarketTypes.Info memory);
    function price(address token, MarketTypes.Source calldata source) external view returns (MarketTypes.Info memory);
}
