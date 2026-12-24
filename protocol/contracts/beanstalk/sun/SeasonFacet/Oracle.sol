// SPDX-License-Identifier: MIT

pragma solidity ^0.8.20;

import {C} from "contracts/C.sol";
import {ReentrancyGuard} from "contracts/beanstalk/ReentrancyGuard.sol";
import {LibWellMinting} from "contracts/libraries/Minting/LibWellMinting.sol";
import {LibRedundantMathSigned256} from "contracts/libraries/LibRedundantMathSigned256.sol";
import {LibWhitelistedTokens} from "contracts/libraries/Silo/LibWhitelistedTokens.sol";
import {IWell} from "contracts/interfaces/basin/IWell.sol";
import {LibFlood} from "contracts/libraries/Silo/LibFlood.sol";

/**
 * @title Oracle
 * @author Publius, Chaikitty, Brean
 * @notice Tracks the Delta B in available pools.
 */
contract Oracle is ReentrancyGuard {
    using LibRedundantMathSigned256 for int256;

    //////////////////// ORACLE INTERNAL ////////////////////

    /**
     * @return deltaB The time weighted average deltaB of all Wells over the last Season.
     * @return observedDeltaBs The same per Well, without the limit on what is minted. Limits a Flood, see
     * {LibFlood.boundSopAllocations}.
     */
    function stepOracle()
        internal
        returns (int256 deltaB, LibFlood.WellDeltaB[] memory observedDeltaBs)
    {
        address[] memory tokens = LibWhitelistedTokens.getWhitelistedWellLpTokens();
        observedDeltaBs = new LibFlood.WellDeltaB[](tokens.length);
        for (uint256 i = 0; i < tokens.length; i++) {
            syncWell(tokens[i]);
            (int256 wellDeltaB, int256 observedDeltaB) = LibWellMinting.capture(tokens[i]);
            observedDeltaBs[i] = LibFlood.WellDeltaB(tokens[i], observedDeltaB);
            deltaB = deltaB.add(wellDeltaB);
        }
        s.sys.season.timestamp = block.timestamp;
    }

    /**
     * @dev Has the Well update its Pump before the Oracle snapshots the Pump's cumulative reserves.
     *
     * Until a Multi Flow Pump is updated, its cumulative reserves are an estimate: all the time since
     * its last update is valued at the reserves capped as of the read. A snapshot taken from that
     * estimate is revalued at the next Sunrise, at a later and wider cap, so the time weighted average
     * over the Season can exceed any reserves the Well held. Parking liquidity in a Well that has not
     * been traded for a while, shortly before a Sunrise, inflates that Well's deltaB this way.
     *
     * `sync` updates the Pump with the Well's current reserves, so the snapshot is the Pump's stored
     * value and the next Season's average covers only that Season. Any LP that `sync` mints for tokens
     * donated to the Well goes to Beanstalk. A failed `sync` must not stop the Sunrise, so the
     * Oracle then reads the Pump as before.
     */
    function syncWell(address well) private {
        try IWell(well).sync(address(this), 0) {} catch {}
    }
}
