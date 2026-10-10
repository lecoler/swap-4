// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import {PoolIdentityReader} from "./PoolIdentityReader.sol";

/// @notice Read exact pool identities and snapshots. Discovery and route policy belong to the frontend.
contract CandidatePools is PoolIdentityReader {}
