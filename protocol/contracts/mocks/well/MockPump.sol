/**
 * SPDX-License-Identifier: MIT
 *
 */

pragma solidity ^0.8.20;

import {IInstantaneousPump} from "contracts/interfaces/basin/pumps/IInstantaneousPump.sol";
import {ICumulativePump} from "contracts/interfaces/basin/pumps/ICumulativePump.sol";
import {IWell} from "contracts/interfaces/basin/IWell.sol";

/**
 * @title Mock Pump
 */

contract MockPump is IInstantaneousPump, ICumulativePump {
    struct ReservesData {
        uint256[] instantaneousReserves;
        uint256[] cumulativeReserves;
        uint256[] cappedReserves;
    }

    mapping(address => ReservesData) reservesData;

    /// @dev While frozen, updates from Wells are ignored. This is how a Pump behaves once it
    /// has been updated in a block: later trades in that block do not move what it reports.
    bool public frozen;

    function setFrozen(bool _frozen) external {
        frozen = _frozen;
    }

    /// @dev Wells that had the same price for so long that every price of the Pump is their current one.
    mapping(address => bool) settled;

    function setSettled(address well, bool _settled) external {
        settled[well] = _settled;
    }

    function setInstantaneousReserves(address well, uint[] memory _instantaneousReserves) external {
        reservesData[well].instantaneousReserves = _instantaneousReserves;
    }

    function readInstantaneousReserves(
        address well,
        bytes memory
    ) external view override returns (uint[] memory reserves) {
        if (settled[well]) return IWell(well).getReserves();
        return reservesData[well].instantaneousReserves;
    }

    /// @dev Sets the capped reserves alone, for a Pump whose capped reserves and moving
    /// average have followed a price for different lengths of time.
    function setCappedReserves(address well, uint[] memory _cappedReserves) external {
        reservesData[well].cappedReserves = _cappedReserves;
    }

    function readCappedReserves(
        address well,
        bytes memory
    ) external view returns (uint[] memory reserves) {
        if (settled[well]) return IWell(well).getReserves();
        return reservesData[well].cappedReserves;
    }

    function update(address well, uint256[] memory _reserves, bytes memory data) external {
        _update(well, _reserves, data);
    }

    function updateNoBytes(address well, uint256[] memory _reserves) external {
        _update(well, _reserves, new bytes(0));
    }

    function _update(address well, uint256[] memory _reserves, bytes memory data) internal {
        reservesData[well].instantaneousReserves = _reserves;
        reservesData[well].cumulativeReserves = _reserves;
        reservesData[well].cappedReserves = _reserves;
    }

    // this function gets called from the well, msg.sender is the well
    function update(uint256[] memory _reserves, bytes memory data) external {
        if (frozen) return;
        _update(msg.sender, _reserves, data);
    }

    function setCumulativeReserves(address well, uint[] memory _cumulativeReserves) external {
        reservesData[well].cumulativeReserves = _cumulativeReserves;
    }

    function readCumulativeReserves(
        address well,
        bytes memory
    ) external view override returns (bytes memory) {
        return
            abi.encodePacked(
                reservesData[well].cumulativeReserves[0],
                reservesData[well].cumulativeReserves[1]
            );
    }

    function readTwaReserves(
        address well,
        bytes calldata,
        uint,
        bytes memory
    ) external view override returns (uint[] memory twaReserves, bytes memory _cumulativeReserves) {
        twaReserves = reservesData[well].cumulativeReserves;
        _cumulativeReserves = abi.encodePacked(twaReserves[0], twaReserves[1]);
    }

    function clearReserves(address well) external {
        delete reservesData[well];
    }
}
