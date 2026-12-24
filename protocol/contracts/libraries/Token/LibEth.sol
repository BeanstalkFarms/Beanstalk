/*
 SPDX-License-Identifier: MIT
*/

pragma solidity ^0.8.20;

import "../LibAppStorage.sol";
import "../LibTractor.sol";

/**
 * @author Publius
 * @title LibEth
 * @dev Beanstalk can hold Ether that the sender of a transaction has left to use while it calls other
 * contracts through Pipeline. Beanstalk is not locked then, as Pipeline can call back into it. So can any
 * contract that is called, which must not be able to spend that Ether, or have it refunded to itself.
 *
 * One storage slot holds the Ether that the running call cannot use:
 *  - {ALL} while Pipeline runs. This includes Ether that is sent to Beanstalk meanwhile.
 *  - In a call back that uses Ether: all except the Ether that came with it.
 *  - 0 otherwise, and between transactions. All Ether can be used.
 *
 * It is storage, as the EVM versions that Beanstalk is compiled for have no transient storage.
 **/

library LibEth {
    // Not in AppStorage, such that its layout does not change.
    bytes32 private constant RESERVED_ETH_POSITION = keccak256("beanstalk.storage.reserved.eth");
    uint256 private constant ALL = type(uint256).max;

    function refundEth() internal {
        uint256 amount = availableEth();
        if (amount > 0) {
            (bool success, ) = LibTractor._user().call{value: amount}(new bytes(0));
            require(success, "Eth transfer Failed.");
        }
    }

    /**
     * @notice Returns the Ether that the running call can use.
     */
    function availableEth() internal view returns (uint256) {
        uint256 reserved = _getReserved();
        return address(this).balance > reserved ? address(this).balance - reserved : 0;
    }

    /**
     * @notice Starts a function that uses Ether, or that runs several steps which can. In a call back, only
     * the Ether that came with it can be used. The steps of that call find this done, such that
     * `msg.value`, which is the same in each of them, counts once.
     * @return previous Pass it to {restore} at the end of the function.
     */
    function enter() internal returns (uint256 previous) {
        previous = _getReserved();
        if (previous == ALL) restore(address(this).balance - msg.value);
    }

    /**
     * @notice Verifies that `value` Ether can be sent to Pipeline, and reserves all Ether during that call.
     * Must come before every call to Pipeline, unless Beanstalk is locked.
     * @return previous Pass it to {restore} right after the call.
     */
    function leave(uint256 value) internal returns (uint256 previous) {
        require(value <= availableEth(), "Eth: Not enough Ether");
        previous = _getReserved();
        restore(ALL);
    }

    function restore(uint256 reserved) internal {
        bytes32 position = RESERVED_ETH_POSITION;
        assembly {
            sstore(position, reserved)
        }
    }

    function _getReserved() private view returns (uint256 reserved) {
        bytes32 position = RESERVED_ETH_POSITION;
        assembly {
            reserved := sload(position)
        }
    }
}
