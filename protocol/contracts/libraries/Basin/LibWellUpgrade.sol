// SPDX-License-Identifier: MIT

pragma solidity ^0.8.20;

import {IAquifer} from "contracts/interfaces/basin/IAquifer.sol";
import {IWell, Call, IERC20} from "contracts/interfaces/basin/IWell.sol";
import {IWellUpgradeable} from "contracts/interfaces/basin/IWellUpgradeable.sol";
import {LibWellDeployer} from "contracts/libraries/Basin/LibWellDeployer.sol";

interface IAquiferPredict {
    function predictWellAddress(
        address implementation,
        bytes calldata immutableData,
        bytes32 salt
    ) external view returns (address well);
}

/**
 * @title LibWellUpgrade
 * @notice Gives a Well that the Diamond owns another Well Function or Pump.
 * @dev Both are part of a Well's immutable data. The Well is an ERC-1967 proxy, so it is upgraded
 * to a new clone of `WellUpgradeable`, bored from the Aquifer with the new data. For inits, which
 * run in the Diamond's context.
 */
library LibWellUpgrade {
    address internal constant AQUIFER = 0xBA51AAAa8C2f911AE672e783707Ceb2dA6E97521;
    address internal constant U_WELL_IMPLEMENTATION = 0xBA510995783111be5301d93CCfD5dE4e3B28e50B;
    bytes32 internal constant SALT = bytes32("well-upgrade");

    /**
     * @notice Upgrades `well` to a clone with the given data.
     * @dev The clone's address depends only on the data, so it is known before the cut. It exists
     * already if the same upgrade has been made and rolled back.
     */
    function upgrade(
        address well,
        IERC20[] memory tokens,
        Call memory wellFunction,
        Call[] memory pumps
    ) internal returns (address implementation) {
        (bytes memory immutableData, bytes memory initData) = LibWellDeployer
            .encodeWellDeploymentData(AQUIFER, tokens, wellFunction, pumps);
        implementation = IAquiferPredict(AQUIFER).predictWellAddress(
            U_WELL_IMPLEMENTATION,
            immutableData,
            SALT
        );
        if (implementation.code.length == 0) {
            IAquifer(AQUIFER).boreWell(U_WELL_IMPLEMENTATION, immutableData, initData, SALT);
        }
        upgradeTo(well, implementation, tokens, wellFunction, pumps);
    }

    /**
     * @notice Upgrades `well` to `implementation`, and requires that the Well then has exactly the
     * given data.
     * @dev The Well itself also checks the tokens, and that an Aquifer bored the implementation.
     */
    function upgradeTo(
        address well,
        address implementation,
        IERC20[] memory tokens,
        Call memory wellFunction,
        Call[] memory pumps
    ) internal {
        require(
            IAquifer(AQUIFER).wellImplementation(implementation) == U_WELL_IMPLEMENTATION,
            "LibWellUpgrade: not bored from WellUpgradeable"
        );
        IWellUpgradeable(well).upgradeTo(implementation);
        require(
            keccak256(
                abi.encode(
                    IWell(well).tokens(),
                    IWell(well).wellFunction(),
                    IWell(well).pumps(),
                    IWell(well).aquifer()
                )
            ) == keccak256(abi.encode(tokens, wellFunction, pumps, AQUIFER)),
            "LibWellUpgrade: well mismatch"
        );
    }
}
