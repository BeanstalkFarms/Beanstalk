// SPDX-License-Identifier: MIT

pragma solidity ^0.8.20;

import {C} from "contracts/C.sol";
import {LibConvert} from "./LibConvert.sol";
import {LibConvertCapacity} from "./LibConvertCapacity.sol";
import {AdvancedPipeCall} from "contracts/interfaces/IPipeline.sol";
import {LibWell} from "../Well/LibWell.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {LibWhitelistedTokens} from "contracts/libraries/Silo/LibWhitelistedTokens.sol";
import {LibDeltaB} from "contracts/libraries/Oracle/LibDeltaB.sol";
import {IPipeline, PipeCall} from "contracts/interfaces/IPipeline.sol";
import {LibConvertData} from "contracts/libraries/Convert/LibConvertData.sol";
import {LibTokenSilo} from "contracts/libraries/Silo/LibTokenSilo.sol";
import {LibAppStorage, AppStorage} from "contracts/libraries/LibAppStorage.sol";
import {LibBarnRaise} from "contracts/libraries/LibBarnRaise.sol";
import {IWell, Call} from "contracts/interfaces/basin/IWell.sol";
import {IBeanstalkWellFunction} from "contracts/interfaces/basin/IBeanstalkWellFunction.sol";

/**
 * @title LibPipelineConvert
 * @author pizzaman1337, Brean
 */
