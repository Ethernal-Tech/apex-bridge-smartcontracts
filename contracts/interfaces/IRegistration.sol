// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal view of the Registration contract for contracts that only need chain types
interface IRegistration {
    /// @notice Checks whether a registered chain has the given chain type
    function isChainOfType(uint8 _chainId, uint8 _chainType) external view returns (bool);
}
