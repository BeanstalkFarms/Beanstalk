/**
 * SPDX-License-Identifier: MIT
 **/

pragma solidity ^0.8.20;

import {C} from "contracts/C.sol";
import {LibTractor} from "contracts/libraries/LibTractor.sol";
import {LibSilo} from "contracts/libraries/Silo/LibSilo.sol";
import {LibRedundantMath32} from "contracts/libraries/LibRedundantMath32.sol";
import {ReentrancyGuard} from "../ReentrancyGuard.sol";
import {LibRedundantMath256} from "contracts/libraries/LibRedundantMath256.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LibConvert} from "contracts/libraries/Convert/LibConvert.sol";
import {AdvancedPipeCall} from "contracts/interfaces/IPipeline.sol";
import {LibWell} from "contracts/libraries/Well/LibWell.sol";
import {Invariable} from "contracts/beanstalk/Invariable.sol";
import {LibRedundantMathSigned256} from "contracts/libraries/LibRedundantMathSigned256.sol";
import {LibPipelineConvert} from "contracts/libraries/Convert/LibPipelineConvert.sol";
import {LibDeltaB} from "contracts/libraries/Oracle/LibDeltaB.sol";

/**
 * @author Publius, Brean, DeadManWalking, pizzaman1337, funderberker
 * @title PipelineConvertFacet handles converting Deposited assets within the Silo,
 * using pipeline.
 * @dev `pipelineConvert` uses a series of pipeline calls to convert assets.
 **/
