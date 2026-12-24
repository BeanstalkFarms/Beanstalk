// SPDX-License-Identifier: MIT

pragma solidity ^0.8.20;

import {Call, IWell} from "contracts/interfaces/basin/IWell.sol";
import {IWellFunction} from "contracts/interfaces/basin/IWellFunction.sol";
import {ICappedReservesPump} from "contracts/interfaces/basin/pumps/ICappedReservesPump.sol";
import {IInstantaneousPump} from "contracts/interfaces/basin/pumps/IInstantaneousPump.sol";
import {AppStorage, LibAppStorage} from "contracts/libraries/LibAppStorage.sol";
import {LibRedundantMath256} from "contracts/libraries/LibRedundantMath256.sol";
import {SeasonReserves} from "contracts/beanstalk/storage/System.sol";

/**
 * @title LibFertilizerPrice
 * @notice How much Fertilizer a purchase is worth, given the LP that Beanstalk receives for it.
 */
library LibFertilizerPrice {
    using LibRedundantMath256 for uint256;

    // How many Seasons of average reserves are kept. A price has to be held for longer than this before
    // a purchase of Fertilizer is measured against it.
    uint256 internal constant SEASONS_KEPT = 12;

    // A purchase is not charged for the first 1% of LP that Beanstalk does not get. This covers rounding
    // and small moves of the Well that its Pump has not followed yet.
    uint256 private constant LP_TOLERANCE = 99;

    /**
     * @notice Returns the Fertilizer issued for a purchase that added `lpAmount` LP to Beanstalk.
     * @param lpSupply The LP supply of `well` before it.
     * @param usdAmount The value of the tokens paid. The most that is issued.
     *
     * @dev The purchaser pays the Barn Raise token, but Beanstalk receives the LP. A purchase adds far more
     * value in the Barn Raise token than in Beans if Beans are cheap, so it moves the price of the Well. A
     * purchaser who first buys Beans from the Well, and sells them back after the purchase, gets a part of
     * what they paid back. Beanstalk then receives less LP.
     *
     * Fertilizer is therefore issued for the amount of the Barn Raise token that would have given the same
     * LP at the reserves of {getReferenceReserves}, which have the lowest recent Bean price.
     * What such a trade takes out of the Well is exactly what is not issued, so it gains nothing. Where the
     * Well was moved to, for how long, and by whom does not matter, as long as it was not for all of the
     * time that the reference covers.
     *
     * Only the price is taken from the reference. Its reserves are scaled to the LP supply of the Well: Well
     * Functions scale with the reserves. Adding and removing liquidity does not change the price.
     */
    function getFertilizerForLp(
        address well,
        uint256 lpSupply,
        uint256[] memory amountsIn,
        uint256 beanIndex,
        uint256 lpAmount,
        uint256 usdAmount
    ) external view returns (uint256) {
        // An empty Well has no price, and Beanstalk receives all of its LP.
        if (lpSupply == 0) return usdAmount;

        // The amount of the Barn Raise token that gives `lpAmount` at the reference price.
        uint256 tokenAmount = _tokensForLp(
            well,
            lpSupply,
            amountsIn[beanIndex],
            beanIndex,
            lpAmount
        );
        uint256 fertilizerAmount = usdAmount.mul(tokenAmount).mul(100).div(
            amountsIn[beanIndex == 0 ? 1 : 0].mul(LP_TOLERANCE)
        );
        return fertilizerAmount < usdAmount ? fertilizerAmount : usdAmount;
    }

    /**
     * @dev Returns the amount of the Barn Raise token that has to be added to `well` with `beans` Beans to
     * receive `lpAmount` LP, if its price is the one of {getReferenceReserves}.
     */
    function _tokensForLp(
        address well,
        uint256 lpSupply,
        uint256 beans,
        uint256 beanIndex,
        uint256 lpAmount
    ) private view returns (uint256) {
        Call memory wellFunction = IWell(well).wellFunction();
        uint256[] memory reserves = _scaleToSupply(
            getReferenceReserves(well, beanIndex),
            lpSupply,
            wellFunction
        );
        uint256 tokenIndex = beanIndex == 0 ? 1 : 0;
        uint256 tokensBefore = reserves[tokenIndex];
        reserves[beanIndex] = reserves[beanIndex].add(beans);
        uint256 tokensAfter = IWellFunction(wellFunction.target).calcReserve(
            reserves,
            tokenIndex,
            lpSupply.add(lpAmount),
            wellFunction.data
        );
        return tokensAfter > tokensBefore ? tokensAfter - tokensBefore : 0;
    }

    /**
     * @dev Scales `reserves` so that `lpSupply` LP has a claim to them. This does not change the price.
     */
    function _scaleToSupply(
        uint256[] memory reserves,
        uint256 lpSupply,
        Call memory wellFunction
    ) private view returns (uint256[] memory) {
        uint256 supply = IWellFunction(wellFunction.target).calcLpTokenSupply(
            reserves,
            wellFunction.data
        );
        reserves[0] = reserves[0].mul(lpSupply).div(supply);
        reserves[1] = reserves[1].mul(lpSupply).div(supply);
        return reserves;
    }

    /**
     * @notice Returns the reserves with the lowest Bean price that `well` had recently.
     * @param beanIndex The index of Bean in `well`.
     * @dev The lowest of the capped reserves and the average reserves of the Pump, and the average
     * reserves of each of the last {SEASONS_KEPT} Seasons. None of them moves within a block. A price that
     * is held moves the first in minutes and the second in tens of minutes, but the last only after it
     * was held for every one of those Seasons. If Beans get cheaper, the first follows soon.
     *
     * A read of the Pump that fails is left out, such that purchases go on. Without any price it reverts:
     * the purchaser must not get the full amount by making the reads fail.
     */
    function getReferenceReserves(
        address well,
        uint256 beanIndex
    ) internal view returns (uint256[] memory reserves) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        Call memory pump = IWell(well).pumps()[0];
        try ICappedReservesPump(pump.target).readCappedReserves(well, pump.data) returns (
            uint256[] memory capped
        ) {
            reserves = capped;
        } catch {}
        try IInstantaneousPump(pump.target).readInstantaneousReserves(well, pump.data) returns (
            uint256[] memory average
        ) {
            reserves = _cheaper(reserves, average, beanIndex);
        } catch {}

        uint256 current = s.sys.season.current;
        for (uint256 i; i < SEASONS_KEPT; ++i) {
            SeasonReserves memory stored = s.sys.barnRaiseReserves[well][i];
            if (stored.season == 0 || stored.season + SEASONS_KEPT <= current) continue;
            uint256[] memory average = new uint256[](2);
            average[0] = stored.reserve0;
            average[1] = stored.reserve1;
            reserves = _cheaper(reserves, average, beanIndex);
        }
        require(
            reserves.length == 2 && reserves[0] > 0 && reserves[1] > 0,
            "Fertilizer: No price."
        );
    }

    /**
     * @notice Stores the average reserves of the Barn Raise Well over the last Season.
     * @dev Called at Sunrise, so it must not revert. If the Pump could not be read there is nothing to
     * store, and the averages of the other Seasons are used.
     */
    function storeReserves(address well, uint256[] memory reserves) internal {
        if (reserves.length != 2) return;
        if (reserves[0] > type(uint112).max || reserves[1] > type(uint112).max) return;
        AppStorage storage s = LibAppStorage.diamondStorage();
        uint32 season = s.sys.season.current;
        s.sys.barnRaiseReserves[well][season % SEASONS_KEPT] = SeasonReserves(
            season,
            uint112(reserves[0]),
            uint112(reserves[1])
        );
    }

    /**
     * @dev Returns the reserves with more Beans for each of the other token. Empty reserves are ignored.
     */
    function _cheaper(
        uint256[] memory a,
        uint256[] memory b,
        uint256 beanIndex
    ) private pure returns (uint256[] memory) {
        uint256 other = beanIndex == 0 ? 1 : 0;
        if (b.length < 2 || b[beanIndex] == 0 || b[other] == 0) return a;
        if (a.length < 2 || a[beanIndex] == 0 || a[other] == 0) return b;
        return b[beanIndex] * a[other] > a[beanIndex] * b[other] ? b : a;
    }
}
