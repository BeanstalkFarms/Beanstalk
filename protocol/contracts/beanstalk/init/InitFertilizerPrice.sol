// SPDX-License-Identifier: MIT

pragma solidity ^0.8.20;

import {LibBarnRaise} from "contracts/libraries/LibBarnRaise.sol";
import {LibFertilizerPrice} from "contracts/libraries/LibFertilizerPrice.sol";

/**
 * @title InitFertilizerPrice
 * @notice Stores the first average reserves of the Barn Raise Well that {LibFertilizerPrice} compares
 * purchases of Fertilizer with.
 *
 * Sunrise stores an average for each Season. Without this one there would be none until the first Sunrise after
 * the cut, and a price that is held during the cut would be the only one known. The reserves are fixed
 * when the cut is prepared, so moving the Well while it executes does not change them. They are used for 12
 * Seasons, like every other average.
 *
 * @dev Delegatecalled by the Diamond through `diamondCut`.
 */
contract InitFertilizerPrice {
    /**
     * @param well The Barn Raise Well. Reverts if it is another one by now.
     * @param reserves Its average reserves, in the order of its tokens. Only their ratio matters.
     */
    function init(address well, uint256[] calldata reserves) external {
        require(well == LibBarnRaise.getBarnRaiseWell(), "InitFertilizerPrice: other Well");
        require(
            reserves.length == 2 &&
                reserves[0] > 0 &&
                reserves[1] > 0 &&
                reserves[0] <= type(uint112).max &&
                reserves[1] <= type(uint112).max,
            "InitFertilizerPrice: reserves"
        );
        LibFertilizerPrice.storeReserves(well, reserves);
    }
}