library LibPipelineConvert {
    using LibConvertData for bytes;
    /**
     * @notice contains data for a convert that uses Pipeline.
     * @param tradeBdv The BDV of what was converted, at Pump prices. The penalty is a share of it.
     * @param inputLp The LP converted from, 0 if the input is Beans.
     * @param outputLp The LP converted to, 0 if the output is Beans.
     * @param addedLp The part of `outputLp` that is worth more than the BDV removed from the Silo.
     * @param capacity The Convert Capacity before the convert.
     * @param missing Of a direct convert between Beans and LP. See {LibConvertCapacity.missingOutput}.
     */
    struct PipelineConvertData {
        uint256 grownStalk;
        LibConvert.DeltaBStorage deltaB;
        uint256 stalkPenaltyBdv;
        address user;
        uint256 tradeBdv;
        uint256 inputLp;
        uint256 outputLp;
        uint256 addedLp;
        uint256[] initialLpSupply;
        LibConvertCapacity.Capacity capacity;
        uint256 missing;
    }

    // The capped reserves impact of the LP converted is used if it is larger than the measured
    // change. A convert that is not hidden by other trades measures the same impact, except for
    // rounding and any difference between the current and capped reserves. 1% is allowed for both,
    // such that a convert up to the exact limit, or a balanced LP -> LP convert, is not penalized.
    uint256 internal constant IMPACT_PRECISION = 100;
    uint256 internal constant IMPACT_USED = 99;

    function executePipelineConvert(
        address inputToken,
        address outputToken,
        uint256 fromAmount,
        uint256 fromBdv,
        uint256 initialGrownStalk,
        AdvancedPipeCall[] memory advancedPipeCalls
    ) external returns (uint256 toAmount, uint256 newGrownStalk, uint256 newBdv) {
        PipelineConvertData memory pipeData = LibPipelineConvert.populatePipelineConvertData(
            inputToken,
            outputToken
        );

        IERC20(inputToken).transfer(C.PIPELINE, fromAmount);
        IPipeline(C.PIPELINE).advancedPipe(advancedPipeCalls);

        // user MUST leave final assets in pipeline, allowing us to verify that the farm has been called successfully.
        // this also let's us know how many assets to attempt to pull out of the final type
        toAmount = transferTokensFromPipeline(outputToken);

        newBdv = LibTokenSilo.beanDenominatedValue(outputToken, toAmount);

        // Nothing carries over. If `newBdv` is 0, the Deposit of the output reverts.
        if (newBdv == 0 || fromBdv == 0) return (toAmount, 0, newBdv);

        // Calculate stalk penalty using the capped deltaB and the change in deltaB of pools, and the
        // capped deltaB is passed in to setup max convert power.
        _setConverted(pipeData, inputToken, outputToken, fromAmount, toAmount, fromBdv, newBdv);
        pipeData.stalkPenaltyBdv = prepareStalkPenaltyCalculation(
            inputToken,
            outputToken,
            pipeData,
            pipeData.tradeBdv
        );

        // scale initial grown stalk proportionally to the bdv lost (if any)
        if (newBdv < fromBdv) {
            initialGrownStalk = (initialGrownStalk * newBdv) / fromBdv;
        }

        // Update grownStalk amount with penalty applied
        newGrownStalk =
            (initialGrownStalk * (pipeData.tradeBdv - pipeData.stalkPenaltyBdv)) /
            pipeData.tradeBdv;
    }

    /**
     * @notice Sets the BDV and the LP that a Pipeline convert is penalized on.
     * @dev The penalty is a share of the Grown Stalk: the BDV penalized, divided by `tradeBdv`. Both
     * must describe the same assets, or the penalty can be diluted by assets that are added within
     * the pipeline calls, which can be withdrawn again right after.
     *
     * - If the input is LP, `tradeBdv` is the BDV of that LP now. It can differ from `fromBdv`, the
     *   BDV recorded when the LP was Deposited. It does not depend on the output.
     * - If the input is Beans, `tradeBdv` is the BDV of the whole output. Any LP added within the
     *   pipeline calls is in `outputLp` and `addedLp`, and raises the minimum penalty in proportion.
     *   See {LibConvertCapacity.impactOfLp}.
     *
     * For LP -> LP, the output that counts is worth as much as the input, so that the impacts compared in
     * {_leastChange} are those of the same value. See {LibConvertCapacity.twoWells}.
     */
    function _setConverted(
        PipelineConvertData memory pipeData,
        address inputToken,
        address outputToken,
        uint256 fromAmount,
        uint256 toAmount,
        uint256 fromBdv,
        uint256 newBdv
    ) private view {
        pipeData.tradeBdv = newBdv;
        if (LibWell.isWell(inputToken)) {
            pipeData.inputLp = fromAmount;
            pipeData.tradeBdv = LibTokenSilo.tryBeanDenominatedValue(inputToken, fromAmount);
            // The BDV of LP cannot be read if its Well has too few Beans.
            if (pipeData.tradeBdv == 0) pipeData.tradeBdv = newBdv < fromBdv ? newBdv : fromBdv;
        }
        if (LibWell.isWell(outputToken)) {
            pipeData.outputLp = Math.mulDiv(toAmount, pipeData.tradeBdv, newBdv);
            if (pipeData.inputLp == 0 && newBdv > fromBdv) {
                // Rounds down, so some of `outputLp` is always left.
                pipeData.addedLp = Math.mulDiv(toAmount, newBdv - fromBdv, newBdv);
            }
        }
    }

    /**
     * @notice Calculates the stalk penalty for a convert. Updates convert capacity used.
     * @param pipeData The state before the convert. See {populatePipelineConvertData}.
     * @param bdvConverted The BDV that can be penalized.
     *
     * @dev Whether a convert is towards or against peg is judged from the capped reserves, which
     * cannot be moved within a block. The current reserves are only used to measure the change
     * that the convert makes. Otherwise a swap before the convert could place the current reserves
     * on either side of peg, and a convert against peg would not be penalized.
     *
     * The measured change can itself be hidden: a trade within the pipeline calls can undo the
     * effect of the convert until after the second measurement. LP can also be brought from outside
     * the Silo, such that the Well does not change at all. The overall change is therefore at least
     * the impact of the LP converted. See {_leastChange}.
     *
     * For a convert between Beans and LP, all of that impact is in one Well. The change of that Well
     * has the same minimum. For LP -> LP, see {_lpToLpPenalty}.
     *
     * Every change is scaled to the LP supply of the capped reserves, as the Convert Capacity is. See
     * {LibConvertCapacity.wellAfterConverts}. From LP to Beans, the minimum does that already. The measured
     * change is only larger if the calls also trade, and it is not scaled up: an earlier convert can have
     * used capacity without moving the Well, and a later one must not pay for that.
     */
    function prepareStalkPenaltyCalculation(
        address inputToken,
        address outputToken,
        PipelineConvertData memory pipeData,
        uint256 bdvConverted
    ) public returns (uint256) {
        bool adding = LibWell.isWell(outputToken);
        if (LibWell.isWell(inputToken) == adding) return _lpToLpPenalty(pipeData, bdvConverted);

        LibConvert.DeltaBStorage memory dbs = pipeData.deltaB;
        LibConvertCapacity.Capacity memory c = pipeData.capacity;
        address well = adding ? outputToken : inputToken;
        int256 deltaB = adding ? c.outputDeltaB : c.inputDeltaB;
        LibConvertCapacity.WellAfterConverts memory w;
        int256 leastChange;
        {
            // A convert against the peg of the Well is penalized in full. The earlier converts do not matter.
            uint256 used = adding == (deltaB > 0) ? (adding ? c.outputUsed : c.inputUsed) : 0;
            w = LibConvertCapacity.wellAfterConverts(well, deltaB, used);
            uint256 impact = LibConvertCapacity.impactOfLp(
                well,
                adding ? pipeData.outputLp : pipeData.inputLp,
                pipeData.addedLp,
                w,
                adding
            );
            leastChange = adding ? _leastChange(0, impact) : _leastChange(impact, 0);
        }
        int256 overallChange = LibDeltaB.scaledOverallCurrentDeltaB(pipeData.initialLpSupply) -
            dbs.beforeOverallDeltaB;
        int256 change = _scaledCurrentDeltaB(well, pipeData.initialLpSupply) -
            (adding ? dbs.beforeOutputTokenDeltaB : dbs.beforeInputTokenDeltaB);
        if (adding) (change, overallChange) = _rescale(change, overallChange, w);

        change = _atLeast(change, leastChange);
        (dbs.beforeInputTokenDeltaB, dbs.afterInputTokenDeltaB) = adding
            ? (int256(0), int256(0))
            : (deltaB, deltaB + change);
        (dbs.beforeOutputTokenDeltaB, dbs.afterOutputTokenDeltaB) = adding
            ? (deltaB, deltaB + change)
            : (int256(0), int256(0));
        dbs.beforeOverallDeltaB = c.overallDeltaB;
        dbs.afterOverallDeltaB = c.overallDeltaB + _atLeast(overallChange, leastChange);

        return _beanLpPenalty(pipeData, w, bdvConverted, leastChange, adding);
    }

    /**
     * @notice Uses the Convert Capacity of a convert between Beans and LP, and returns the BDV penalized.
     * @dev {LibConvert} penalizes a share of the change in deltaB. In a Stable2
     * Well, that is not the same share of the LP: the first LP added moves deltaB the most, and the last
     * LP removed does. The LP that makes the part of the change that is not penalized keeps its Grown
     * Stalk, and all other LP loses it. The change is at most the impact of the LP converted: the calls
     * of a Pipeline convert can also trade, and that must not make more LP fit.
     * @param leastChange See {_leastChange}.
     * @param adding True from Beans to LP.
     */
    function _beanLpPenalty(
        PipelineConvertData memory pipeData,
        LibConvertCapacity.WellAfterConverts memory w,
        uint256 bdvConverted,
        int256 leastChange,
        bool adding
    ) private returns (uint256 penalty) {
        uint256 impact = (LibConvert.abs(leastChange) * IMPACT_PRECISION) / IMPACT_USED;
        uint256 lp = adding ? pipeData.outputLp : pipeData.inputLp;
        {
            // Trades in the calls use no capacity. The move of the LP itself is up to 1% off.
            uint256 maxUsed = (impact * IMPACT_PRECISION) / IMPACT_USED;
            // LP that was added within the calls pays, but uses no capacity: it was not in the Silo, and
            // can be borrowed. Otherwise a Deposit of 1 Bean could use up the capacity of everyone.
            if (pipeData.addedLp > 0) maxUsed = Math.mulDiv(maxUsed, lp - pipeData.addedLp, lp);
            penalty = LibConvert.applyStalkPenalty(
                pipeData.deltaB,
                bdvConverted,
                maxUsed,
                pipeData.capacity
            );
        }
        if (penalty == 0 || penalty >= bdvConverted || leastChange == 0) return penalty;

        uint256 change = Math.min(
            LibConvert.abs(
                pipeData.deltaB.afterOverallDeltaB - pipeData.deltaB.beforeOverallDeltaB
            ),
            impact
        );
        uint256 lpWithin = LibConvertCapacity.lpForChange(
            adding ? pipeData.capacity.outputToken : pipeData.capacity.inputToken,
            w,
            Math.mulDiv(change, bdvConverted - penalty, bdvConverted),
            adding
        );
        return bdvConverted - Math.mulDiv(bdvConverted, Math.min(lpWithin, lp), lp);
    }

    /**
     * @notice Uses the Convert Capacity of a convert between two Wells, and returns the BDV penalized.
     * @dev It raises deltaB in one Well and lowers it in another. It is penalized on what does not cancel out.
     * The change of each Well has no minimum: a balanced LP -> LP convert moves a Deposit between Wells for
     * free, as it moves no price. See {LibConvertCapacity.twoWells} for the state it is penalized from.
     *
     * Converts that hid their effect count as if they had moved the Wells, which can make them look closer to
     * peg than they are. So it is also penalized at least as much as if there had been none. Otherwise an owner
     * could use up the capacity of a Well whose LP is mostly Beans, to leave it for free.
     *
     * It uses no more capacity than the least change of its own LP, whatever else moved the Wells in its calls,
     * and of a Well only if its LP moves that Well toward peg. Otherwise a small Deposit could use up the
     * capacity of everyone for free, with a trade in the calls that is undone after.
     */
    function _lpToLpPenalty(
        PipelineConvertData memory pipeData,
        uint256 bdvConverted
    ) private returns (uint256 penalty) {
        LibConvert.DeltaBStorage memory dbs = pipeData.deltaB;
        LibConvertCapacity.Capacity memory c = pipeData.capacity;
        // The changes.
        dbs.afterOverallDeltaB =
            LibDeltaB.scaledOverallCurrentDeltaB(pipeData.initialLpSupply) -
            dbs.beforeOverallDeltaB;
        if (LibWell.isWell(c.inputToken)) {
            dbs.afterInputTokenDeltaB =
                _scaledCurrentDeltaB(c.inputToken, pipeData.initialLpSupply) -
                dbs.beforeInputTokenDeltaB;
        }
        if (c.outputToken != c.inputToken) {
            dbs.afterOutputTokenDeltaB =
                _scaledCurrentDeltaB(c.outputToken, pipeData.initialLpSupply) -
                dbs.beforeOutputTokenDeltaB;
        }

        LibConvertCapacity.TwoWells memory t;
        LibConvert.PenaltyData memory used;
        int256 leastChange;
        (penalty, leastChange) = _lpToLpCharge(pipeData, c, bdvConverted, t, used);
        uint256 most = (LibConvert.abs(leastChange) * IMPACT_PRECISION) / IMPACT_USED;
        LibConvertCapacity.useOfTwoWells(
            c,
            t,
            [used.inputToken, used.outputToken, used.overall],
            leastChange,
            most
        );
        if (c.inputUsed > 0 || c.outputUsed > 0) {
            (c.inputUsed, c.outputUsed, c.overallUsed) = (0, 0, 0);
            (uint256 alone, ) = _lpToLpCharge(pipeData, c, bdvConverted, t, used);
            penalty = Math.max(penalty, alone);
        }
    }

    /**
     * @param c The Convert Capacity that it is penalized from.
     * @param t / @param used Are set.
     */
    function _lpToLpCharge(
        PipelineConvertData memory pipeData,
        LibConvertCapacity.Capacity memory c,
        uint256 bdvConverted,
        LibConvertCapacity.TwoWells memory t,
        LibConvert.PenaltyData memory used
    ) private view returns (uint256 penalty, int256 leastChange) {
        LibConvertCapacity.TwoWells memory wells = LibConvertCapacity.twoWells(
            c,
            pipeData.inputLp,
            pipeData.outputLp
        );
        (t.left, t.growth, t.base) = (wells.left, wells.growth, wells.base);
        (t.raised, t.lowered) = (wells.raised, wells.lowered);
        leastChange = _leastChange(wells.raised, wells.lowered);

        LibConvert.DeltaBStorage memory changes = pipeData.deltaB;
        LibConvert.DeltaBStorage memory dbs;
        dbs.beforeInputTokenDeltaB = t.left.inputDeltaB;
        dbs.afterInputTokenDeltaB = t.left.inputDeltaB + changes.afterInputTokenDeltaB;
        dbs.beforeOutputTokenDeltaB = t.left.outputDeltaB;
        dbs.afterOutputTokenDeltaB = t.left.outputDeltaB + changes.afterOutputTokenDeltaB;
        dbs.beforeOverallDeltaB = t.left.overallDeltaB;
        dbs.afterOverallDeltaB =
            t.left.overallDeltaB +
            _atLeast(changes.afterOverallDeltaB, leastChange);
        (penalty, used.overall, used.inputToken, used.outputToken) = LibConvert
            .calculateStalkPenalty(dbs, bdvConverted, LibConvert.abs(t.left.overallDeltaB), t.left);
    }

    /**
     * @notice returns the least change in deltaB that the LP converted must have made. Positive if it
     * raises deltaB, negative if it lowers deltaB, and 0 if there is none.
     * @param raised / @param lowered The impacts of the LP converted from and to.
     * @dev The impacts are priced on the capped reserves. See {LibDeltaB.beanLpConvertImpact}.
     * Converting from LP raises deltaB, and converting to LP lowers it. A convert between two Wells
     * does both. They cancel out if the LP of both holds the same share of Beans by value, and do not
     * otherwise (e.g. Stable2 and ConstantProduct2 Wells, away from peg). If that were ignored, a
     * Bean <> LP convert could be routed through the Well with the smallest impact.
     */
    function _leastChange(uint256 raised, uint256 lowered) private pure returns (int256) {
        int256 minRaise = int256((raised * IMPACT_USED) / IMPACT_PRECISION) - int256(lowered);
        if (minRaise > 0) return minRaise;
        int256 minDrop = int256((lowered * IMPACT_USED) / IMPACT_PRECISION) - int256(raised);
        return minDrop > 0 ? -minDrop : int256(0);
    }

    /**
     * @notice returns the measured `change`, or `least` if that is further in its own direction.
     */
    function _atLeast(int256 change, int256 least) private pure returns (int256) {
        if (least > 0) return change > least ? change : least;
        if (least < 0) return change < least ? change : least;
        return change;
    }

    /**
     * @notice Scales the change in deltaB of the Well of `w` to the LP supply before the earlier converts,
     * also where it is part of the overall change.
     */
    function _rescale(
        int256 change,
        int256 overallChange,
        LibConvertCapacity.WellAfterConverts memory w
    ) private pure returns (int256, int256) {
        int256 scaled = (change * int256(w.base)) / int256(w.growth);
        return (scaled, overallChange + scaled - change);
    }

    /**
     * @notice returns the current deltaB of a whitelisted well, scaled by the change in LP supply.
     */
    function _scaledCurrentDeltaB(
        address well,
        uint256[] memory initialLpSupply
    ) private view returns (int256) {
        uint256 i = LibWhitelistedTokens.getIndexFromWhitelistedWellLpTokens(well);
        return LibDeltaB.scaledCurrentDeltaB(well, initialLpSupply[i]);
    }

    /**
     * @notice returns how much the LP supply of `well` changed since `initialLpSupply`.
     * @dev Used for converts that do not use Pipeline. Those change the LP supply only by the amount
     * of LP converted.
     */
    function _lpSupplyChange(
        address well,
        uint256[] memory initialLpSupply
    ) private view returns (uint256) {
        uint256 i = LibWhitelistedTokens.getIndexFromWhitelistedWellLpTokens(well);
        return LibConvert.abs(int256(IERC20(well).totalSupply()) - int256(initialLpSupply[i]));
    }

    /**
     * @notice Determines input token amount left in pipeline and returns to Beanstalk
     * @param tokenOut The token to pull out of pipeline
     */
    function transferTokensFromPipeline(address tokenOut) internal returns (uint256 amountOut) {
        amountOut = IERC20(tokenOut).balanceOf(C.PIPELINE);
        require(amountOut > 0, "Convert: No output tokens left in pipeline");

        PipeCall memory p;
        p.target = address(tokenOut);
        p.data = abi.encodeWithSelector(IERC20.transfer.selector, address(this), amountOut);
        C.pipeline().pipe(p);
    }

    function populatePipelineConvertData(
        address fromToken,
        address toToken
    ) internal view returns (PipelineConvertData memory pipeData) {
        pipeData.deltaB.beforeOverallDeltaB = LibDeltaB.overallCurrentDeltaB();
        pipeData.deltaB.beforeInputTokenDeltaB = LibDeltaB.getCurrentDeltaB(fromToken);
        pipeData.deltaB.beforeOutputTokenDeltaB = LibDeltaB.getCurrentDeltaB(toToken);
        pipeData.initialLpSupply = LibDeltaB.getLpSupply();
        pipeData.capacity = LibConvertCapacity.load(
            LibConvert.getCappedDeltaBs(fromToken, toToken)
        );
    }

    /**
     * @notice Determines the convert state and populates pipeline data if necessary
     */
    function getConvertState(
        bytes calldata convertData
    ) public view returns (PipelineConvertData memory pipeData) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        LibConvertData.ConvertKind kind = convertData.convertKind();
        address toToken;
        address fromToken;
        if (
            kind == LibConvertData.ConvertKind.BEANS_TO_WELL_LP ||
            kind == LibConvertData.ConvertKind.WELL_LP_TO_BEANS
        ) {
            if (kind == LibConvertData.ConvertKind.BEANS_TO_WELL_LP) {
                (, , toToken) = convertData.convertWithAddress();
                fromToken = s.sys.tokens.bean;
                require(LibWell.isWell(toToken), "Convert: Invalid Well");
            } else {
                (, , fromToken) = convertData.convertWithAddress();
                toToken = s.sys.tokens.bean;
                require(LibWell.isWell(fromToken), "Convert: Invalid Well");
            }

            pipeData = populatePipelineConvertData(fromToken, toToken);
            bool adding = kind == LibConvertData.ConvertKind.BEANS_TO_WELL_LP;
            pipeData.missing = LibConvertCapacity.missingOutput(
                adding ? toToken : fromToken,
                adding
            );
        } else if (isUnripeWellConvert(kind)) {
            (fromToken, toToken) = unripeWellConvertTokens(kind);
            pipeData = populatePipelineConvertData(fromToken, toToken);
        }
    }

    /**
     * @notice Whether `kind` converts between Unripe Beans and Unripe LP through the
     * Barn Raise Well.
     */
    function isUnripeWellConvert(LibConvertData.ConvertKind kind) internal pure returns (bool) {
        return
            kind == LibConvertData.ConvertKind.UNRIPE_BEANS_TO_UNRIPE_LP ||
            kind == LibConvertData.ConvertKind.UNRIPE_LP_TO_UNRIPE_BEANS;
    }

    /**
     * @notice The tokens an Unripe Well convert moves in the Barn Raise Well.
     * @dev An Unripe Well convert removes or adds the Unripe token's underlying, so the Well
     * sees the same trade as a Ripe Bean <> Well LP convert. The Convert Capacity checks are
     * therefore run against the underlying tokens, not the Unripe tokens.
     */
    function unripeWellConvertTokens(
        LibConvertData.ConvertKind kind
    ) internal view returns (address fromToken, address toToken) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        if (kind == LibConvertData.ConvertKind.UNRIPE_LP_TO_UNRIPE_BEANS) {
            fromToken = LibBarnRaise.getBarnRaiseWell();
            toToken = s.sys.tokens.bean;
        } else {
            fromToken = s.sys.tokens.bean;
            toToken = LibBarnRaise.getBarnRaiseWell();
        }
    }

    /**
     * @notice reverts if the convert would be penalized.
     * @dev used in {ConvertFacet.convert}
     */
    function checkForValidConvertAndUpdateConvertCapacity(
        PipelineConvertData memory pipeData,
        bytes calldata convertData,
        address fromToken,
        address toToken
    ) public {
        LibConvertData.ConvertKind kind = convertData.convertKind();
        if (
            kind == LibConvertData.ConvertKind.BEANS_TO_WELL_LP ||
            kind == LibConvertData.ConvertKind.WELL_LP_TO_BEANS
        ) {
            if (LibWell.isWell(fromToken)) {
                pipeData.inputLp = _lpSupplyChange(fromToken, pipeData.initialLpSupply);
            } else {
                pipeData.outputLp = _lpSupplyChange(toToken, pipeData.initialLpSupply);
            }

            // The penalty and the Convert Capacity used are capped at the BDV passed in. Pass the
            // maximum: all that this convert moves is from the Silo, and the BDV recorded for old LP
            // can be far below what it is worth now.
            pipeData.stalkPenaltyBdv = prepareStalkPenaltyCalculation(
                fromToken,
                toToken,
                pipeData,
                type(uint256).max
            );

            require(pipeData.stalkPenaltyBdv == 0, "Convert: Non-zero Stalk Penalty");
        } else if (isUnripeWellConvert(kind)) {
            _checkUnripeWellConvert(pipeData, kind);
        }
    }

    /**
     * @notice Reverts unless an Unripe Well convert moved the Barn Raise Well towards peg,
     * in the direction and within the amount that the Well's capped reserves allow for this
     * block. Updates the Convert Capacity used.
     * @dev The amount an Unripe Well convert may move is derived from the Well's current
     * reserves ({LibWellConvert.lpToPeg}, {LibWellConvert.beansToPeg}), which the caller can
     * change within the same transaction. Without this check a caller can reopen room to
     * convert as often as they like. The capped reserves cannot be moved within a block, so:
     *  - the convert must be in the direction that the capped reserves are off peg; and
     *  - all converts in a block, Ripe and Unripe together, are limited to the capped deltaB.
     * Any shortfall reverts. There is no partial penalty as there is for Pipeline converts,
     * because an Unripe Well convert spends shared underlying, not just the caller's Stalk.
     */
    function _checkUnripeWellConvert(
        PipelineConvertData memory pipeData,
        LibConvertData.ConvertKind kind
    ) private {
        (address fromToken, address toToken) = unripeWellConvertTokens(kind);
        // The Barn Raise Well is the input (LP -> Beans) or the output (Beans -> LP).
        require(
            kind == LibConvertData.ConvertKind.UNRIPE_LP_TO_UNRIPE_BEANS
                ? pipeData.capacity.inputDeltaB < 0
                : pipeData.capacity.outputDeltaB > 0,
            "Convert: Unripe convert against capped deltaB"
        );

        if (kind == LibConvertData.ConvertKind.UNRIPE_LP_TO_UNRIPE_BEANS) {
            pipeData.inputLp = _lpSupplyChange(fromToken, pipeData.initialLpSupply);
        } else {
            pipeData.outputLp = _lpSupplyChange(toToken, pipeData.initialLpSupply);
        }

        // The penalty is capped at the BDV passed in. Pass the maximum so that any amount
        // against peg or over capacity is reported, however small the Deposit.
        pipeData.stalkPenaltyBdv = prepareStalkPenaltyCalculation(
            fromToken,
            toToken,
            pipeData,
            type(uint256).max
        );

        require(pipeData.stalkPenaltyBdv == 0, "Convert: Unripe convert exceeds capacity");
    }
}
