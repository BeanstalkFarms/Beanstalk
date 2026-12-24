// SPDX-License-Identifier: MIT

pragma solidity ^0.8.20;

import {LibRedundantMath256} from "contracts/libraries/LibRedundantMath256.sol";
import {LibUnripeConvert} from "./LibUnripeConvert.sol";
import {LibLambdaConvert} from "./LibLambdaConvert.sol";
import {LibConvertData} from "./LibConvertData.sol";
import {LibConvertCapacity} from "./LibConvertCapacity.sol";
import {LibWellConvert} from "./LibWellConvert.sol";
import {LibChopConvert} from "./LibChopConvert.sol";
import {LibWell} from "contracts/libraries/Well/LibWell.sol";
import {LibBarnRaise} from "contracts/libraries/LibBarnRaise.sol";
import {AppStorage, LibAppStorage} from "contracts/libraries/LibAppStorage.sol";
import {LibWellMinting} from "contracts/libraries/Minting/LibWellMinting.sol";
import {C} from "contracts/C.sol";
import {LibRedundantMathSigned256} from "contracts/libraries/LibRedundantMathSigned256.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {LibDeltaB} from "contracts/libraries/Oracle/LibDeltaB.sol";
import {LibSilo} from "contracts/libraries/Silo/LibSilo.sol";
import {LibTractor} from "contracts/libraries/LibTractor.sol";
import {LibGerminate} from "contracts/libraries/Silo/LibGerminate.sol";
import {LibTokenSilo} from "contracts/libraries/Silo/LibTokenSilo.sol";
import {GerminationSide} from "contracts/beanstalk/storage/System.sol";
import {LibBytes} from "contracts/libraries/LibBytes.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/**
 * @title LibConvert
 * @author Publius, deadmanwalking
 */
