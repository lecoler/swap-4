// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;
import {MarketTypes as M} from "./MarketTypes.sol";
import {MarketRead as R} from "./MarketRead.sol";
import {PriceMath as P} from "./PriceMath.sol";

interface IMetricPriceProvider {
    function getQuote() external returns (uint128 bid, uint128 ask, uint128 referencePrice);
}

library MetricPrice {
    function read(address factory, address pool) internal returns (address token0, address token1, M.Decimal memory price) {
        // The official oracle permits off-chain reference reads with zero tx.origin.
        require(tx.origin == address(0), "METRIC_PRICE_READ_ONLY");
        require(factory != address(0) && R.word(R.read(factory, abi.encodeWithSignature("isPool(address)", pool), 32), 0) == 1, "POOL_IDENTITY");
        bytes memory identity = R.read(pool, abi.encodeWithSignature("getImmutables()"), 288);
        require(R.addr(identity, 0) == factory, "POOL_SOURCE");
        token0 = R.addr(identity, 1); token1 = R.addr(identity, 2);
        require(token0 != address(0) && token1 != address(0) && token0 != token1, "INVALID_PAIR");
        address provider = R.addr(identity, 8);
        if (provider == address(0)) provider = R.addr(R.read(pool, abi.encodeWithSignature("extsload(bytes32)", bytes32(uint256(3))), 32), 0);
        require(R.addressOf(provider, "token0()") == token0 && R.addressOf(provider, "token1()") == token1, "PRICE_PAIR");
        (uint128 bid, uint128 ask, uint128 referencePrice) = IMetricPriceProvider(provider).getQuote{gas: 400000}();
        require(bid != 0 && bid < ask && referencePrice >= bid && referencePrice <= ask && ask != type(uint128).max, "INVALID_PRICE");
        // Official Q64.64 reference is whole-token token1/token0, irrespective of ERC-20 decimals.
        price = P.ratio(referencePrice, uint256(1) << 64, 0);
    }
}
