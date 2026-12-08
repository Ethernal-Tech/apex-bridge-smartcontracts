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

    function setStrict(bool _strict) external {
        strict = _strict;
    }

    /// @param _inputHash keccak256(abi.encode(data, sig, xOnlyKey, isTx))
    function allow(bytes32 _inputHash, bool _valid) external {
        allowed[_inputHash] = _valid;
    }

    fallback(bytes calldata _input) external returns (bytes memory) {
        // decode to make sure the call has the expected shape
        abi.decode(_input, (bytes, bytes, bytes32, bool));
        return abi.encode(!strict || allowed[keccak256(_input)]);
    }
}
