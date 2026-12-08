// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MockBitcoinPrecompile
/// @notice Test-only stand-in for the Bitcoin signature verification precompile (0x2080).
/// @dev Deployed bytecode is copied to the precompile address with `hardhat_setCode`; state is then configured by
///      calling the setters on that address. The precompile is called without a selector (raw ABI encoding of
///      `(bytes data, bytes sig, bytes32 xOnlyKey, bool isTx)`), so it is handled by the fallback.
///      In the default mode every input is valid. In strict mode only inputs registered with `allow` are valid.
contract MockBitcoinPrecompile {
    bool public strict;
    mapping(bytes32 => bool) public allowed;
    bool public gasCheck;

    /// @dev Gas the caller must forward: 30,000 + 3,500 * count for batch witnesses, 30,000 for a proof of possession.
    uint256 private constant BASE_GAS = 30000;
    uint256 private constant PER_SIG_GAS = 3500;
    /// @dev Gas used by the mock itself before `gasleft()` is read (call dispatch, calldata decoding)
    uint256 private constant ENTRY_TOLERANCE = 3000;

    /// @notice In gas check mode the mock returns false unless the gas received is within
    ///         [needed - ENTRY_TOLERANCE, needed], where needed = 30,000 + 3,500 * count and count is byte 32 of the
    ///         decoded signature argument (isTx only).
    function setGasCheck(bool _gasCheck) external {
        gasCheck = _gasCheck;
    }

    function setStrict(bool _strict) external {
        strict = _strict;
    }

    /// @param _inputHash keccak256(abi.encode(data, sig, xOnlyKey, isTx))
    function allow(bytes32 _inputHash, bool _valid) external {
        allowed[_inputHash] = _valid;
    }

    fallback(bytes calldata _input) external returns (bytes memory) {
        uint256 gasAtEntry = gasleft();
        (, bytes memory sig, , bool isTx) = abi.decode(_input, (bytes, bytes, bytes32, bool));
        if (gasCheck) {
            uint256 needed = BASE_GAS + (isTx ? PER_SIG_GAS * uint8(sig[32]) : 0);
            if (gasAtEntry > needed || gasAtEntry + ENTRY_TOLERANCE < needed) {
                return abi.encode(false);
            }
        }
        return abi.encode(!strict || allowed[keccak256(_input)]);
    }
}
