/*
 SPDX-License-Identifier: MIT
*/

pragma solidity ^0.8.20;

import {C} from "contracts/C.sol";
import {IWell} from "contracts/interfaces/basin/IWell.sol";
import {LibWell} from "contracts/libraries/Well/LibWell.sol";
import {Account} from "contracts/beanstalk/storage/Account.sol";
import {LibDeltaB} from "contracts/libraries/Oracle/LibDeltaB.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LibRedundantMath256} from "contracts/libraries/LibRedundantMath256.sol";
import {LibAppStorage, AppStorage} from "contracts/libraries/LibAppStorage.sol";
import {LibGerminate} from "contracts/libraries/Silo/LibGerminate.sol";
import {LibWhitelistedTokens} from "contracts/libraries/Silo/LibWhitelistedTokens.sol";
import {BeanstalkERC20} from "contracts/tokens/ERC20/BeanstalkERC20.sol";

/**
 * @author Brean
 * @title LibFlood handles logic relating to flooding.
 **/

library LibFlood {
    using LibRedundantMath256 for uint256;
    // @notice This controls the percentage of Bean supply that is flooded to the field.
    // 1000 represents 1/1000, or 0.1% of total Bean supply.
    uint256 internal constant FLOOD_PODLINE_PERCENT_DENOMINATOR = 1000;

    /**
     * @notice Emitted when Beans are minted to a Well during the Season of Plenty.
     * @param season The Season in which Beans were minted for distribution.
     * @param well The Well that the SOP occurred in.
     * @param token The token that was swapped for Beans.
     * @param amount The amount of tokens which was received for swapping Beans.
     */
    event SeasonOfPlentyWell(uint256 indexed season, address well, address token, uint256 amount);

    /**
     * @notice Emitted when Beans are minted to the Field during the Season of Plenty.
     * @param toField The amount of Beans which were distributed to remaining Pods in the Field.
     */
    event SeasonOfPlentyField(uint256 toField);

    // @dev In-memory struct used to store current deltaB, and then reduction amount per-well.
    struct WellDeltaB {
        address well;
        int256 deltaB;
    }

    /**
     * @dev Oversaturated was previously referred to as Raining and thus code
     * references mentioning Rain really refer to Oversaturation. If P > 1 and the
     * Pod Rate is less than 5%, the Farm is Oversaturated. If it is Oversaturated
     * for a Season, each Season in which it continues to be Oversaturated, it Floods.
     * @param observedDeltaBs The time weighted average deltaB of each Well over the last Season.
     */
    function handleRain(uint256 caseId, WellDeltaB[] memory observedDeltaBs) external {
        AppStorage storage s = LibAppStorage.diamondStorage();
        // cases % 36  3-8 represent the case where the pod rate is less than 5% and P > 1.
        if (caseId.mod(36) < 3 || caseId.mod(36) > 8) {
            if (s.sys.season.raining) {
                s.sys.season.raining = false;
            }
            return;
        } else if (!s.sys.season.raining) {
            initRainVariables();
            startRain();
        } else {
            // flood podline first, because it checks current Bean supply
            floodPodline();

            if (s.sys.rain.roots > 0) {
                (
                    WellDeltaB[] memory wellDeltaBs,
                    uint256 totalPositiveDeltaB,
                    uint256 totalNegativeDeltaB,
                    uint256 positiveDeltaBCount,
                    bool allPricesAvailable
                ) = _getWellsByDeltaB();
                // All Well payouts share the aggregate deltaB calculation.
                if (!allPricesAvailable) return;

                if (wellDeltaBs.length > 0) {
                    wellDeltaBs = calculateSopPerWell(
                        wellDeltaBs,
                        totalPositiveDeltaB,
                        totalNegativeDeltaB,
                        positiveDeltaBCount
                    );

                    boundSopAllocations(wellDeltaBs, observedDeltaBs);
                    boundSopAllocations(wellDeltaBs, getCappedReservesDeltaBs(wellDeltaBs));

                    for (uint i; i < wellDeltaBs.length; i++) {
                        sopWell(wellDeltaBs[i]);
                    }

                    s.sys.season.lastSop = s.sys.season.rainStart;
                    s.sys.season.lastSopSeason = s.sys.season.current;
                }
            }
        }
    }

    /**
     * @notice Snapshot variables required to start raining.
     */
    function initRainVariables() internal {
        AppStorage storage s = LibAppStorage.diamondStorage();

        s.sys.season.raining = true;
        // Includes Wells that were dewhitelisted after a Flood. Otherwise their plenty per root
        // drops to 0, and every `mow` by an account that was in that Flood underflows.
        address[] memory wells = LibWhitelistedTokens.getSoppableWellLpTokens();
        // Set the plenty per root equal to previous rain start.
        uint32 season = s.sys.season.current;
        uint32 rainstartSeason = s.sys.season.rainStart;
        for (uint i; i < wells.length; i++) {
            s.sys.sop.sops[season][wells[i]] = s.sys.sop.sops[rainstartSeason][wells[i]];
        }
        s.sys.season.rainStart = s.sys.season.current;
        s.sys.rain.pods = s.sys.fields[s.sys.activeField].pods;
        s.sys.rain.roots = s.sys.silo.roots;
    }

    /**
     * @notice Handles any system-level logic that occurs when it starts raining.
     */
    function startRain() internal {
        AppStorage storage s = LibAppStorage.diamondStorage();

        // upon rain, set beanToMaxLpGpPerBdvRatio to zero, to encourage converts down before starting to flood
        s.sys.seedGauge.beanToMaxLpGpPerBdvRatio = 0;
    }

    /**
     * @dev internal account-level logic to handle when beanstalk is raining. Called from mow.
     */
    function handleRainAndSops(address account, uint32 lastUpdate) internal {
        AppStorage storage s = LibAppStorage.diamondStorage();
        Account storage a = s.accts[account];

        // If a Sop has occured since last update, calculate rewards and set last Sop.
        if (s.sys.season.lastSopSeason > lastUpdate) {
            (uint256 firstRainRoots, uint256 lastRainRoots) = historicalRainRoots(
                account,
                lastUpdate,
                s.sys.season.lastSop
            );
            address[] memory tokens = LibWhitelistedTokens.getSoppableWellLpTokens(); // includes de-whitelisted tokens
            for (uint i; i < tokens.length; i++) {
                a.sop.perWellPlenty[tokens[i]].plenty = balanceOfPlenty(
                    a,
                    tokens[i],
                    firstRainRoots,
                    lastRainRoots
                );
            }
            a.lastSop = s.sys.season.lastSop;
        }

        uint32 rainStart = s.sys.season.rainStart;
        bool newRain = s.sys.season.raining && rainStart > lastUpdate;
        uint256 snapshotRoots = newRain ? rainSnapshotRoots(account, lastUpdate, rainStart) : 0;

        // Eligible Roots can still be in the account's germinating buckets.
        if (a.roots == 0 && snapshotRoots == 0) {
            a.lastSop = rainStart;
            a.lastRain = 0;
            return;
        }

        if (s.sys.season.raining) {
            if (newRain) {
                a.lastRain = rainStart;
                a.sop.rainRoots = snapshotRoots;
            }
            // If there has been a Sop since rain started,
            // save plentyPerRoot in case another SOP happens during rain.
            if (s.sys.season.lastSop == rainStart) {
                address[] memory tokens = LibWhitelistedTokens.getSoppableWellLpTokens(); // includes de-whitelisted tokens (need to update account-level PPR for all tokens)
                for (uint i; i < tokens.length; i++) {
                    a.sop.perWellPlenty[tokens[i]].plentyPerRoot = s.sys.sop.sops[rainStart][
                        tokens[i]
                    ];
                }
            }
        } else if (a.lastRain > 0) {
            // Reset Last Rain if not raining.
            a.lastRain = 0;
        }
    }

    /// @dev Total germination runs before the Rain snapshot, so the cohort maturing
    /// in the snapshot Season belongs in the snapshot even before its owner mows.
    function rainSnapshotRoots(
        address account,
        uint32 lastUpdate,
        uint32 rainStart
    ) private view returns (uint256) {
        (, uint256 germinatedRoots) = LibGerminate.getFinishedGerminatingStalkAndRoots(
            account,
            lastUpdate,
            rainStart
        );
        return LibAppStorage.diamondStorage().accts[account].roots + germinatedRoots;
    }

    /// @dev Of the two pending cohorts, the younger one is only ineligible for a
    /// Rain that started exactly one Season after the account's last update.
    function historicalRainRoots(
        address account,
        uint32 lastUpdate,
        uint32 lastSop
    ) private view returns (uint256 firstRainRoots, uint256 lastRainRoots) {
        if (lastSop <= lastUpdate) return (0, 0);

        uint32 firstPossibleRain = lastUpdate + 1;
        firstRainRoots = rainSnapshotRoots(account, lastUpdate, firstPossibleRain);
        lastRainRoots = lastSop == firstPossibleRain
            ? firstRainRoots
            : rainSnapshotRoots(account, lastUpdate, lastSop);
    }

    /**
     * @dev returns the amount of `plenty` an account has.
     */
    function balanceOfPlenty(address account, address well) internal view returns (uint256) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        Account storage a = s.accts[account];
        (uint256 firstRainRoots, uint256 lastRainRoots) = historicalRainRoots(
            account,
            a.lastUpdate,
            s.sys.season.lastSop
        );
        return balanceOfPlenty(a, well, firstRainRoots, lastRainRoots);
    }

    function balanceOfPlenty(
        Account storage a,
        address well,
        uint256 firstRainRoots,
        uint256 lastRainRoots
    ) private view returns (uint256 plenty) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        plenty = a.sop.perWellPlenty[well].plenty;
        uint256 previousPPR;

        // If lastRain > 0, then check if SOP occured during the rain period.
        if (a.lastRain > 0) {
            // if the last processed SOP = the lastRain processed season,
            // then we use the stored roots to get the delta.
            if (a.lastSop == a.lastRain) {
                previousPPR = a.sop.perWellPlenty[well].plentyPerRoot;
            } else {
                previousPPR = s.sys.sop.sops[a.lastSop][well];
            }
            uint256 lastRainPPR = s.sys.sop.sops[a.lastRain][well];

            // If there has been a SOP duing the rain sesssion since last update, process SOP.
            if (lastRainPPR > previousPPR) {
                uint256 plentyPerRoot = lastRainPPR - previousPPR;
                previousPPR = lastRainPPR;
                plenty = plenty.add(plentyPerRoot.mul(a.sop.rainRoots).div(C.SOP_PRECISION));
            }
        } else {
            // If it was not raining, just use the PPR at previous SOP.
            previousPPR = s.sys.sop.sops[a.lastSop][well];
        }

        // Reconcile Rain sessions that started after the account's last Silo update.
        if (s.sys.season.lastSop > a.lastUpdate) {
            uint256 latestPPR = s.sys.sop.sops[s.sys.season.lastSop][well];
            uint256 firstDelta;
            if (firstRainRoots != lastRainRoots) {
                // No entry means there was no Rain in the first possible Season.
                uint256 firstPPR = s.sys.sop.sops[a.lastUpdate + 1][well];
                if (firstPPR > previousPPR) firstDelta = firstPPR - previousPPR;
            }
            uint256 laterDelta = latestPPR - previousPPR - firstDelta;
            plenty += (firstDelta * firstRainRoots + laterDelta * lastRainRoots) / C.SOP_PRECISION;
        }
    }

    /**
     * @notice Floods the field, up to 0.1% of the total Bean supply worth of pods.
     */
    function floodPodline() private {
        AppStorage storage s = LibAppStorage.diamondStorage();
        // Make 0.1% of the total bean supply worth of pods harvestable.

        uint256 totalBeanSupply = BeanstalkERC20(s.sys.tokens.bean).totalSupply();
        uint256 sopFieldBeans = totalBeanSupply.div(FLOOD_PODLINE_PERCENT_DENOMINATOR); // 1/1000 = 0.1% of total supply

        // Note there may be cases where zero harvestable pods are available. For clarity, the code will still emit an event
        // but with zero sop field beans.
        uint256 maxHarvestable = s.sys.fields[s.sys.activeField].pods.sub(
            s.sys.fields[s.sys.activeField].harvestable
        );

        sopFieldBeans = sopFieldBeans > maxHarvestable ? maxHarvestable : sopFieldBeans;

        s.sys.fields[s.sys.activeField].harvestable = s
            .sys
            .fields[s.sys.activeField]
            .harvestable
            .add(sopFieldBeans);
        BeanstalkERC20(s.sys.tokens.bean).mint(address(this), sopFieldBeans);

        emit SeasonOfPlentyField(sopFieldBeans);
    }

    function getWellsByDeltaB()
        internal
        view
        returns (
            WellDeltaB[] memory wellDeltaBs,
            uint256 totalPositiveDeltaB,
            uint256 totalNegativeDeltaB,
            uint256 positiveDeltaBCount
        )
    {
        bool allPricesAvailable;
        (
            wellDeltaBs,
            totalPositiveDeltaB,
            totalNegativeDeltaB,
            positiveDeltaBCount,
            allPricesAvailable
        ) = _getWellsByDeltaB();
        require(allPricesAvailable, "Well: USD Oracle call failed");
    }

    function _getWellsByDeltaB()
        private
        view
        returns (
            WellDeltaB[] memory wellDeltaBs,
            uint256 totalPositiveDeltaB,
            uint256 totalNegativeDeltaB,
            uint256 positiveDeltaBCount,
            bool allPricesAvailable
        )
    {
        address[] memory wells = LibWhitelistedTokens.getCurrentlySoppableWellLpTokens();
        wellDeltaBs = new WellDeltaB[](wells.length);

        for (uint i = 0; i < wells.length; i++) {
            (int256 deltaB, bool priceAvailable) = LibDeltaB.currentDeltaBWithPriceValidity(
                wells[i]
            );
            if (!priceAvailable) return (wellDeltaBs, 0, 0, 0, false);

            wellDeltaBs[i] = WellDeltaB(wells[i], deltaB);
        }
        (totalPositiveDeltaB, totalNegativeDeltaB, positiveDeltaBCount) = sortAndTally(wellDeltaBs);
        allPricesAvailable = true;
    }

    function sortAndTally(
        WellDeltaB[] memory wellDeltaBs
    ) private pure returns (uint256 totalPositive, uint256 totalNegative, uint256 positiveCount) {
        for (uint256 i; i < wellDeltaBs.length; ++i) {
            int256 deltaB = wellDeltaBs[i].deltaB;
            if (deltaB > 0) {
                totalPositive += uint256(deltaB);
                ++positiveCount;
            } else {
                totalNegative += uint256(-deltaB);
            }
        }
        // Sort the wellDeltaBs array. Convert before subtracting so an empty list
        // gives right = -1 instead of underflowing.
        quickSort(wellDeltaBs, 0, int256(wellDeltaBs.length) - 1);
    }

    /**
     * @dev The deltaB of each Well at the capped reserves of its Pump. Trades in the same block as the
     * Sunrise do not move it, so they cannot add to what a Flood mints. 0 if it is not known.
     */
    function getCappedReservesDeltaBs(
        WellDeltaB[] memory wells
    ) private view returns (WellDeltaB[] memory cappedDeltaBs) {
        cappedDeltaBs = new WellDeltaB[](wells.length);
        for (uint256 i; i < wells.length; ++i) {
            (int256 deltaB, bool priceAvailable) = LibDeltaB.cappedReservesDeltaBWithPriceValidity(
                wells[i].well
            );
            cappedDeltaBs[i] = WellDeltaB(wells[i].well, priceAvailable ? deltaB : int256(0));
        }
    }

    /**
     * @notice Limits what is minted to each Well to what a Flood at `observedDeltaBs` would mint to it.
     * @param liveSops The amounts from the current reserves, see {calculateSopPerWell}. Lowered in place.
     * @param observedDeltaBs The deltaB of each Well from a source that a trade at the Sunrise does not
     * move. A Well that is not in it gets nothing.
     * @dev The current reserves alone let anyone who trades right before a Sunrise choose how much is
     * minted and sold.
     */
    function boundSopAllocations(
        WellDeltaB[] memory liveSops,
        WellDeltaB[] memory observedDeltaBs
    ) internal pure {
        WellDeltaB[] memory observedSops = new WellDeltaB[](liveSops.length);
        for (uint256 i; i < liveSops.length; ++i) {
            address well = liveSops[i].well;
            observedSops[i] = WellDeltaB(well, findDeltaB(observedDeltaBs, well));
        }
        (uint256 totalPositive, uint256 totalNegative, uint256 positiveCount) = sortAndTally(
            observedSops
        );
        calculateSopPerWell(observedSops, totalPositive, totalNegative, positiveCount);

        for (uint256 i; i < liveSops.length; ++i) {
            if (liveSops[i].deltaB <= 0) continue;
            int256 budget = findDeltaB(observedSops, liveSops[i].well);
            if (liveSops[i].deltaB > budget) {
                liveSops[i].deltaB = budget > 0 ? budget : int256(0);
            }
        }
    }

    function findDeltaB(
        WellDeltaB[] memory observations,
        address well
    ) private pure returns (int256) {
        for (uint256 i; i < observations.length; ++i) {
            if (observations[i].well == well) return observations[i].deltaB;
        }
        return 0;
    }

    function quickSort(
        WellDeltaB[] memory arr,
        int left,
        int right
    ) internal pure returns (WellDeltaB[] memory) {
        if (left >= right) return arr;

        // Choose the median of left, right, and middle as pivot (improves performance on random data)
        uint mid = uint(left) + (uint(right) - uint(left)) / 2;
        WellDeltaB memory pivot;

        if (arr[uint(left)].deltaB > arr[uint(mid)].deltaB) {
            if (arr[uint(left)].deltaB < arr[uint(right)].deltaB) {
                pivot = arr[uint(left)];
            } else {
                if (arr[uint(right)].deltaB > arr[uint(mid)].deltaB) {
                    pivot = arr[uint(right)];
                } else {
                    pivot = arr[uint(mid)];
                }
            }
        } else {
            if (arr[uint(mid)].deltaB < arr[uint(right)].deltaB) {
                pivot = arr[uint(mid)];
            } else {
                if (arr[uint(right)].deltaB > arr[uint(left)].deltaB) {
                    pivot = arr[uint(right)];
                } else {
                    pivot = arr[uint(left)];
                }
            }
        }

        int i = left;
        int j = right;
        while (i <= j) {
            while (arr[uint(i)].deltaB > pivot.deltaB) i++;
            while (pivot.deltaB > arr[uint(j)].deltaB) j--;
            if (i <= j) {
                (arr[uint(i)], arr[uint(j)]) = (arr[uint(j)], arr[uint(i)]);
                i++;
                j--;
            }
        }

        if (left < j) {
            arr = quickSort(arr, left, j);
        }
        if (i < right) {
            return quickSort(arr, i, right);
        }
        return arr;
    }

    /**
     * @dev Flood was previously called a "Season of Plenty" (SOP for short).
     * When Beanstalk has been Oversaturated for a Season, Beanstalk returns the
     * Bean price to its peg by minting additional Beans and selling them directly
     * on the sop well. Proceeds from the sale in the form of WETH are distributed to
     * Stalkholders at the beginning of a Season in proportion to their Stalk
     * ownership when the Farm became Oversaturated. Also, at the beginning of the
     * Flood, all Pods that were minted before the Farm became Oversaturated Ripen
     * and become Harvestable.
     * For more information On Oversaturation see {handleRain}.
     */
    function sopWell(WellDeltaB memory wellDeltaB) private {
        AppStorage storage s = LibAppStorage.diamondStorage();
        if (wellDeltaB.deltaB > 0) {
            IERC20 sopToken = LibWell.getNonBeanTokenFromWell(wellDeltaB.well);

            uint256 sopBeans = uint256(wellDeltaB.deltaB);
            BeanstalkERC20(s.sys.tokens.bean).mint(address(this), sopBeans);

            // Approve and Swap Beans for the non-bean token of the SOP well.
            BeanstalkERC20(s.sys.tokens.bean).approve(wellDeltaB.well, sopBeans);
            uint256 amountOut = IWell(wellDeltaB.well).swapFrom(
                BeanstalkERC20(s.sys.tokens.bean),
                sopToken,
                sopBeans,
                0,
                address(this),
                type(uint256).max
            );
            rewardSop(wellDeltaB.well, amountOut, address(sopToken));
            emit SeasonOfPlentyWell(
                s.sys.season.current,
                wellDeltaB.well,
                address(sopToken),
                amountOut
            );
        }
    }

    /**
     * @dev Allocate `sop token` during a Season of Plenty.
     */
    function rewardSop(address well, uint256 amount, address sopToken) private {
        AppStorage storage s = LibAppStorage.diamondStorage();
        s.sys.sop.sops[s.sys.season.rainStart][well] = s
        .sys
        .sop
        .sops[s.sys.season.lastSop][well].add(amount.mul(C.SOP_PRECISION).div(s.sys.rain.roots));

        // update Beanstalk's stored overall plenty for this well
        s.sys.sop.plentyPerSopToken[sopToken] += amount;
    }

    /*
     * @notice Calculates the amount of beans per well that should be minted in a sop.
     * @param wellDeltaBs The deltaBs of all whitelisted wells in which to flood. Must be sorted in descending order.
     */
    function calculateSopPerWell(
        WellDeltaB[] memory wellDeltaBs,
        uint256 totalPositiveDeltaB,
        uint256 totalNegativeDeltaB,
        uint256 positiveDeltaBCount
    ) internal pure returns (WellDeltaB[] memory) {
        // most likely case is that all deltaBs are positive
        if (positiveDeltaBCount == wellDeltaBs.length) {
            // if all deltaBs are positive, need to sop all to zero, so return existing deltaBs
            return wellDeltaBs;
        }

        if (totalPositiveDeltaB < totalNegativeDeltaB || positiveDeltaBCount == 0) {
            // The less than conditional can occur if the twaDeltaB is positive, but the instanteous deltaB is negative or 0
            // In that case, no reductions are needed.
            // If there are no positive values, no well flooding is needed, return zeros
            for (uint256 i = 0; i < positiveDeltaBCount; i++) {
                wellDeltaBs[i].deltaB = 0;
            }
            return wellDeltaBs;
        }

        if (totalPositiveDeltaB < totalNegativeDeltaB) {
            for (uint256 i = 0; i < positiveDeltaBCount; i++) {
                wellDeltaBs[i].deltaB = 0;
            }
            return wellDeltaBs;
        }

        uint256 shaveToLevel = totalNegativeDeltaB / positiveDeltaBCount;

        // Loop through positive deltaB wells starting at the highest, re-use the deltaB value slot
        // as reduction amount (amount of beans to flood per well).
        for (uint256 i = positiveDeltaBCount; i > 0; i--) {
            if (shaveToLevel > uint256(wellDeltaBs[i - 1].deltaB)) {
                shaveToLevel += (shaveToLevel - uint256(wellDeltaBs[i - 1].deltaB)) / (i - 1);
                // amount to sop for this well must be zero
                wellDeltaBs[i - 1].deltaB = 0;
            } else {
                wellDeltaBs[i - 1].deltaB = wellDeltaBs[i - 1].deltaB - int256(shaveToLevel);
            }
        }
        return wellDeltaBs;
    }
}