library LibConvert {
    using LibRedundantMath256 for uint256;
    using LibConvertData for bytes;
    using LibWell for address;
    using LibRedundantMathSigned256 for int256;
    using SafeCast for uint256;

    /// @dev How much BDV a convert with {ConvertFacet.convert} can gain before the rest of its output
    /// germinates. 0.5% of the BDV of the input.
    uint256 internal constant MAX_BDV_GAIN = 0.005e18;
    uint256 internal constant BDV_GAIN_PRECISION = 1e18;

    // A Pipeline convert can gain a little BDV from rounding. A gain of less than 0.001 BDV and less
    // than 0.001% is not worth a Deposit of its own. See {_depositPipelineConvertOutput}.
    uint256 internal constant DUST_BDV = 1e3;
    uint256 internal constant DUST_BDV_RATIO = 100_000;

    struct AssetsRemovedConvert {
        LibSilo.Removed active;
        uint256[] bdvsRemoved;
        uint256[] stalksRemoved;
        uint256[] depositIds;
    }

    struct DeltaBStorage {
        int256 beforeInputTokenDeltaB;
        int256 afterInputTokenDeltaB;
        int256 beforeOutputTokenDeltaB;
        int256 afterOutputTokenDeltaB;
        int256 beforeOverallDeltaB;
        int256 afterOverallDeltaB;
    }

    struct PenaltyData {
        uint256 inputToken;
        uint256 outputToken;
        uint256 overall;
    }
    struct StalkPenaltyData {
        PenaltyData directionOfPeg;
        PenaltyData againstPeg;
        PenaltyData capacity;
        uint256 convertCapacityPenalty;
    }

    event RemoveDeposit(
        address indexed account,
        address indexed token,
        int96 stem,
        uint256 amount,
        uint256 bdv
    );

    event RemoveDeposits(
        address indexed account,
        address indexed token,
        int96[] stems,
        uint256[] amounts,
        uint256 amount,
        uint256[] bdvs
    );

    struct ConvertParams {
        address toToken;
        address fromToken;
        uint256 fromAmount;
        uint256 toAmount;
        address account;
        bool decreaseBDV;
    }

    /**
     * @notice Takes in bytes object that has convert input data encoded into it for a particular convert for
     * a specified pool and returns the in and out convert amounts and token addresses and bdv
     * @param convertData Contains convert input parameters for a specified convert
     * note account and decreaseBDV variables are initialized at the start
     * as address(0) and false respectively and remain that way if a convert is not anti-lambda-lambda
     * If it is anti-lambda, account is the address of the account to update the deposit
     * and decreaseBDV is true
     */
    function convert(bytes calldata convertData) external returns (ConvertParams memory cp) {
        LibConvertData.ConvertKind kind = convertData.convertKind();

        if (kind == LibConvertData.ConvertKind.BEANS_TO_WELL_LP) {
            (cp.toToken, cp.fromToken, cp.toAmount, cp.fromAmount) = LibWellConvert
                .convertBeansToLP(convertData);
        } else if (kind == LibConvertData.ConvertKind.WELL_LP_TO_BEANS) {
            (cp.toToken, cp.fromToken, cp.toAmount, cp.fromAmount) = LibWellConvert
                .convertLPToBeans(convertData);
        } else if (kind == LibConvertData.ConvertKind.UNRIPE_BEANS_TO_UNRIPE_LP) {
            (cp.toToken, cp.fromToken, cp.toAmount, cp.fromAmount) = LibUnripeConvert
                .convertBeansToLP(convertData);
        } else if (kind == LibConvertData.ConvertKind.UNRIPE_LP_TO_UNRIPE_BEANS) {
            (cp.toToken, cp.fromToken, cp.toAmount, cp.fromAmount) = LibUnripeConvert
                .convertLPToBeans(convertData);
        } else if (kind == LibConvertData.ConvertKind.UNRIPE_TO_RIPE) {
            (cp.toToken, cp.fromToken, cp.toAmount, cp.fromAmount) = LibChopConvert
                .convertUnripeToRipe(convertData);
        } else if (kind == LibConvertData.ConvertKind.LAMBDA_LAMBDA) {
            (cp.toToken, cp.fromToken, cp.toAmount, cp.fromAmount) = LibLambdaConvert.convert(
                convertData
            );
        } else if (kind == LibConvertData.ConvertKind.ANTI_LAMBDA_LAMBDA) {
            (
                cp.toToken,
                cp.fromToken,
                cp.toAmount,
                cp.fromAmount,
                cp.account,
                cp.decreaseBDV
            ) = LibLambdaConvert.antiConvert(convertData);
        } else {
            revert("Convert: Invalid payload");
        }
    }

    function getMaxAmountIn(address fromToken, address toToken) internal view returns (uint256) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        // Lambda -> Lambda &
        // Anti-Lambda -> Lambda
        if (fromToken == toToken) return type(uint256).max;

        // Bean -> Well LP Token
        if (fromToken == s.sys.tokens.bean && toToken.isWell())
            return LibWellConvert.beansToPeg(toToken);

        // Well LP Token -> Bean
        if (fromToken.isWell() && toToken == s.sys.tokens.bean)
            return LibWellConvert.lpToPeg(fromToken);

        // urLP Convert
        if (fromToken == s.sys.tokens.urLp) {
            // UrBEANETH -> urBEAN
            if (toToken == s.sys.tokens.urBean) return LibUnripeConvert.lpToPeg();
            // UrBEANETH -> BEANETH
            if (toToken == LibBarnRaise.getBarnRaiseWell()) return type(uint256).max;
        }

        // urBEAN Convert
        if (fromToken == s.sys.tokens.urBean) {
            // urBEAN -> urLP
            if (toToken == s.sys.tokens.urLp) return LibUnripeConvert.beansToPeg();
            // UrBEAN -> BEAN
            if (toToken == s.sys.tokens.bean) return type(uint256).max;
        }

        revert("Convert: Tokens not supported");
    }

    function getAmountOut(
        address fromToken,
        address toToken,
        uint256 fromAmount
    ) internal view returns (uint256) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        /// urLP -> urBEAN
        if (fromToken == s.sys.tokens.urLp && toToken == s.sys.tokens.urBean)
            return LibUnripeConvert.getBeanAmountOut(fromAmount);

        /// urBEAN -> urLP
        if (fromToken == s.sys.tokens.urBean && toToken == s.sys.tokens.urLp)
            return LibUnripeConvert.getLPAmountOut(fromAmount);

        // Lambda -> Lambda &
        // Anti-Lambda -> Lambda
        if (fromToken == toToken) return fromAmount;

        // Bean -> Well LP Token
        if (fromToken == s.sys.tokens.bean && toToken.isWell())
            return LibWellConvert.getLPAmountOut(toToken, fromAmount);

        // Well LP Token -> Bean
        if (fromToken.isWell() && toToken == s.sys.tokens.bean)
            return LibWellConvert.getBeanAmountOut(fromToken, fromAmount);

        // UrBEAN -> Bean
        if (fromToken == s.sys.tokens.urBean && toToken == s.sys.tokens.bean)
            return LibChopConvert.getConvertedUnderlyingOut(fromToken, fromAmount);

        // UrBEANETH -> BEANETH
        if (fromToken == s.sys.tokens.urLp && toToken == LibBarnRaise.getBarnRaiseWell())
            return LibChopConvert.getConvertedUnderlyingOut(fromToken, fromAmount);

        revert("Convert: Tokens not supported");
    }

    /**
     * @notice returns the capped deltaBs that limit the Convert Capacity of a convert.
     */
    function getCappedDeltaBs(
        address inputToken,
        address outputToken
    ) internal view returns (LibConvertCapacity.Capacity memory capacity) {
        capacity.inputToken = inputToken;
        capacity.outputToken = outputToken;
        capacity.inputDeltaB = LibDeltaB.cappedReservesDeltaB(inputToken);
        capacity.outputDeltaB = LibDeltaB.cappedReservesDeltaB(outputToken);
        capacity.overallDeltaB = LibDeltaB.overallCappedDeltaB();
    }

    /**
     * @notice applies the stalk penalty and updates convert capacity.
     * @param maxCapacityUsed The most capacity that this convert can use.
     * @param capacity The Convert Capacity before this convert.
     */
    function applyStalkPenalty(
        DeltaBStorage memory dbs,
        uint256 bdvConverted,
        uint256 maxCapacityUsed,
        LibConvertCapacity.Capacity memory capacity
    ) internal returns (uint256 stalkPenaltyBdv) {
        // The capacity used by this convert only.
        uint256 overallConvertCapacityUsed;
        uint256 inputTokenAmountUsed;
        uint256 outputTokenAmountUsed;

        (
            stalkPenaltyBdv,
            overallConvertCapacityUsed,
            inputTokenAmountUsed,
            outputTokenAmountUsed
        ) = calculateStalkPenalty(dbs, bdvConverted, abs(capacity.overallDeltaB), capacity);

        // A Pipeline convert uses at most the capacity of the BDV or LP that it converts. Pipeline calls can
        // move a Well with assets that were never in the Silo, so a convert of any size could otherwise
        // use all of the capacity and have every later convert penalized. Other converts cannot do that,
        // and pass the maximum.
        LibConvertCapacity.use(
            capacity,
            min(inputTokenAmountUsed, maxCapacityUsed),
            min(outputTokenAmountUsed, maxCapacityUsed),
            min(overallConvertCapacityUsed, maxCapacityUsed)
        );
    }

    /**
     * @notice Calculates the percentStalkPenalty for a given convert.
     * @return stalkPenaltyBdv the BDV that is penalized, at most `bdvConverted`.
     * @return overallConvertCapacityUsed the overall convert capacity used by this convert.
     * @return inputTokenAmountUsed the convert capacity of the input well used by this convert.
     * @return outputTokenAmountUsed the convert capacity of the output well used by this convert.
     * @dev The capacity already used before is not included in the amounts returned.
     */
    function calculateStalkPenalty(
        DeltaBStorage memory dbs,
        uint256 bdvConverted,
        uint256 overallConvertCapacity,
        LibConvertCapacity.Capacity memory capacity
    )
        internal
        view
        returns (
            uint256 stalkPenaltyBdv,
            uint256 overallConvertCapacityUsed,
            uint256 inputTokenAmountUsed,
            uint256 outputTokenAmountUsed
        )
    {
        StalkPenaltyData memory spd;

        spd.directionOfPeg = calculateConvertedTowardsPeg(dbs);
        spd.againstPeg = calculateAmountAgainstPeg(dbs);

        address bean = LibAppStorage.diamondStorage().sys.tokens.bean;
        bool fromBeans = capacity.inputToken == bean;
        if (fromBeans != (capacity.outputToken == bean)) {
            stalkPenaltyBdv = calculateBeanLpPenalty(
                dbs,
                spd,
                bdvConverted,
                overallConvertCapacity,
                capacity,
                fromBeans
            );
        } else {
            // LP -> LP. It raises deltaB in one Well and lowers it in another. It is penalized on the
            // amount of deltaB that does not cancel out, and on the amounts over the capacity.
            (spd.convertCapacityPenalty, spd.capacity) = calculateConvertCapacityPenalty(
                overallConvertCapacity,
                spd.directionOfPeg,
                capacity
            );
            stalkPenaltyBdv = min(
                max(
                    spd.againstPeg.overall,
                    spd.againstPeg.inputToken.add(spd.againstPeg.outputToken)
                ),
                bdvConverted
            );

            // Cap amount of bdv penalized at amount of bdv converted (no penalty should be over 100%)
            stalkPenaltyBdv = spd.convertCapacityPenalty < bdvConverted - stalkPenaltyBdv
                ? stalkPenaltyBdv + spd.convertCapacityPenalty
                : bdvConverted;
        }

        return (
            stalkPenaltyBdv,
            spd.capacity.overall,
            spd.capacity.inputToken,
            spd.capacity.outputToken
        );
    }

    /**
     * @notice Calculates how much of the BDV of a convert between Beans and LP is penalized: all that
     * is converted against peg, and all that is converted towards peg over the Convert Capacity. It
     * loses all of its Grown Stalk.
     * @param spd Holds the deltaB moved towards and against peg. The capacity used is written to it.
     * @param capacity The Convert Capacity before this convert.
     * @return penalizedBdv The BDV penalized, at most `bdvConverted`.
     *
     * @dev The share of the BDV that is penalized is the share of the change in deltaB that is. A
     * convert of x BDV changes deltaB by less than x: by x times the share of the Well that is not
     * Beans, so about half in a ConstantProduct2 Well, and less in a Stable2 Well that holds more
     * Beans. An amount of deltaB is therefore compared with the change that the same convert makes,
     * not with its BDV.
     *
     * The share is calculated for all Wells together and for the Well converted, and the highest one
     * is used. They describe the same BDV, so they are not added.
     *
     * Both changes are at least what the LP converted must make, see
     * {LibPipelineConvert._leastChange}. The change of the Well can still be the smaller one, if the
     * calls of a Pipeline convert also trade in another Well. It is therefore compared with the
     * overall change if that is larger, and the Well is also taken to move by the overall change.
     * {ConvertFacet.convert} has no such calls, and passes the maximum as `bdvConverted`.
     *
     * The deltaB before a convert is that of the capped reserves, which do not follow a convert right away.
     * Only the capacity limits a convert that is split into many, so what exceeds the capacity must
     * cost as much as what goes past peg.
     */
    function calculateBeanLpPenalty(
        DeltaBStorage memory dbs,
        StalkPenaltyData memory spd,
        uint256 bdvConverted,
        uint256 overallConvertCapacity,
        LibConvertCapacity.Capacity memory capacity,
        bool fromBeans
    ) internal pure returns (uint256 penalizedBdv) {
        spd.capacity.overall = spd.directionOfPeg.overall;
        penalizedBdv = bdvOfShare(
            bdvConverted,
            spd.againstPeg.overall +
                amountOver(
                    spd.directionOfPeg.overall,
                    remainingCapacity(overallConvertCapacity, capacity.overallUsed)
                ),
            abs(dbs.afterOverallDeltaB - dbs.beforeOverallDeltaB)
        );

        uint256 wellCapacityUsed;
        uint256 penalizedInWell;
        (penalizedInWell, wellCapacityUsed) = calculateWellPenalty(
            dbs,
            spd,
            bdvConverted,
            fromBeans
                ? remainingCapacity(abs(capacity.outputDeltaB), capacity.outputUsed)
                : remainingCapacity(abs(capacity.inputDeltaB), capacity.inputUsed),
            fromBeans
        );
        if (fromBeans) spd.capacity.outputToken = wellCapacityUsed;
        else spd.capacity.inputToken = wellCapacityUsed;
        return max(penalizedBdv, penalizedInWell);
    }

    /**
     * @notice The part of {calculateBeanLpPenalty} for the Well converted.
     * @param remaining The capacity left of the Well.
     * @return penalizedBdv The BDV penalized, at most `bdvConverted`.
     * @return capacityUsed The capacity of the Well that this convert uses.
     */
    function calculateWellPenalty(
        DeltaBStorage memory dbs,
        StalkPenaltyData memory spd,
        uint256 bdvConverted,
        uint256 remaining,
        bool fromBeans
    ) internal pure returns (uint256 penalizedBdv, uint256 capacityUsed) {
        int256 overallChange = dbs.afterOverallDeltaB - dbs.beforeOverallDeltaB;

        // As measured. The deltaB of Beans is 0, so the sums are those of the Well.
        capacityUsed = spd.directionOfPeg.inputToken + spd.directionOfPeg.outputToken;
        penalizedBdv = bdvOfShare(
            bdvConverted,
            spd.againstPeg.inputToken +
                spd.againstPeg.outputToken +
                amountOver(capacityUsed, remaining),
            max(
                abs(dbs.afterInputTokenDeltaB - dbs.beforeInputTokenDeltaB) +
                    abs(dbs.afterOutputTokenDeltaB - dbs.beforeOutputTokenDeltaB),
                abs(overallChange)
            )
        );

        // If it moves by the overall change. Adding Beans lowers deltaB, and removing them raises it.
        if (
            bdvConverted != type(uint256).max && (fromBeans ? overallChange < 0 : overallChange > 0)
        ) {
            int256 wellDeltaB = dbs.beforeInputTokenDeltaB + dbs.beforeOutputTokenDeltaB;
            uint256 towardsPeg = calculateTowardsPeg(wellDeltaB, wellDeltaB + overallChange);
            penalizedBdv = max(
                penalizedBdv,
                bdvOfShare(
                    bdvConverted,
                    calculateAgainstPeg(wellDeltaB, wellDeltaB + overallChange) +
                        amountOver(towardsPeg, remaining),
                    abs(overallChange)
                )
            );
            capacityUsed = max(capacityUsed, towardsPeg);
        }
    }

    function remainingCapacity(uint256 capacity, uint256 used) internal pure returns (uint256) {
        return capacity > used ? capacity - used : 0;
    }

    function amountOver(uint256 amount, uint256 limit) internal pure returns (uint256) {
        return amount > limit ? amount - limit : 0;
    }

    /**
     * @notice Returns `bdv * part / whole`, rounded up.
     */
    function bdvOfShare(uint256 bdv, uint256 part, uint256 whole) internal pure returns (uint256) {
        if (part == 0) return 0;
        return Math.mulDiv(bdv, part, whole, Math.Rounding.Ceil);
    }

    /**
     * @notice Calculates the penalty of an LP -> LP convert for exceeding the Convert Capacity. See
     * {calculateBeanLpPenalty} for converts between Beans and LP.
     * @param overallConvertCapacity The size of the capped overall deltaB of all Wells.
     * @param towardsPeg The deltaB converted towards peg: overall, and in the input and output Wells.
     * @param capacity The Convert Capacity before this convert.
     * @return cumulativePenalty The total Convert Capacity penalty, note it can return greater than the BDV converted
     * @return used The Convert Capacity this convert uses: overall, and of the input and output Wells. It
     * does not include what earlier converts used.
     */
    function calculateConvertCapacityPenalty(
        uint256 overallConvertCapacity,
        PenaltyData memory towardsPeg,
        LibConvertCapacity.Capacity memory capacity
    ) internal view returns (uint256 cumulativePenalty, PenaltyData memory used) {
        address bean = LibAppStorage.diamondStorage().sys.tokens.bean;
        used.overall = towardsPeg.overall;
        cumulativePenalty = amountOver(
            used.overall,
            remainingCapacity(overallConvertCapacity, capacity.overallUsed)
        );
        if (capacity.inputToken != bean) {
            used.inputToken = towardsPeg.inputToken;
            cumulativePenalty += amountOver(
                used.inputToken,
                remainingCapacity(abs(capacity.inputDeltaB), capacity.inputUsed)
            );
        }
        // If the input and output are the same well, its capacity is already counted above.
        if (capacity.outputToken != bean && capacity.outputToken != capacity.inputToken) {
            used.outputToken = towardsPeg.outputToken;
            cumulativePenalty += amountOver(
                used.outputToken,
                remainingCapacity(abs(capacity.outputDeltaB), capacity.outputUsed)
            );
        }
    }

    /**
     * @notice Performs `calculateAgainstPeg` for the overall, input token, and output token deltaB's.
     */
    function calculateAmountAgainstPeg(
        DeltaBStorage memory dbs
    ) internal pure returns (PenaltyData memory pd) {
        pd.overall = calculateAgainstPeg(dbs.beforeOverallDeltaB, dbs.afterOverallDeltaB);
        pd.inputToken = calculateAgainstPeg(dbs.beforeInputTokenDeltaB, dbs.afterInputTokenDeltaB);
        pd.outputToken = calculateAgainstPeg(
            dbs.beforeOutputTokenDeltaB,
            dbs.afterOutputTokenDeltaB
        );
    }

    /**
     * @notice Takes before/after deltaB's and calculates how much was converted against peg.
     */
    function calculateAgainstPeg(
        int256 beforeDeltaB,
        int256 afterDeltaB
    ) internal pure returns (uint256 amountAgainstPeg) {
        // Check if the signs of beforeDeltaB and afterDeltaB are different,
        // indicating that deltaB has crossed zero
        if ((beforeDeltaB > 0 && afterDeltaB < 0) || (beforeDeltaB < 0 && afterDeltaB > 0)) {
            amountAgainstPeg = abs(afterDeltaB);
        } else {
            if (
                (afterDeltaB <= 0 && beforeDeltaB <= 0) || (afterDeltaB >= 0 && beforeDeltaB >= 0)
            ) {
                if (abs(beforeDeltaB) < abs(afterDeltaB)) {
                    amountAgainstPeg = abs(afterDeltaB).sub(abs(beforeDeltaB));
                }
            }
        }
    }

    /**
     * @notice Performs `calculateTowardsPeg` for the overall, input token, and output token deltaB's.
     */
    function calculateConvertedTowardsPeg(
        DeltaBStorage memory dbs
    ) internal pure returns (PenaltyData memory pd) {
        pd.overall = calculateTowardsPeg(dbs.beforeOverallDeltaB, dbs.afterOverallDeltaB);
        pd.inputToken = calculateTowardsPeg(dbs.beforeInputTokenDeltaB, dbs.afterInputTokenDeltaB);
        pd.outputToken = calculateTowardsPeg(
            dbs.beforeOutputTokenDeltaB,
            dbs.afterOutputTokenDeltaB
        );
    }

    /**
     * @notice Takes before/after deltaB's and calculates how much was converted towards, but not past, peg.
     */
    function calculateTowardsPeg(
        int256 beforeTokenDeltaB,
        int256 afterTokenDeltaB
    ) internal pure returns (uint256) {
        // Calculate absolute values of beforeInputTokenDeltaB and afterInputTokenDeltaB using the abs() function
        uint256 beforeDeltaAbs = abs(beforeTokenDeltaB);
        uint256 afterDeltaAbs = abs(afterTokenDeltaB);

        // Check if afterInputTokenDeltaB and beforeInputTokenDeltaB have the same sign
        if (
            (beforeTokenDeltaB >= 0 && afterTokenDeltaB >= 0) ||
            (beforeTokenDeltaB < 0 && afterTokenDeltaB < 0)
        ) {
            // If they have the same sign, compare the absolute values
            if (afterDeltaAbs < beforeDeltaAbs) {
                // Return the difference between beforeDeltaAbs and afterDeltaAbs
                return beforeDeltaAbs.sub(afterDeltaAbs);
            } else {
                // If afterInputTokenDeltaB is further from or equal to zero, return zero
                return 0;
            }
        } else {
            // This means it crossed peg, return how far it went towards peg, which is the abs of input token deltaB
            return beforeDeltaAbs;
        }
    }

    /**
     * @notice removes the deposits from user and returns the
     * grown stalk and bdv removed.
     *
     * @dev if a user inputs a stem of a deposit that is `germinating`,
     * the function will omit that deposit. This is due to the fact that
     * germinating deposits can be manipulated and skip the germination process.
     */
    function _withdrawTokens(
        address token,
        int96[] memory stems,
        uint256[] memory amounts,
        uint256 maxTokens,
        address user
    ) internal returns (uint256, uint256) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        require(stems.length == amounts.length, "Convert: stems, amounts are diff lengths.");

        AssetsRemovedConvert memory a;
        uint256 i = 0;

        // a bracket is included here to avoid the "stack too deep" error.
        {
            a.bdvsRemoved = new uint256[](stems.length);
            a.stalksRemoved = new uint256[](stems.length);
            a.depositIds = new uint256[](stems.length);

            // get germinating stem and stemTip for the token
            LibGerminate.GermStem memory germStem = LibGerminate.getGerminatingStem(token);

            while ((i < stems.length) && (a.active.tokens < maxTokens)) {
                // skip any stems that are germinating, due to the ability to
                // circumvent the germination process.
                if (germStem.germinatingStem <= stems[i]) {
                    i++;
                    continue;
                }

                if (a.active.tokens.add(amounts[i]) >= maxTokens)
                    amounts[i] = maxTokens.sub(a.active.tokens);

                a.bdvsRemoved[i] = LibTokenSilo.removeDepositFromAccount(
                    user,
                    token,
                    stems[i],
                    amounts[i]
                );

                a.stalksRemoved[i] = LibSilo.stalkReward(
                    stems[i],
                    germStem.stemTip,
                    a.bdvsRemoved[i].toUint128()
                );
                a.active.stalk = a.active.stalk.add(a.stalksRemoved[i]);

                a.active.tokens = a.active.tokens.add(amounts[i]);
                a.active.bdv = a.active.bdv.add(a.bdvsRemoved[i]);

                a.depositIds[i] = uint256(LibBytes.packAddressAndStem(token, stems[i]));
                i++;
            }
            for (i; i < stems.length; ++i) amounts[i] = 0;

            emit RemoveDeposits(user, token, stems, amounts, a.active.tokens, a.bdvsRemoved);

            emit LibSilo.TransferBatch(user, user, address(0), a.depositIds, amounts);
        }

        require(a.active.tokens == maxTokens, "Convert: Not enough tokens removed.");
        LibTokenSilo.decrementTotalDeposited(token, a.active.tokens, a.active.bdv);

        // all deposits converted are not germinating.
        LibSilo.burnActiveStalk(
            user,
            a.active.stalk.add(a.active.bdv.mul(s.sys.silo.assetSettings[token].stalkIssuedPerBdv))
        );
        return (a.active.stalk, a.active.bdv);
    }

    function _depositTokensForConvert(
        address token,
        uint256 amount,
        uint256 bdv,
        uint256 grownStalk,
        address user
    ) internal returns (int96 stem) {
        require(bdv > 0 && amount > 0, "Convert: BDV or amount is 0.");

        GerminationSide side;

        // calculate the stem and germination state for the new deposit.
        (stem, side) = LibTokenSilo.calculateStemForTokenFromGrownStalk(token, grownStalk, bdv);

        // increment totals based on germination state,
        // as well as issue stalk to the user.
        // if the deposit is germinating, only the initial stalk of the deposit is germinating.
        // the rest is active stalk.
        if (side == GerminationSide.NOT_GERMINATING) {
            LibTokenSilo.incrementTotalDeposited(token, amount, bdv);
            LibSilo.mintActiveStalk(
                user,
                bdv.mul(LibTokenSilo.stalkIssuedPerBdv(token)).add(grownStalk)
            );
        } else {
            LibTokenSilo.incrementTotalGerminating(token, amount, bdv, side);
            // safeCast not needed as stalk is <= max(uint128)
            LibSilo.mintGerminatingStalk(
                user,
                uint128(bdv.mul(LibTokenSilo.stalkIssuedPerBdv(token))),
                side
            );
            LibSilo.mintActiveStalk(user, grownStalk);
        }
        LibTokenSilo.addDepositToAccount(
            user,
            token,
            stem,
            amount,
            bdv,
            LibTokenSilo.Transfer.emitTransferSingle
        );
    }

    /**
     * @notice Gives back the Rain Roots that a Convert removed from `account`.
     * @dev Withdrawing the input burns Roots, and Rain Roots with them (see
     * {LibSilo.burnActiveStalk}). A Convert keeps the assets in the Silo, so the account keeps its
     * claim on a Flood. The Anti Lambda Convert can be called on any account, so without this
     * anyone could remove another account's claim.
     *
     * Rain Roots follow the BDV that is kept. Nothing is restored if the output germinates: its
     * Stalk is not active. Rain Roots never exceed the Roots of the account.
     * @param rainRootsBefore the Rain Roots of `account` before the input was withdrawn.
     */
    function _restoreRainRoots(
        address account,
        address toToken,
        int96 toStem,
        uint256 rainRootsBefore,
        uint256 fromBdv,
        uint256 toBdv
    ) internal {
        AppStorage storage s = LibAppStorage.diamondStorage();
        uint256 rainRoots = s.accts[account].sop.rainRoots;
        if (rainRootsBefore <= rainRoots) return;

        (GerminationSide side, ) = LibGerminate.getGerminationState(toToken, toStem);
        if (side != GerminationSide.NOT_GERMINATING) return;

        uint256 restored = rainRootsBefore - rainRoots;
        if (toBdv < fromBdv) restored = restored.mul(toBdv).div(fromBdv);
        restored = min(restored, s.accts[account].roots.sub(rainRoots));

        s.accts[account].sop.rainRoots = rainRoots.add(restored);
        s.sys.rain.roots = s.sys.rain.roots.add(restored);
    }

    /**
     * @notice Deposits the output of {ConvertFacet.convert}, splitting off BDV that the input did not
     * have.
     * @dev A Well convert trades at the Well's current reserves, but BDV is measured at the Pump's.
     * Moving the Well before a convert, and back after it, adds assets to the output that were never
     * in the Silo. Those germinate, the same as in {_depositPipelineConvertOutput}.
     *
     * An undisturbed convert can also gain some BDV: LP gains value after it is Deposited, and the
     * Well's price moves before its Pump does. The input is therefore valued at the larger of its
     * recorded and its present BDV, plus `MAX_BDV_GAIN`.
     * @param fromBdv The recorded BDV of the input, without the `missing` part.
     * @param missing The share of the input that counts as withdrawn. See {LibConvertCapacity.missingOutput}.
     * @return stem the stem of the Deposit that carries the Grown Stalk.
     * @return bdv the bdv of that Deposit.
     */
    function _depositConvertOutput(
        ConvertParams memory cp,
        uint256 toBdv,
        uint256 fromBdv,
        uint256 grownStalk,
        uint256 missing
    ) internal returns (int96 stem, uint256 bdv) {
        uint256 maxBdv = fromBdv.add(fromBdv.mul(MAX_BDV_GAIN).div(BDV_GAIN_PRECISION));
        if (toBdv > maxBdv) {
            uint256 currentBdv = _without(
                LibTokenSilo.beanDenominatedValue(cp.fromToken, cp.fromAmount),
                missing
            );
            maxBdv = max(
                maxBdv,
                currentBdv.add(currentBdv.mul(MAX_BDV_GAIN).div(BDV_GAIN_PRECISION))
            );
        }

        (stem, , bdv) = _depositPipelineConvertOutput(
            cp.toToken,
            cp.toAmount,
            toBdv,
            maxBdv,
            grownStalk,
            cp.account
        );
    }

    /// @notice `amount` without a share of it, out of 1e18.
    function _without(uint256 amount, uint256 share) internal pure returns (uint256) {
        return share == 0 ? amount : Math.mulDiv(amount, 1e18 - share, 1e18);
    }

    /**
     * @notice Deposits the output of a Pipeline convert, splitting off any BDV above `fromBdv`.
     * @dev Beanstalk cannot tell where the output of a Pipeline convert came from. Assets that were
     * never in the Silo can be added within the pipeline calls. Only the BDV that was removed from
     * the Silo can therefore carry over its Grown Stalk and its maturity. The rest is a new Deposit:
     * it is Deposited at the current stem tip and germinates, the same as with {SiloFacet.deposit}.
     *
     * If the rest is dust, it is not a new Deposit. All of `toAmount` is then in one Deposit, with a
     * BDV of `fromBdv`: the dust is not credited. Only a later λ -> λ convert can credit it, which is
     * far less than the gas of the convert that added it.
     * @return stem the stem of the Deposit that carries the Grown Stalk, if any.
     * @return amount the amount in that Deposit.
     * @return bdv the bdv of that Deposit.
     */
    function _depositPipelineConvertOutput(
        address token,
        uint256 toAmount,
        uint256 toBdv,
        uint256 fromBdv,
        uint256 grownStalk,
        address user
    ) internal returns (int96 stem, uint256 amount, uint256 bdv) {
        if (
            toBdv > fromBdv &&
            toBdv - fromBdv < DUST_BDV &&
            toBdv - fromBdv < fromBdv / DUST_BDV_RATIO
        ) {
            toBdv = fromBdv;
        }

        if (toBdv <= fromBdv) {
            stem = _depositTokensForConvert(token, toAmount, toBdv, grownStalk, user);
            return (stem, toAmount, toBdv);
        }

        // Both are rounded down, such that the BDV that carries over is never above `fromBdv`.
        amount = Math.mulDiv(toAmount, fromBdv, toBdv);
        bdv = Math.mulDiv(toBdv, amount, toAmount);
        // If nothing is large enough to carry over, the whole output is a new Deposit.
        if (bdv == 0) {
            stem = _depositTokensForConvert(token, toAmount, toBdv, 0, user);
            return (stem, toAmount, toBdv);
        }

        stem = _depositTokensForConvert(token, amount, bdv, grownStalk, user);
        // With no Grown Stalk, the stem is the stem tip. `toBdv > bdv` and `toAmount > amount` here.
        _depositTokensForConvert(token, toAmount - amount, toBdv - bdv, 0, user);
    }

    function abs(int256 a) internal pure returns (uint256) {
        return a >= 0 ? uint256(a) : uint256(-a);
    }

    /**
     * @dev Returns the largest of two numbers.
     */
    function max(uint256 a, uint256 b) internal pure returns (uint256) {
        return a > b ? a : b;
    }

    /**
     * @dev Returns the smallest of two numbers.
     */
    function min(uint256 a, uint256 b) internal pure returns (uint256) {
        return a < b ? a : b;
    }
}
