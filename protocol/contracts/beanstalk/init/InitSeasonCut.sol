/*
 SPDX-License-Identifier: MIT
*/

pragma solidity ^0.8.20;

import {IWell, Call} from "contracts/interfaces/basin/IWell.sol";
import {LibWhitelistedTokens} from "contracts/libraries/Silo/LibWhitelistedTokens.sol";

/**
 * @title InitSeasonCut
 * @notice Ordering guard for the Season cut (Well sync before the oracle snapshot, and the locked
 * Beans fix). It changes nothing: it only reverts the Diamond cut if the cut is executed too early.
 *
 * The Season cut makes every Sunrise `sync` each whitelisted Well, which has the Well's Pump store
 * its capped reserves. MultiFlowPump 0xBA150002660BbCA20675D1C1535Cd76C98A95b13 records
 * `type(uint128).max` as a capped reserve when a Stable2 Well's capped price is outside Stable2's
 * lookup table. Without the sync that placeholder is only read; with it,
 * the placeholder is stored and distorts the following Seasons too. The Stable2 Wells must
 * therefore be moved to the patched Pump (the Stable2 Pump repoint, a separate cut) before this
 * cut.
 *
 * `init` reverts while any whitelisted Well whose Well Function is Stable2 still has the old Pump
 * as one of its Pumps. It checks the Wells that Sunrise syncs, which are
 * {LibWhitelistedTokens.getWhitelistedWellLpTokens}. ConstantProduct2 Wells may stay on the old
 * Pump: ConstantProduct2 has no lookup table.
 *
 * @dev Delegatecalled by the Diamond through `diamondCut`, so the whitelist is read from the
 * Diamond's storage. Called directly, it reads its own empty storage and checks nothing.
 */
contract InitSeasonCut {
    /// @dev The MultiFlowPump that records a placeholder reserve for Stable2 Wells.
    address internal constant OLD_PUMP = 0xBA150002660BbCA20675D1C1535Cd76C98A95b13;
    /// @dev The Stable2 Well Function.
    address internal constant STABLE2 = 0xba150052e11591D0648b17A0E608511874921CBC;

    function init() external view {
        address[] memory wells = LibWhitelistedTokens.getWhitelistedWellLpTokens();
        for (uint256 i; i < wells.length; i++) {
            if (IWell(wells[i]).wellFunction().target != STABLE2) continue;
            Call[] memory pumps = IWell(wells[i]).pumps();
            for (uint256 j; j < pumps.length; j++) {
                require(
                    pumps[j].target != OLD_PUMP,
                    "InitSeasonCut: a Stable2 Well still uses the old Pump. Execute the Stable2 Pump repoint first."
                );
            }
        }
    }
}
