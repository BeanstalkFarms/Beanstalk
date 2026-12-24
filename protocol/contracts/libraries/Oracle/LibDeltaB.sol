// SPDX-License-Identifier: MIT

pragma solidity ^0.8.20;

import {C} from "contracts/C.sol";
import {LibWell} from "../Well/LibWell.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LibWhitelistedTokens} from "contracts/libraries/Silo/LibWhitelistedTokens.sol";
import {LibRedundantMath256} from "contracts/libraries/LibRedundantMath256.sol";
import {LibRedundantMathSigned256} from "contracts/libraries/LibRedundantMathSigned256.sol";
import {Call, IWell} from "contracts/interfaces/basin/IWell.sol";
import {ICappedReservesPump} from "contracts/interfaces/basin/pumps/ICappedReservesPump.sol";
import {IBeanstalkWellFunction} from "contracts/interfaces/basin/IBeanstalkWellFunction.sol";
import {LibAppStorage, AppStorage} from "contracts/libraries/LibAppStorage.sol";

/**
 * @title LibPipelineConvert
 * @author pizzaman1337, Brean
 */

library LibDeltaB {
    using LibRedundantMath256 for uint256;
    using LibRedundantMathSigned256 for int256;

    uint256 internal constant ZERO_LOOKBACK = 0;

    // Returned when the impact of a convert cannot be calculated. Larger than any BDV, and small
    // enough to add to a deltaB without overflow.
    uint256 internal constant MAX_IMPACT = type(uint128).max;

    /**
     * @param token The token to get the deltaB of.
     * @return The deltaB of the token, for Bean it returns 0.
     */
    function getCurrentDeltaB(address token) internal view returns (int256) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        if (token == s.sys.tokens.bean) {
            return 0;
        }

        int256 deltaB = LibDeltaB.currentDeltaB(token);
        return deltaB;
    }

    /**
     * @dev Calculates the current deltaB for a given Well address.
     * @param well The address of the Well.
     * @return The current deltaB uses the current reserves in the well.
     */
    function currentDeltaB(address well) internal view returns (int256) {
        (int256 deltaB, bool priceAvailable) = currentDeltaBWithPriceValidity(well);
        require(priceAvailable, "Well: USD Oracle call failed");
        return deltaB;
    }

    /// @dev An unavailable paired price invalidates the valuation. Other existing zero outcomes
    /// (such as reserves below the minimum) still have their ordinary meaning.
    function currentDeltaBWithPriceValidity(
        address well
    ) internal view returns (int256 deltaB, bool priceAvailable) {
        try IWell(well).getReserves() returns (uint256[] memory reserves) {
            uint256 beanIndex = LibWell.getBeanIndex(IWell(well).tokens());
            if (reserves[beanIndex] < C.WELL_MINIMUM_BEAN_BALANCE) {
                return (0, true);
            }
            return _calculateDeltaBFromReserves(well, reserves, ZERO_LOOKBACK);
        } catch {
            return (0, true);
        }
    }

    /**
     * @notice returns the overall current deltaB for all whitelisted well tokens.
     */
    function overallCurrentDeltaB() internal view returns (int256 deltaB) {
        address[] memory tokens = LibWhitelistedTokens.getWhitelistedWellLpTokens();
        for (uint256 i = 0; i < tokens.length; i++) {
            int256 wellDeltaB = currentDeltaB(tokens[i]);
            deltaB = deltaB.add(wellDeltaB);
        }
    }

    /**
     * @notice returns the overall cappedReserves deltaB for all whitelisted well tokens.
     */
    function cappedReservesDeltaB(address well) internal view returns (int256) {
        (int256 deltaB, bool priceAvailable) = cappedReservesDeltaBWithPriceValidity(well);
        require(priceAvailable, "Well: USD Oracle call failed");
        return deltaB;
    }

    /// @dev See {currentDeltaBWithPriceValidity}.
    function cappedReservesDeltaBWithPriceValidity(
        address well
    ) internal view returns (int256 deltaB, bool priceAvailable) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        if (well == s.sys.tokens.bean) {
            return (0, true);
        }

        uint256[] memory reserves = cappedReserves(well);
        if (reserves.length == 0) return (0, true);

        // if less than minimum bean balance, return 0, otherwise
        // calculateDeltaBFromReserves will revert
        if (reserves[LibWell.getBeanIndex(IWell(well).tokens())] < C.WELL_MINIMUM_BEAN_BALANCE) {
            return (0, true);
        }
        // calculate deltaB.
        return _calculateDeltaBFromReserves(well, reserves, ZERO_LOOKBACK);
    }

    /**
     * @notice returns the capped reserves of a well from its first Pump.
     * @dev returns an empty array if the Pump cannot be read.
     */
    function cappedReserves(address well) internal view returns (uint256[] memory reserves) {
        // get first pump from well
        Call[] memory pumps = IWell(well).pumps();

        // well address , data[]
        try
            ICappedReservesPump(pumps[0].target).readCappedReserves(well, pumps[0].data)
        returns (uint256[] memory _reserves) {
            reserves = _reserves;
        } catch {}
    }

    /**
     * @notice returns the LP supply of a well with `reserves`, or 0 if it cannot be calculated.
     */
    function lpSupplyFromReserves(
        address well,
        uint256[] memory reserves
    ) internal view returns (uint256 lpSupply) {
        if (reserves.length == 0) return 0;
        Call memory wellFunction = IWell(well).wellFunction();
        try
            IBeanstalkWellFunction(wellFunction.target).calcLpTokenSupply(
                reserves,
                wellFunction.data
            )
        returns (uint256 _lpSupply) {
            lpSupply = _lpSupply;
        } catch {}
    }

    /**
     * @notice returns how much converting `lpAmount` of a well's LP token from or to Beans moves
     * the scaled deltaB of the well, if priced on `reserves`, with an LP supply of `lpSupply`.
     * @dev This prices the convert as a single sided add (`adding`) or removal of Beans: as if the LP
     * token's non-Bean share was bought with, or sold for, Beans in the well. That share can also
     * come from, or go to, the user. Such a convert moves no price by itself, but it cannot be told
     * apart from one with a trade that is undone right after, so it is priced the same. It uses only
     * the amount of LP converted and the capped reserves, which cannot be moved within the block, so it
     * does not depend on the well's current reserves or on any other trade placed around the convert.
     *
     * A well's `calcReserveAtRatioSwap` result scales with the LP supply at a fixed price. It
     * therefore drops out of (scaled deltaB after - deltaB before), and no oracle is needed.
     *
     * If the impact cannot be calculated, `MAX_IMPACT` is returned. {LibPipelineConvert} then reverts.
     */
    function beanLpConvertImpact(
        address well,
        uint256[] memory reserves,
        uint256 lpSupply,
        uint256 lpAmount,
        bool adding
    ) internal view returns (uint256 impact) {
        if (lpSupply == 0) return MAX_IMPACT;

        Call memory wellFunction = IWell(well).wellFunction();
        uint256 beanIndex = LibWell.getBeanIndex(IWell(well).tokens());
        uint256 beanReserve = reserves[beanIndex];
        // Removing all LP removes every Bean.
        if (!adding && lpAmount >= lpSupply) return beanReserve;

        uint256 newLpSupply = adding ? lpSupply.add(lpAmount) : lpSupply.sub(lpAmount);
        try
            IBeanstalkWellFunction(wellFunction.target).calcReserve(
                reserves,
                beanIndex,
                newLpSupply,
                wellFunction.data
            )
        returns (uint256 newBeanReserve) {
            uint256 scaledBeanReserve = newBeanReserve.mul(lpSupply).div(newLpSupply);
            (uint256 high, uint256 low) = adding
                ? (scaledBeanReserve, beanReserve)
                : (beanReserve, scaledBeanReserve);
            return high > low ? high - low : 0;
        } catch {
            return MAX_IMPACT;
        }
    }

    // Calculates overall deltaB, used by convert for stalk penalty purposes
    function overallCappedDeltaB() internal view returns (int256 deltaB) {
        address[] memory tokens = LibWhitelistedTokens.getWhitelistedWellLpTokens();
        for (uint256 i = 0; i < tokens.length; i++) {
            int256 cappedDeltaB = cappedReservesDeltaB(tokens[i]);
            deltaB = deltaB.add(cappedDeltaB);
        }
    }

    /**
     * @notice returns the LP supply for each whitelisted well
     */
    function getLpSupply() internal view returns (uint256[] memory lpSupply) {
        address[] memory tokens = LibWhitelistedTokens.getWhitelistedWellLpTokens();
        lpSupply = new uint256[](tokens.length);
        for (uint256 i = 0; i < tokens.length; i++) {
            lpSupply[i] = IERC20(tokens[i]).totalSupply();
        }
    }

    /**
     * @notice returns the overall instantaneous deltaB for all whitelisted well tokens,
     * scaled by the change in LP supply.
     * @dev used in pipelineConvert.
     */
    function scaledOverallCurrentDeltaB(
        uint256[] memory lpSupply
    ) internal view returns (int256 deltaB) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        address[] memory tokens = LibWhitelistedTokens.getWhitelistedWellLpTokens();
        for (uint256 i = 0; i < tokens.length; i++) {
            if (tokens[i] == s.sys.tokens.bean) continue;
            int256 wellDeltaB = scaledCurrentDeltaB(tokens[i], lpSupply[i]);
            deltaB = deltaB.add(wellDeltaB);
        }
    }

    function scaledCurrentDeltaB(
        address well,
        uint256 lpSupply
    ) internal view returns (int256 wellDeltaB) {
        wellDeltaB = currentDeltaB(well);
        if (wellDeltaB == 0) return 0; // prevent divide by zero
        wellDeltaB = scaledDeltaB(lpSupply, IERC20(well).totalSupply(), wellDeltaB);
    }

    /*
     * @notice returns the scaled deltaB, based on LP supply before and after convert
     */
    function scaledDeltaB(
        uint256 beforeLpTokenSupply,
        uint256 afterLpTokenSupply,
        int256 deltaB
    ) internal pure returns (int256) {
        return deltaB.mul(int256(beforeLpTokenSupply)).div(int(afterLpTokenSupply));
    }

    /**
     * @notice calculates the deltaB for a given well using the reserves.
     * @dev reverts if the bean reserve is less than the minimum,
     * or if the usd oracle fails.
     * This differs from the twaDeltaB, as this function should not be used within the sunrise function.
     */
    function calculateDeltaBFromReserves(
        address well,
        uint256[] memory reserves,
        uint256 lookback
    ) internal view returns (int256) {
        (int256 deltaB, bool priceAvailable) = _calculateDeltaBFromReserves(
            well,
            reserves,
            lookback
        );
        require(priceAvailable, "Well: USD Oracle call failed");
        return deltaB;
    }

    function _calculateDeltaBFromReserves(
        address well,
        uint256[] memory reserves,
        uint256 lookback
    ) private view returns (int256 deltaB, bool priceAvailable) {
        IERC20[] memory tokens = IWell(well).tokens();
        Call memory wellFunction = IWell(well).wellFunction();

        (uint256[] memory ratios, uint256 beanIndex, bool success) = LibWell.getRatiosAndBeanIndex(
            tokens,
            lookback
        );

        // Converts cannot be performed, if the Bean reserve is less than the minimum
        if (reserves[beanIndex] < C.WELL_MINIMUM_BEAN_BALANCE) {
            revert("Well: Bean reserve is less than the minimum");
        }

        // If the USD Oracle call fails, a deltaB cannot be determined.
        if (!success) {
            return (0, false);
        }

        try
            IBeanstalkWellFunction(wellFunction.target).calcReserveAtRatioSwap(
                reserves,
                beanIndex,
                ratios,
                wellFunction.data
            )
        returns (uint256 reserve) {
            return (int256(reserve).sub(int256(reserves[beanIndex])), true);
        } catch {
            return (0, true);
        }
    }
}
