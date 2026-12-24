/**
 * SPDX-License-Identifier: MIT
 **/

pragma solidity ^0.8.20;

import "contracts/interfaces/IPipeline.sol";
import "contracts/libraries/LibFunction.sol";
import "contracts/libraries/Token/LibEth.sol";
import {C} from "contracts/C.sol";
import {Invariable} from "contracts/beanstalk/Invariable.sol";
import {ReentrancyGuard} from "contracts/beanstalk/ReentrancyGuard.sol";

/**
 * @title Depot Facet
 * @author Publius
 * @notice DepotFacet wraps Pipeline's Pipe functions to facilitate the loading of non-Ether assets in Pipeline
 * in the same transaction that loads Ether, Pipes calls to other protocols and unloads Pipeline.
 **/

contract DepotFacet is Invariable, ReentrancyGuard {
    /**
     * @dev The functions below do not lock entrance, as Pipeline can call back into Beanstalk. They
     * do verify that Beanstalk is not entered. Otherwise a contract that is called by a locked
     * Beanstalk function (e.g. the recipient of an ERC-1155 token) could call `etherPipe` and
     * receive, through `refundEth`, the Ether that the sender of the transaction has left to use.
     *
     * The contracts that Pipeline calls can call back too. All Ether is reserved meanwhile, such that
     * they cannot use it or have it refunded. They can use the Ether that they send. See {LibEth}.
     */

    /**
     * @notice Pipe a PipeCall through Pipeline.
     * @param p PipeCall to pipe through Pipeline
     * @return result PipeCall return value
     **/
    function pipe(
        PipeCall calldata p
    ) external payable notEntered fundsSafu noSupplyIncrease returns (bytes memory result) {
        uint256 reserved = LibEth.leave(0);
        result = C.pipeline().pipe(p);
        LibEth.restore(reserved);
    }

    /**
     * @notice Pipe multiple PipeCalls through Pipeline.
     * Does not support sending Ether in the call
     * @param pipes list of PipeCalls to pipe through Pipeline
     * @return results list of return values from each PipeCall
     **/
    function multiPipe(
        PipeCall[] calldata pipes
    ) external payable notEntered fundsSafu noSupplyIncrease returns (bytes[] memory results) {
        uint256 reserved = LibEth.leave(0);
        results = C.pipeline().multiPipe(pipes);
        LibEth.restore(reserved);
    }

    /**
     * @notice Pipe multiple AdvancedPipeCalls through Pipeline.
     * @param pipes list of AdvancedPipeCalls to pipe through Pipeline
     * @return results list of return values from each AdvancedPipeCall
     **/
    function advancedPipe(
        AdvancedPipeCall[] calldata pipes,
        uint256 value
    ) external payable notEntered fundsSafu noSupplyIncrease returns (bytes[] memory results) {
        uint256 outer = LibEth.enter();
        uint256 reserved = LibEth.leave(value);
        results = C.pipeline().advancedPipe{value: value}(pipes);
        LibEth.restore(reserved);
        LibEth.refundEth();
        LibEth.restore(outer);
    }

    /**
     * @notice Pipe a PipeCall through Pipeline with an Ether value.
     * @param p PipeCall to pipe through Pipeline
     * @param value Ether value to send in Pipecall
     * @return result PipeCall return value
     **/
    function etherPipe(
        PipeCall calldata p,
        uint256 value
    ) external payable notEntered fundsSafu noSupplyIncrease returns (bytes memory result) {
        uint256 outer = LibEth.enter();
        uint256 reserved = LibEth.leave(value);
        result = C.pipeline().pipe{value: value}(p);
        LibEth.restore(reserved);
        LibEth.refundEth();
        LibEth.restore(outer);
    }

    /**
     * @notice Return the return value of a PipeCall without executing it.
     * @dev The target is called from Beanstalk, and not from Pipeline as in {pipe}. A target that depends on
     * `msg.sender` can return something else.
     * @param p PipeCall to execute with a staticcall
     * @return result PipeCall return value
     **/
    function readPipe(PipeCall calldata p) external view returns (bytes memory result) {
        bool success;
        // Use a static call to ensure no state modification
        (success, result) = p.target.staticcall(p.data);
        LibFunction.checkReturn(success, result);
    }
}
