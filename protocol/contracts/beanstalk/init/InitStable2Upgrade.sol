/*
 SPDX-License-Identifier: MIT
*/

pragma solidity ^0.8.20;

import {IWell, Call, IERC20} from "contracts/interfaces/basin/IWell.sol";
import {IWellFunction} from "contracts/interfaces/basin/IWellFunction.sol";
import {LibWellUpgrade} from "contracts/libraries/Basin/LibWellUpgrade.sol";

/**
 * @title InitStable2Upgrade
 * @notice Moves the BEAN:USDC and BEAN:USDT Wells from the Stable2 Well Function at
 * 0xba150052e11591D0648b17A0E608511874921CBC (version 1.1.0) to Stable2 1.2.0.
 *
 * For each Well this init bores an implementation from the Aquifer that differs from the current
 * one only in the address of its Well Function, and upgrades the Well to it.
 *
 * Reserves, LP tokens, the Pump and what it stores, and the Well's minting oracle snapshot stay as
 * they are. The snapshot is kept because the Pump stays the same: no Season is left out of the
 * deltaB.
 *
 * It must run after the Stable2 Pump repoint. That cut only accepts Wells that use the old Stable2,
 * so it could not run after this one.
 * @dev Delegatecalled by the Diamond through `diamondCut`. Writes no storage of the Diamond.
 */
contract InitStable2Upgrade {
    address internal constant OLD_PUMP = 0xBA150002660BbCA20675D1C1535Cd76C98A95b13;
    address internal constant OLD_STABLE2 = 0xba150052e11591D0648b17A0E608511874921CBC;
    address internal constant BEAN_USDC = 0xBea00ee04D8289aEd04f92EA122a96dC76A91bd7;
    address internal constant BEAN_USDT = 0xbEA00fF437ca7E8354B174339643B4d1814bED33;

    /**
     * @dev How much less LP, in units of 1e-18, the new Stable2 may find in a Well's reserves than
     * the old one. The old one rounds up by at most 3 plus a third of the cube root of the ratio of
     * the reserves. That is under 100,000 even at 1e16:1, so nobody can trade a Well out of this.
     */
    uint256 internal constant MAX_SUPPLY_DIFFERENCE = 1e6;

    event WellFunctionChanged(address indexed well, address implementation, address wellFunction);

    /**
     * @notice Moves both Wells to `newStable2`.
     */
    function init(address newStable2) external {
        require(
            newStable2 != OLD_STABLE2 && newStable2.code.length > 0,
            "InitStable2Upgrade: bad Well Function"
        );
        _upgrade(BEAN_USDC, newStable2);
        _upgrade(BEAN_USDT, newStable2);
    }

    /**
     * @notice Undoes {init}: upgrades both Wells to the given implementations, which must differ
     * from the current ones only in that they use the old Stable2. Those are the implementations
     * from before {init}.
     */
    function rollback(address beanUsdc, address beanUsdt) external {
        _rollback(BEAN_USDC, beanUsdc);
        _rollback(BEAN_USDT, beanUsdt);
    }

    function _upgrade(address well, address newStable2) internal {
        Call memory wellFunction = IWell(well).wellFunction();
        Call[] memory pumps = IWell(well).pumps();
        require(wellFunction.target == OLD_STABLE2, "InitStable2Upgrade: unexpected Well Function");
        require(
            pumps.length == 1 && pumps[0].target != OLD_PUMP,
            "InitStable2Upgrade: execute the Stable2 Pump repoint first"
        );
        _requireSameSupply(IWell(well).getReserves(), newStable2, wellFunction.data);

        wellFunction.target = newStable2;
        address implementation = LibWellUpgrade.upgrade(
            well,
            IWell(well).tokens(),
            wellFunction,
            pumps
        );
        emit WellFunctionChanged(well, implementation, newStable2);
    }

    function _rollback(address well, address implementation) internal {
        Call memory wellFunction = IWell(well).wellFunction();
        require(
            wellFunction.target != OLD_STABLE2,
            "InitStable2Upgrade: the Well uses the old Well Function"
        );
        IERC20[] memory tokens = IWell(well).tokens();
        wellFunction.target = OLD_STABLE2;
        LibWellUpgrade.upgradeTo(well, implementation, tokens, wellFunction, IWell(well).pumps());
        emit WellFunctionChanged(well, implementation, OLD_STABLE2);
    }

    /**
     * @dev Requires that both Well Functions find the same LP token supply in `reserves`, up to
     * rounding. This refuses a Well Function with another curve or amplification. Where the old one
     * does not converge, there is nothing to compare, and the new one only has to return a value.
     */
    function _requireSameSupply(
        uint256[] memory reserves,
        address newStable2,
        bytes memory data
    ) internal view {
        // With one empty reserve neither can calculate. With two, there is nothing to compare.
        if (reserves[0] == 0 || reserves[1] == 0) return;
        uint256 newSupply = IWellFunction(newStable2).calcLpTokenSupply(reserves, data);
        try IWellFunction(OLD_STABLE2).calcLpTokenSupply(reserves, data) returns (
            uint256 oldSupply
        ) {
            require(
                newSupply <= oldSupply && oldSupply - newSupply <= MAX_SUPPLY_DIFFERENCE,
                "InitStable2Upgrade: the Well Functions disagree"
            );
        } catch {
            require(newSupply > 0, "InitStable2Upgrade: no LP token supply");
        }
    }
}
