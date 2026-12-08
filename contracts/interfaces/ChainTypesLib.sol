// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

library ChainTypesLib {
    // Chain type codes (Chain.chainType)
    uint8 internal constant CARDANO = 0;
    uint8 internal constant EVM = 1;
    uint8 internal constant SOLANA = 2;
    uint8 internal constant BITCOIN = 3;
}
