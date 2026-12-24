/**
 * SPDX-License-Identifier: MIT
 **/

pragma solidity ^0.8.20;

import {PodTransfer} from "./PodTransfer.sol";
import {LibTransfer} from "contracts/libraries/Token/LibTransfer.sol";
import {LibMarket} from "contracts/libraries/LibMarket.sol";

/**
 * @author Beanjoyer, Malteasy, funderbrker
 **/

contract Listing is PodTransfer {
    struct PodListing {
        address lister;
        uint256 fieldId;
        uint256 index;
        uint256 start;
        uint256 podAmount;
        uint24 pricePerPod;
        uint256 maxHarvestableIndex;
        uint256 minFillAmount;
        LibTransfer.To mode;
    }

    event PodListingCreated(
        address indexed lister,
        uint256 fieldId,
        uint256 index,
        uint256 start,
        uint256 podAmount,
        uint24 pricePerPod,
        uint256 maxHarvestableIndex,
        uint256 minFillAmount,
        LibTransfer.To mode
    );

    event PodListingFilled(
        address indexed filler,
        address indexed lister,
        uint256 fieldId,
        uint256 index,
        uint256 start,
        uint256 podAmount,
        uint256 costInBeans
    );

    /*
     * Create
     */

    function _createPodListing(PodListing calldata podListing) internal {
        uint256 plotSize = s.accts[podListing.lister].fields[podListing.fieldId].plots[
            podListing.index
        ];

        require(podListing.podAmount > 0, "Marketplace: Invalid Amount.");
        require(
            plotSize >= (podListing.start + podListing.podAmount),
            "Marketplace: Invalid Plot."
        );
        require(podListing.pricePerPod > 0, "Marketplace: Pod price must be greater than 0.");
        require(
            s.sys.fields[podListing.fieldId].harvestable <= podListing.maxHarvestableIndex,
            "Marketplace: Expired."
        );
        require(
            podListing.minFillAmount <= podListing.podAmount,
            "Marketplace: minFillAmount must be <= podAmount."
        );

        if (s.sys.podListings[podListing.fieldId][podListing.index] != bytes32(0))
            LibMarket._cancelPodListing(podListing.lister, podListing.fieldId, podListing.index);

        s.sys.podListings[podListing.fieldId][podListing.index] = _hashListing(podListing);

        emit PodListingCreated(
            podListing.lister,
            podListing.fieldId,
            podListing.index,
            podListing.start,
            podListing.podAmount,
            podListing.pricePerPod,
            podListing.maxHarvestableIndex,
            podListing.minFillAmount,
            podListing.mode
        );
    }

    /*
     * Fill
     */

    function _fillListing(
        PodListing calldata podListing,
        address filler,
        uint256 beanPayAmount
    ) internal {
        require(
            s.sys.podListings[podListing.fieldId][podListing.index] == _hashListing(podListing),
            "Marketplace: Listing does not exist."
        );
        require(beanPayAmount > 0, "Marketplace: Zero payment.");
        uint256 plotSize = s.accts[podListing.lister].fields[podListing.fieldId].plots[
            podListing.index
        ];
        require(podListing.podAmount > 0, "Marketplace: Invalid Amount.");
        require(
            plotSize >= (podListing.start + podListing.podAmount),
            "Marketplace: Invalid Plot."
        );
        require(
            s.sys.fields[podListing.fieldId].harvestable <= podListing.maxHarvestableIndex,
            "Marketplace: Listing has expired."
        );

        uint256 podReceiveAmount = (beanPayAmount * 1000000) / podListing.pricePerPod;
        require(
            podReceiveAmount <= podListing.podAmount,
            "Marketplace: Not enough pods in Listing."
        );

        // Round.
        if (podListing.podAmount - podReceiveAmount < (1000000 / podListing.pricePerPod)) {
            podReceiveAmount = podListing.podAmount;
        }

        require(
            podReceiveAmount >= podListing.minFillAmount,
            "Marketplace: Fill must be >= minimum amount."
        );

        // Remove old listing and create new listing if necessary.
        delete s.sys.podListings[podListing.fieldId][podListing.index];

        uint256 remainingAmount = podListing.podAmount - podReceiveAmount;
        uint256 newIndex = podListing.index + podReceiveAmount + podListing.start;
        // A remainder smaller than the minimum fill amount could never be filled, so it is not
        // listed (see below).
        bool listRemainder = remainingAmount > 0 && remainingAmount >= podListing.minFillAmount;
        if (listRemainder) {
            s.sys.podListings[podListing.fieldId][newIndex] = _hashListing(
                PodListing(
                    podListing.lister,
                    podListing.fieldId,
                    newIndex,
                    0,
                    remainingAmount,
                    podListing.pricePerPod,
                    podListing.maxHarvestableIndex,
                    podListing.minFillAmount,
                    podListing.mode
                )
            );
        }

        emit PodListingFilled(
            filler,
            podListing.lister,
            podListing.fieldId,
            podListing.index,
            podListing.start,
            podReceiveAmount,
            beanPayAmount
        );

        // `PodListingFilled` implies that the remainder is listed. Signal if it is not. The Pods
        // stay in the lister's Plot, and can be listed again.
        if (remainingAmount > 0 && !listRemainder) {
            emit LibMarket.PodListingCancelled(podListing.lister, podListing.fieldId, newIndex);
        }

        _transferPlot(
            podListing.lister,
            filler,
            podListing.fieldId,
            podListing.index,
            podListing.start,
            podReceiveAmount
        );
    }

    /*
     * Get
     */

    function _hashListing(PodListing memory podListing) internal pure returns (bytes32 hash) {
        return
            keccak256(
                abi.encodePacked(
                    podListing.lister,
                    podListing.fieldId,
                    podListing.index,
                    podListing.start,
                    podListing.podAmount,
                    podListing.pricePerPod,
                    podListing.maxHarvestableIndex,
                    podListing.minFillAmount,
                    podListing.mode
                )
            );
    }
}
