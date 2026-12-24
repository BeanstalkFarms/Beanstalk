/**
 * SPDX-License-Identifier: MIT
 **/

pragma solidity ^0.8.20;

import {LibRedundantMath256} from "contracts/libraries/LibRedundantMath256.sol";
import {LibConvert} from "contracts/libraries/Convert/LibConvert.sol";
import {LibConvertCapacity} from "contracts/libraries/Convert/LibConvertCapacity.sol";
import {LibWellMinting} from "contracts/libraries/Minting/LibWellMinting.sol";
import {LibDeltaB} from "contracts/libraries/Oracle/LibDeltaB.sol";
import {LibWhitelistedTokens} from "contracts/libraries/Silo/LibWhitelistedTokens.sol";

/**
 * @author Publius
 * @title ConvertGettersFacet contains view functions related to converting Deposited assets.
 **/
contract ConvertGettersFacet {
    using LibRedundantMath256 for uint256;
    struct WellConvertCapacityUsed {
        address well;
        uint256 wellConvertCapacityUsed;
    }

    struct ConvertCapacityUsed {
        uint256 overallConvertCapacityUsed;
        WellConvertCapacityUsed[] wellConvertCapacityUsed;
    }

    /**
     * @notice Returns the maximum amount that can be converted of `tokenIn` to `tokenOut`.
     * @dev Returns the peg or Unripe fair-value maximum, independent of remaining Convert Capacity
     * (see {getOverallConvertCapacity} and {getWellConvertCapacity}).
     */
    function getMaxAmountIn(
        address tokenIn,
        address tokenOut
    ) external view returns (uint256 amountIn) {
        return LibConvert.getMaxAmountIn(tokenIn, tokenOut);
    }

    /**
     * @notice Returns the amount of `tokenOut` recieved from converting `amountIn` of `tokenIn`.
     */
    function getAmountOut(
        address tokenIn,
        address tokenOut,
        uint256 amountIn
    ) external view returns (uint256 amountOut) {
        return LibConvert.getAmountOut(tokenIn, tokenOut, amountIn);
    }

    function overallCappedDeltaB() external view returns (int256 deltaB) {
        return LibDeltaB.overallCappedDeltaB();
    }

    /**
     * @notice returns the overall current deltaB for all whitelisted well tokens.
     */
    function overallCurrentDeltaB() external view returns (int256 deltaB) {
        return LibDeltaB.overallCurrentDeltaB();
    }

    /*
     * @notice returns the scaled deltaB, based on LP supply before and after convert
     */
    function scaledDeltaB(
        uint256 beforeLpTokenSupply,
        uint256 afterLpTokenSupply,
        int256 deltaB
    ) external pure returns (int256) {
        return LibDeltaB.scaledDeltaB(beforeLpTokenSupply, afterLpTokenSupply, deltaB);
    }

    /**
     * @notice Returns the multi-block MEV resistant deltaB for a given token using capped reserves from the well.
     * @param well The well for which to return the capped reserves deltaB
     * @return deltaB The capped reserves deltaB for the well
     */
    function cappedReservesDeltaB(address well) external view returns (int256 deltaB) {
        return LibDeltaB.cappedReservesDeltaB(well);
    }

    /**
     * @notice calculates the deltaB for a given well using the reserves.
     * @dev reverts if the bean reserve is less than the minimum,
     * or if the usd oracle fails.
     * This differs from the twaDeltaB, as this function should not be used within the sunrise function.
     * @return deltaB The deltaB using the reserves.
     */
    function calculateDeltaBFromReserves(
        address well,
        uint256[] memory reserves,
        uint256 lookback
    ) external view returns (int256) {
        return LibDeltaB.calculateDeltaBFromReserves(well, reserves, lookback);
    }

    /**
     * @notice Returns the overall Convert Capacity left: how much deltaB can be converted towards peg now.
     * @dev The overall capped deltaB, less what earlier converts used of it and did not return yet. See
     * {LibConvertCapacity}.
     */
    function getOverallConvertCapacity() external view returns (uint256) {
        LibConvertCapacity.Capacity memory c = _getCapacity(address(0));
        return LibConvert.remainingCapacity(LibConvert.abs(c.overallDeltaB), c.overallUsed);
    }

    /**
     * @notice returns the Convert Capacity left for a given well. See {getOverallConvertCapacity}.
     */
    function getWellConvertCapacity(address well) external view returns (uint256) {
        LibConvertCapacity.Capacity memory c = _getCapacity(well);
        return LibConvert.remainingCapacity(LibConvert.abs(c.inputDeltaB), c.inputUsed);
    }

    /**
     * @notice Returns the share of its recorded BDV, Grown Stalk and Rain Roots that a direct convert
     * between Beans and LP would lose now, out of 1e18, because its Well was moved against it.
     * @param well The Well converted to or from.
     * @param fromBeans True from Beans to LP, false from LP to Beans.
     * @dev See {LibConvertCapacity.missingOutput}. The BDV of the new Deposit is still at least the present
     * BDV of the output. Does not include the penalty for more than the Convert Capacity or away from peg.
     */
    function getMissingConvertOutput(address well, bool fromBeans) external view returns (uint256) {
        return LibConvertCapacity.missingOutput(well, fromBeans);
    }

    /**
     * @notice Returns the Convert Capacity that earlier converts used and that did not return yet.
     * @dev The parameter was a block number. It is ignored: capacity does not return with a new block.
     */
    function getUsedConvertCapacity(
        uint256
    ) external view returns (ConvertCapacityUsed memory usedConvertCapacity) {
        address[] memory tokens = LibWhitelistedTokens.getWhitelistedWellLpTokens();
        usedConvertCapacity.wellConvertCapacityUsed = new WellConvertCapacityUsed[](tokens.length);
        if (tokens.length == 0) return usedConvertCapacity;
        usedConvertCapacity.overallConvertCapacityUsed = _getCapacity(address(0)).overallUsed;
        for (uint i; i < tokens.length; i++) {
            usedConvertCapacity.wellConvertCapacityUsed[i] = WellConvertCapacityUsed(
                tokens[i],
                LibConvertCapacity.usedOfWell(tokens[i], LibDeltaB.cappedReservesDeltaB(tokens[i]))
            );
        }
    }

    function _getCapacity(
        address well
    ) private view returns (LibConvertCapacity.Capacity memory capacity) {
        capacity.inputToken = well;
        if (well != address(0)) capacity.inputDeltaB = LibDeltaB.cappedReservesDeltaB(well);
        capacity.overallDeltaB = LibDeltaB.overallCappedDeltaB();
        return LibConvertCapacity.load(capacity);
    }

    /**
     * @notice Calculates the bdv penalized by a convert.
     * @dev See {LibConvert.calculateStalkPenalty}. The `before` values of `dbs` are the capped
     * reserves deltaB, and the `after` values add the change that the convert makes. See
     * {LibPipelineConvert.prepareStalkPenaltyCalculation} for how Beanstalk sets them. The capacity
     * amounts returned are those used by this convert, excluding any used earlier.
     */
    function calculateStalkPenalty(
        LibConvert.DeltaBStorage memory dbs,
        uint256 bdvConverted,
        uint256 overallConvertCapacity,
        address inputToken,
        address outputToken
    )
        external
        view
        returns (
            uint256 stalkPenaltyBdv,
            uint256 overallConvertCapacityUsed,
            uint256 inputTokenAmountUsed,
            uint256 outputTokenAmountUsed
        )
    {
        return
            LibConvert.calculateStalkPenalty(
                dbs,
                bdvConverted,
                overallConvertCapacity,
                LibConvertCapacity.load(LibConvert.getCappedDeltaBs(inputToken, outputToken))
            );
    }
}
