// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "./Claims.sol";
import "./ChainTokens.sol";
import "./Utils.sol";

/// @title Admin Contract
/// @notice Manages configuration and privileged updates for the bridge system
/// @dev UUPS upgradable contract using OpenZeppelin upgradeable framework
contract Admin is IBridgeStructs, Utils, Initializable, OwnableUpgradeable, UUPSUpgradeable {
    address private upgradeAdmin;
    address public fundAdmin;
    Claims private claims;
    BridgingAddresses public bridgingAddresses;
    ChainTokens private chainTokens;

    /// @dev Reserved storage slots for future upgrades. When adding new variables
    ///      use one slot from the gap (decrease the gap array size).
    ///      Double check when setting structs or arrays.
    uint256[48] private __gap;

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /// @notice Initializes the Admin contract
    /// @param _owner Address to be assigned as the contract owner
    /// @param _upgradeAdmin Address authorized to perform upgrades
    function initialize(address _owner, address _upgradeAdmin) public initializer {
        __Ownable_init();
        __UUPSUpgradeable_init();
        _transferOwnership(_owner);
        if (_owner == address(0)) revert ZeroAddress();
        if (_upgradeAdmin == address(0)) revert ZeroAddress();
        upgradeAdmin = _upgradeAdmin;
        fundAdmin = _owner;
    }

    /// @notice Authorizes a new implementation for upgrade
    /// @param newImplementation Address of the new implementation contract
    function _authorizeUpgrade(address newImplementation) internal override onlyUpgradeAdmin {}

    /// @notice Sets external contract dependencies.
    /// @param _claimsAddress Address of the deployed Claims contract
    function setDependencies(address _claimsAddress) external onlyOwner {
        if (!_isContract(_claimsAddress)) revert NotContractAddress();
        claims = Claims(_claimsAddress);
    }

    /// @notice Sets the external contract dependencies.
    /// @dev This function can only be called by the upgrade admin. It verifies that the provided address is a contract.
    /// @param _bridgingAddresses The address of the deployed BridgingAddresses contract.
    /// @param _chainTokens The address of the deployed ChainTokens contract.
    /// @param isInitialDeployment Indicates whether this call occurs during the initial deployment of the contract. Set to false for upgrades.
    function setAdditionalDependenciesAndSync(
        address _bridgingAddresses,
        address _chainTokens,
        bool isInitialDeployment
    ) external onlyUpgradeAdmin {
        if (isInitialDeployment) {
            if (!_isContract(_bridgingAddresses)) revert NotContractAddress();
            bridgingAddresses = BridgingAddresses(_bridgingAddresses);
        }

        if (!_isContract(_chainTokens)) revert NotContractAddress();
        chainTokens = ChainTokens(_chainTokens);
    }

    /// @notice Updates token quantity for a specific chain
    /// @param _chainId ID of the chain to update
    /// @param _isIncrease Whether to increase (true) or decrease (false) the quantity
    /// @param _chainTokenQuantity Amount of tokens to add or subtract
    function updateChainTokenQuantity(
        uint8 _chainId,
        bool _isIncrease,
        uint256 _chainTokenQuantity
    ) external onlyFundAdmin {
        if (!claims.isChainRegistered(_chainId)) {
            revert ChainIsNotRegistered(_chainId);
        }

        if (!_isIncrease) {
            uint256 currentQuantity = chainTokens.chainTokenQuantity(_chainId);
            if (currentQuantity < _chainTokenQuantity) {
                revert NegativeChainTokenAmount(currentQuantity, _chainTokenQuantity);
            }
        }

        chainTokens.updateChainTokenQuantity(_chainId, _isIncrease, _chainTokenQuantity);
        emit UpdatedChainTokenQuantity(_chainId, _isIncrease, _chainTokenQuantity);
    }

    /// @notice Updates wrapped token quantity for a specific chain
    /// @param _chainId ID of the chain to update
    /// @param _isIncrease Whether to increase (true) or decrease (false) the quantity
    /// @param _chainWrappedTokenQuantity Amount of tokens to add or subtract
    function updateChainWrappedTokenQuantity(
        uint8 _chainId,
        bool _isIncrease,
        uint256 _chainWrappedTokenQuantity
    ) external onlyFundAdmin {
        if (!claims.isChainRegistered(_chainId)) {
            revert ChainIsNotRegistered(_chainId);
        }

        if (!_isIncrease) {
            uint256 currentWrappedQuantity = chainTokens.chainWrappedTokenQuantity(_chainId);
            if (currentWrappedQuantity < _chainWrappedTokenQuantity) {
                revert NegativeChainTokenAmount(currentWrappedQuantity, _chainWrappedTokenQuantity);
            }
        }

        chainTokens.updateChainWrappedTokenQuantity(_chainId, _isIncrease, _chainWrappedTokenQuantity);
        emit UpdatedChainWrappedTokenQuantity(_chainId, _isIncrease, _chainWrappedTokenQuantity);
    }

    /// @notice Initiates a defund operation for a specific chain
    /// @dev Calls the Claims contract to perform the defund and then emits {ChainDefunded}
    /// @param _chainId ID of the chain to defund
    /// @param _amount Amount of native token to defund
    /// @param _amountWrapped Amount of wrapped token to defund
    /// @param _tokenAmounts Identifier of the non-wrapped tokens and amounts used in the defund
    /// @param _defundAddress Destination address (as string) where funds will be sent
    /// Requirements:
    /// - Caller must be authorized as Fund Admin (`onlyFundAdmin`)
    function defund(
        uint8 _chainId,
        uint256 _amount,
        uint256 _amountWrapped,
        TokenAmount[] calldata _tokenAmounts,
        string calldata _defundAddress
    ) external onlyFundAdmin {
        claims.defund(_chainId, _amount, _amountWrapped, _tokenAmounts, _defundAddress);
        emit ChainDefunded(_chainId, _amount, _amountWrapped, _tokenAmounts, _defundAddress);
    }

    /// @notice Sets a new fund admin
    /// @param _fundAdmin Address of the new fund admin
    function setFundAdmin(address _fundAdmin) external onlyOwner {
        if (_fundAdmin == address(0)) revert ZeroAddress();
        fundAdmin = _fundAdmin;
        emit FundAdminChanged(_fundAdmin);
    }

    /// @notice Updates the maximum number of transactions allowed in a batch
    /// @param _maxNumberOfTransactions New maximum value
    function updateMaxNumberOfTransactions(uint16 _maxNumberOfTransactions) external onlyOwner {
        claims.updateMaxNumberOfTransactions(_maxNumberOfTransactions);
        emit UpdatedMaxNumberOfTransactions(_maxNumberOfTransactions);
    }

    /// @notice Updates the maximum number of transactions allowed in a batch for a specific chain.
    /// @dev Setting _maxNumberOfTransactions to 0 resets the chain back to the global default.
    /// @param _chainId The chain to override.
    /// @param _maxNumberOfTransactions New per-chain maximum value (0 = use global default).
    function updateChainMaxNumberOfTransactions(uint8 _chainId, uint16 _maxNumberOfTransactions) external onlyOwner {
        claims.updateChainMaxNumberOfTransactions(_chainId, _maxNumberOfTransactions);
        emit UpdatedChainMaxNumberOfTransactions(_chainId, _maxNumberOfTransactions);
    }

    /// @notice Updates the number of timeout blocks for claim finalization
    /// @param _timeoutBlocksNumber New timeout in blocks
    function updateTimeoutBlocksNumber(uint8 _timeoutBlocksNumber) external onlyOwner {
        claims.updateTimeoutBlocksNumber(_timeoutBlocksNumber);
        emit UpdatedTimeoutBlocksNumber(_timeoutBlocksNumber);
    }

    /// @notice Updates the number of timeout blocks before a batch is created for a specific chain.
    /// @dev Setting _timeoutBlocksNumber to 0 resets the chain back to the global default.
    ///      The value is counted in blocks of the chain this contract runs on.
    ///      It takes effect when nextTimeoutBlock is next re-armed (registration, empty-timeout expiry or
    ///      batch confirmation); an already armed timeout is not changed.
    /// @param _chainId The chain to override.
    /// @param _timeoutBlocksNumber New per-chain timeout in blocks (0 = use global default).
    function updateChainTimeoutBlocksNumber(uint8 _chainId, uint16 _timeoutBlocksNumber) external onlyOwner {
        claims.updateChainTimeoutBlocksNumber(_chainId, _timeoutBlocksNumber);
        emit UpdatedChainTimeoutBlocksNumber(_chainId, _timeoutBlocksNumber);
    }

    /// @notice Updates the number of bridge addresses for a specific chain.
    /// @dev Only callable by the contract owner. Reverts if the chain ID is not registered.
    /// @param _chainId The ID of the chain whose bridging address count is being updated.
    /// @param bridgingAddrsCount The new number of bridging addresses for the specified chain.
    function updateBridgingAddrsCount(uint8 _chainId, uint8 bridgingAddrsCount) external onlyOwner {
        if (!claims.isChainRegistered(_chainId)) {
            revert ChainIsNotRegistered(_chainId);
        }

        bridgingAddresses.updateBridgingAddrsCount(_chainId, bridgingAddrsCount);
    }

    /// @notice Queues a redistribution transaction for the bridging addresses on a given chain.
    /// @dev Only callable by owner. Reverts if the specified chain is not registered.
    /// @param chainId The ID of the chain where token redistribution should occur.
    function redistributeBridgingAddrsTokens(uint8 chainId) external onlyOwner {
        if (!claims.isChainRegistered(chainId)) {
            revert ChainIsNotRegistered(chainId);
        }

        claims.createRedistributeTokensTx(chainId);
    }

    /// @notice Queues a transaction that does the dedicated operation for a bridging stake address.
    /// @dev Only callable by owner. Reverts if chain is not registered or transactionSubType is invalid.
    /// @param chainId The ID of the destination chain.
    /// @param bridgeAddrIndex The index of the bridging address to be delegated.
    /// @param stakePoolId The identifier of the stake pool to delegate to.
    /// @param transactionSubType The type of stake transaction to be executed.
    function stakeAddressOperation(
        uint8 chainId,
        uint8 bridgeAddrIndex,
        string calldata stakePoolId,
        uint8 transactionSubType
    ) external onlyOwner {
        if (!claims.isChainRegistered(chainId)) {
            revert ChainIsNotRegistered(chainId);
        }

        if (transactionSubType > TransactionTypesLib.STAKE_DEREGISTRATION) {
            revert InvalidStakeTransactionSubType(transactionSubType);
        }

        bridgingAddresses.stakeAddressOperation(chainId, bridgeAddrIndex, stakePoolId, transactionSubType);
    }

    function getChainTokenQuantity(uint8 _chainId) external view returns (uint256) {
        return chainTokens.chainTokenQuantity(_chainId);
    }

    function getChainWrappedTokenQuantity(uint8 _chainId) external view returns (uint256) {
        return chainTokens.chainWrappedTokenQuantity(_chainId);
    }

    function amountsTo1e18() external onlyUpgradeAdmin {
        chainTokens.amountsTo1e18();

        emit AmountsConvertedTo1e18Done();
    }

    /// @notice Returns the current version of the contract
    /// @return A semantic version string
    function version() public pure returns (string memory) {
        return "1.4.0";
    }

    modifier onlyFundAdmin() {
        if (msg.sender != fundAdmin) revert NotFundAdmin();
        _;
    }

    modifier onlyUpgradeAdmin() {
        if (msg.sender != upgradeAdmin) revert NotUpgradeAdmin();
        _;
    }
}