contract PipelineConvertFacet is Invariable, ReentrancyGuard {
    using LibRedundantMathSigned256 for int256;
    using SafeCast for uint256;
    using LibRedundantMath256 for uint256;
    using SafeCast for uint256;
    using LibRedundantMath32 for uint32;

    event Convert(
        address indexed account,
        address fromToken,
        address toToken,
        uint256 fromAmount,
        uint256 toAmount
    );

    // 100% in the precision of `maxGrownStalkLoss`.
    uint256 internal constant GROWN_STALK_LOSS_PRECISION = 1e18;

    struct PipelineConvertResult {
        int96 toStem;
        uint256 fromAmount;
        uint256 toAmount;
        uint256 fromBdv;
        uint256 toBdv;
    }

    /**
     * @notice Pipeline convert allows any type of convert using a series of
     * pipeline calls. Between Beans and LP, all BDV that is converted against peg loses its Grown
     * Stalk. If nothing is left, the output germinates, the same as a new deposit.
     *
     * @param inputToken The token to convert from.
     * @param stems The stems of the deposits to convert from.
     * @param amounts The amounts of the deposits to convert from.
     * @param outputToken The token to convert to.
     * @param advancedPipeCalls The pipe calls to execute.
     * @return toStem the new stems of the converted deposit
     * @return fromAmount the amount of tokens converted from
     * @return toAmount the amount of tokens in the deposit at `toStem`
     * @return fromBdv the bdv of the deposits converted from
     * @return toBdv the bdv of the deposit at `toStem`
     *
     * @dev If the output has a higher BDV than the input, the BDV above the input is placed in a
     * second, germinating, deposit at the current stem tip. It is not included in `toAmount` and
     * `toBdv`. See {LibConvert._depositPipelineConvertOutput}. The {Convert} event has the total
     * amount, and an {AddDeposit} event is emitted for each deposit.
     *
     * This function accepts any loss of Grown Stalk. Other transactions in the same block can
     * change how much is lost. Use {pipelineConvertWithStalkSlippage} to limit it.
     */
    function pipelineConvert(
        address inputToken,
        int96[] calldata stems,
        uint256[] calldata amounts,
        address outputToken,
        AdvancedPipeCall[] memory advancedPipeCalls
    )
        external
        payable
        fundsSafu
        nonReentrant
        returns (int96 toStem, uint256 fromAmount, uint256 toAmount, uint256 fromBdv, uint256 toBdv)
    {
        PipelineConvertResult memory r = _pipelineConvert(
            inputToken,
            stems,
            amounts,
            outputToken,
            GROWN_STALK_LOSS_PRECISION,
            advancedPipeCalls
        );
        return (r.toStem, r.fromAmount, r.toAmount, r.fromBdv, r.toBdv);
    }

    /**
     * @notice {pipelineConvert} that reverts if more than `maxGrownStalkLoss` of the Grown Stalk of
     * the converted deposits would be lost.
     * @param maxGrownStalkLoss The share of Grown Stalk that can be lost. 1e18 is 100%.
     */
    function pipelineConvertWithStalkSlippage(
        address inputToken,
        int96[] calldata stems,
        uint256[] calldata amounts,
        address outputToken,
        uint256 maxGrownStalkLoss,
        AdvancedPipeCall[] memory advancedPipeCalls
    )
        external
        payable
        fundsSafu
        nonReentrant
        returns (int96 toStem, uint256 fromAmount, uint256 toAmount, uint256 fromBdv, uint256 toBdv)
    {
        PipelineConvertResult memory r = _pipelineConvert(
            inputToken,
            stems,
            amounts,
            outputToken,
            maxGrownStalkLoss,
            advancedPipeCalls
        );
        return (r.toStem, r.fromAmount, r.toAmount, r.fromBdv, r.toBdv);
    }

    /**
     * @dev See {pipelineConvert} and {pipelineConvertWithStalkSlippage}.
     */
    function _pipelineConvert(
        address inputToken,
        int96[] calldata stems,
        uint256[] calldata amounts,
        address outputToken,
        uint256 maxGrownStalkLoss,
        AdvancedPipeCall[] memory advancedPipeCalls
    ) private returns (PipelineConvertResult memory r) {
        require(
            maxGrownStalkLoss <= GROWN_STALK_LOSS_PRECISION,
            "Convert: Invalid Grown Stalk loss"
        );
        // require that input and output tokens be wells (Unripe not supported)
        require(
            LibWell.isWell(inputToken) || inputToken == s.sys.tokens.bean,
            "Convert: Input token must be Bean or a well"
        );
        require(
            LibWell.isWell(outputToken) || outputToken == s.sys.tokens.bean,
            "Convert: Output token must be Bean or a well"
        );

        // mow input and output tokens:
        LibSilo._mow(LibTractor._user(), inputToken);
        LibSilo._mow(LibTractor._user(), outputToken);

        // Calculate the maximum amount of tokens to withdraw
        for (uint256 i = 0; i < stems.length; i++) {
            r.fromAmount = r.fromAmount.add(amounts[i]);
        }

        uint256 rainRoots = s.accts[LibTractor._user()].sop.rainRoots;

        // withdraw tokens from deposits and calculate the total grown stalk and bdv.
        uint256 initialGrownStalk;
        (initialGrownStalk, r.fromBdv) = LibConvert._withdrawTokens(
            inputToken,
            stems,
            amounts,
            r.fromAmount,
            LibTractor._user()
        );

        uint256 totalToAmount;
        uint256 grownStalk;
        (totalToAmount, grownStalk, r.toBdv) = LibPipelineConvert.executePipelineConvert(
            inputToken,
            outputToken,
            r.fromAmount,
            r.fromBdv,
            initialGrownStalk,
            advancedPipeCalls
        );

        // round up the Grown Stalk that must be kept.
        require(
            grownStalk >=
                Math.mulDiv(
                    initialGrownStalk,
                    GROWN_STALK_LOSS_PRECISION - maxGrownStalkLoss,
                    GROWN_STALK_LOSS_PRECISION,
                    Math.Rounding.Ceil
                ),
            "Convert: Grown Stalk slippage"
        );

        (r.toStem, r.toAmount, r.toBdv) = LibConvert._depositPipelineConvertOutput(
            outputToken,
            totalToAmount,
            r.toBdv,
            r.fromBdv,
            grownStalk,
            LibTractor._user()
        );

        LibConvert._restoreRainRoots(
            LibTractor._user(),
            outputToken,
            r.toStem,
            rainRoots,
            r.fromBdv,
            r.toBdv
        );

        emit Convert(LibTractor._user(), inputToken, outputToken, r.fromAmount, totalToAmount);
    }
}
