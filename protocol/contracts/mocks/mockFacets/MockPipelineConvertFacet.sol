/*
 SPDX-License-Identifier: MIT
*/

pragma solidity ^0.8.20;

import "../../beanstalk/silo/PipelineConvertFacet.sol";
import {SafeERC20, IERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {LibConvert} from "../../libraries/Convert/LibConvert.sol";
import {LibConvertCapacity} from "../../libraries/Convert/LibConvertCapacity.sol";
import {LibTractor} from "../../libraries/LibTractor.sol";

/**
 * @author pizzaman1337
 * @title Mock Pipeline Convert Facet
 **/
contract MockPipelineConvertFacet is PipelineConvertFacet {
    function calculateConvertCapacityPenaltyE(
        uint256 overallCappedDeltaB,
        uint256 overallAmountInDirectionOfPeg,
        address inputToken,
        uint256 inputTokenAmountInDirectionOfPeg,
        address outputToken,
        uint256 outputTokenAmountInDirectionOfPeg
    ) external view returns (uint256 cumulativePenalty, LibConvert.PenaltyData memory pdCapacity) {
        LibConvert.PenaltyData memory towardsPeg;
        towardsPeg.overall = overallAmountInDirectionOfPeg;
        towardsPeg.inputToken = inputTokenAmountInDirectionOfPeg;
        towardsPeg.outputToken = outputTokenAmountInDirectionOfPeg;
        return
            LibConvert.calculateConvertCapacityPenalty(
                overallCappedDeltaB,
                towardsPeg,
                LibConvertCapacity.load(LibConvert.getCappedDeltaBs(inputToken, outputToken))
            );
    }
}
