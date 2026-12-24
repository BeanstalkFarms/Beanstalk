// SPDX-License-Identifier: MIT

pragma solidity ^0.8.20;

import {IBeanstalkWellFunction} from "contracts/interfaces/basin/IBeanstalkWellFunction.sol";
import {IWell, Call} from "contracts/interfaces/basin/IWell.sol";
import {ICappedReservesPump} from "contracts/interfaces/basin/pumps/ICappedReservesPump.sol";
import {LibDeltaB} from "contracts/libraries/Oracle/LibDeltaB.sol";
import {LibWhitelistedTokens} from "contracts/libraries/Silo/LibWhitelistedTokens.sol";
import {LibWell} from "contracts/libraries/Well/LibWell.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {PRBMathSD59x18} from "@prb/math/contracts/PRBMathSD59x18.sol";

/**
 * @title LibConvertCapacity
 * @notice How much of the Convert Capacity earlier converts used, and when it returns.
 *
 * The capacity of a Well is the deltaB of the capped reserves of its Pump. A convert does not change those
 * right away, and never does if it is hidden or undone by a trade. So for each Well, Beanstalk stores where
 * converts have left it: a point on its curve, between its capped reserves and peg. The capacity left is the
 * distance from there to peg.
 *
 * If the price then moves away from peg, the capped reserves can be further from that point than the converts
 * moved it. So Beanstalk also stores how much they used in total, and never counts more than that as used.
 *
 * That point moves back, away from peg, until the capped reserves are closer to peg than it is:
 *  - at {SPEED}, which is as fast as a Pump follows a real change in price, and
 *  - only by as much as the Pump did not move toward peg itself in that time. While the Pump follows the
 *    converts, what they used is still missing from the Well's deltaB, so nothing returns.
 * The total falls by as many Beans as the point moves back, and goes on falling at that speed once the capped
 * reserves are there. What they followed does not lower it: the price can go back to where it was.
 *
 * So converts in many pieces, over any number of blocks, use what one convert of their total size uses. It
 * makes no difference if a piece is hidden, or if the price is moved to peg and back in between.
 *
 * There is a point for each direction. Converts of the other direction do not move it back.
 *
 * A convert between two Wells moves both, and uses only what does not cancel out: the rest can be undone for
 * nothing, so others must not pay for it. But the Pumps do not report it right away. So what its LP moved
 * also counts as used, for all converts in the same second. That way, two converts in one transaction are
 * charged like two with time in between.
 */
library LibConvertCapacity {
    using SafeCast for uint256;
    using SafeCast for int256;

    /**
     * @notice A point on the curve of a Well. Prices are in the Bean amount that one of the other token is
     * worth, as the natural logarithm with 18 decimals. Adding Beans increases them.
     * @param beans The Beans that the Well holds there, at an LP supply of `supply`.
     * @param total The Beans that converts used in total, at the same LP supply.
     * @param timestamp The time of the last convert.
     * @param supply The LP supply of the capped reserves at the last convert.
     * @param lpAfter The LP supply after the last convert. A Pump follows it faster than it follows the price.
     * @param price The price at the point.
     * @param pumpPrice The price of the capped reserves at the last convert.
     * @param overallMore How many more Beans the converts used of the overall capacity than of the Well's.
     * The point is at the larger of both.
     */
    struct Point {
        uint96 beans;
        uint96 total;
        uint32 timestamp;
        uint112 supply;
        uint112 lpAfter;
        int72 price;
        int72 pumpPrice;
        int96 overallMore;
    }

    /**
     * @notice The capacity of a convert. A token is ignored if its deltaB is 0, as that of Beans is.
     * @param inputDeltaB The capped deltaB of the Well converted from.
     * @param outputDeltaB The same for the Well converted to.
     * @param overallDeltaB The same for all Wells.
     * @param inputUsed The part of the size of `inputDeltaB` that earlier converts used.
     */
    struct Capacity {
        address inputToken;
        address outputToken;
        int256 inputDeltaB;
        int256 outputDeltaB;
        int256 overallDeltaB;
        uint256 inputUsed;
        uint256 outputUsed;
        uint256 overallUsed;
    }

    /// @notice Beans that converts between two Wells moved a Well by, in the second of the last one.
    struct BeansMoved {
        uint192 amount;
        uint64 timestamp;
    }

    /**
     * @param points By Well, and by whether the converts lowered its deltaB.
     * @param moved The same. What converts between two Wells moved, on top of what they use.
     */
    struct CapacityStorage {
        mapping(address => mapping(bool => Point)) points;
        mapping(address => mapping(bool => BeansMoved)) moved;
    }

    /// @notice A Well at its capped reserves.
    struct PumpState {
        Call wellFunction;
        uint256[] reserves;
        uint256 beanIndex;
        uint256 supply;
        int256 price;
    }

    /**
     * @notice A Well converted, after the earlier converts. See {wellAfterConverts}.
     * @param reserves Its capped reserves, moved by those converts, at `lpSupply`.
     * @param lpSupply The LP supply of its capped reserves.
     * @param growth / @param base How much those converts changed its LP supply, as a fraction. Above 1
     * after converts from Beans, below 1 after converts from LP, and 1 if there are none.
     */
    struct WellAfterConverts {
        uint256[] reserves;
        uint256 lpSupply;
        uint256 growth;
        uint256 base;
    }

    // Not in AppStorage, such that its layout does not change.
    bytes32 private constant CAPACITY_POSITION = keccak256("beanstalk.storage.convert.capacity");

    // 0.04156% of the price per second, continuously. The Pumps of Beanstalk's Wells follow a price at
    // 0.04157% per second.
    uint256 internal constant SPEED = 0.0004156e18;

    // A direct convert may receive this much less than at the price of the Pump, out of {ONE}. In a
    // ConstantProduct2 Well, that is a price that moved by 2%. See {missingOutput}.
    uint256 internal constant MAX_MISSING = 0.01e18;

    // The Pumps follow a change of the LP supply, of 0.2466% per second, 5.9 times faster than one of the price.
    uint256 internal constant LP_SPEED_PER_PRICE = 5;

    // A point has moved back by a factor of 400 in price by then.
    uint256 internal constant MAX_AGE = 4 hours;

    uint256 private constant ONE = 1e18;

    // A Stable2 Well Function can fail to find a price, at reserves far off balance.
    int256 private constant UNKNOWN = type(int72).min;

    /**
     * @notice Sets how much capacity is used.
     * @param c The tokens and deltaBs. The amounts used are replaced.
     */
    function load(Capacity memory c) external view returns (Capacity memory) {
        c.overallUsed = 0;
        bool lowers = c.overallDeltaB > 0;
        address[] memory wells = LibWhitelistedTokens.getWhitelistedWellLpTokens();
        for (uint256 i; i < wells.length; ++i) {
            (Used memory used, ) = _used(wells[i], lowers);
            c.overallUsed += used.ofOverall;
        }
        c.inputUsed = _usedOfWell(c.inputToken, c.inputDeltaB);
        c.outputUsed = _usedOfWell(c.outputToken, c.outputDeltaB);
        return c;
    }

    /**
     * @notice Returns the used part of the Convert Capacity of a single Well.
     */
    function usedOfWell(address well, int256 deltaB) external view returns (uint256) {
        return _usedOfWell(well, deltaB);
    }

    /**
     * @notice Uses capacity. Never more than there is left.
     * @param c See {load}.
     *
     * @dev A convert must not use more than what its own LP moves. Otherwise trades in its calls could use
     * the capacity up for everyone. Doing that by converting back and forth costs all Grown Stalk each time,
     * because converting back is against peg. A Deposit without Grown Stalk germinates, and cannot convert
     * again for two Seasons.
     */
    function use(Capacity memory c, uint256 input, uint256 output, uint256 overall) public {
        input = _atMost(input, c.inputDeltaB, c.inputUsed);
        output = _atMost(output, c.outputDeltaB, c.outputUsed);
        overall = _atMost(overall, c.overallDeltaB, c.overallUsed);

        // What a convert between two Wells uses of the overall capacity is stored for the one that moved in
        // that direction. The deltaB of a retired Well is not part of the overall deltaB.
        bool isInput = LibWell.isWell(c.inputToken);
        if (isInput && LibWell.isWell(c.outputToken)) {
            isInput = c.overallDeltaB < 0;
        } else {
            // BDV over the capacity of its Well loses all Grown Stalk, and does not use any for others.
            overall = Math.min(overall, isInput ? input : output);
            if (!isInput && !LibWell.isWell(c.outputToken)) overall = 0;
            (input, overall) = _asIfNotMoved(
                c.inputToken,
                c.inputDeltaB,
                c.inputUsed,
                input,
                overall
            );
            (output, overall) = _asIfNotMoved(
                c.outputToken,
                c.outputDeltaB,
                c.outputUsed,
                output,
                overall
            );
        }
        _useOfToken(c.inputToken, c.inputDeltaB, input, c.overallDeltaB, isInput ? overall : 0);
        _useOfToken(c.outputToken, c.outputDeltaB, output, c.overallDeltaB, isInput ? 0 : overall);
    }

    ////// THE WELL AFTER EARLIER CONVERTS //////

    /**
     * @notice returns `well` after the earlier converts that used its Convert Capacity.
     * @param cappedDeltaB The capped deltaB of `well`.
     * @param used The part of its capacity that they used.
     * @dev Several converts must use as much capacity as the same convert in one go. If they
     * use more, the last one exceeds it before the Well is at peg, and loses Grown Stalk. If they use
     * less, they can go past peg and lose none. Two things change with each convert:
     *  - The LP supply, and the change in deltaB of a convert is measured at the supply before it.
     *  - How much the same amount of LP moves deltaB. In a Stable2 Well, this is less after converts from
     *    Beans, and more after converts from LP. It is the same in a ConstantProduct2 Well.
     *
     * The capacity used is the Beans added or removed, at the LP supply of the capped reserves. Well
     * functions scale with the supply. At that supply, the Well now holds `beans +- used` and the other
     * reserve that {calcReserve} returns. It really holds the other reserve of the capped reserves,
     * because converts between Beans and LP do not change it. The supply has changed by the ratio of the
     * two.
     *
     * This uses only the capped reserves and what converts stored. No trade, and no liquidity added
     * within the block, moves it.
     */
    function wellAfterConverts(
        address well,
        int256 cappedDeltaB,
        uint256 used
    ) public view returns (WellAfterConverts memory) {
        return _wellAfter(well, cappedDeltaB, used, _moved(well, cappedDeltaB > 0));
    }

    /**
     * @param moved The part of `used` that converts between two Wells moved. They are from this second, so the
     * Pump has not followed any of it.
     */
    function _wellAfter(
        address well,
        int256 cappedDeltaB,
        uint256 used,
        uint256 moved
    ) private view returns (WellAfterConverts memory w) {
        w.reserves = LibDeltaB.cappedReserves(well);
        w.lpSupply = LibDeltaB.lpSupplyFromReserves(well, w.reserves);
        (w.growth, w.base) = (1, 1);
        if (w.lpSupply == 0 || used == 0) return w;
        bool adding = cappedDeltaB > 0;
        used = Math.min(used, _abs(cappedDeltaB));
        moved = Math.min(moved, used);
        if (used > moved) {
            uint256 lpAfter = _lpAfterPoint(well, w, adding);
            (w.growth, w.base) = _moveBeans(well, w, used - moved, adding);
            (w.growth, w.base) = _notFollowed(lpAfter, w.lpSupply, w.growth, w.base);
        }
        if (moved > 0) {
            (uint256 growth, uint256 base) = _moveBeans(well, w, moved, adding);
            growth = Math.mulDiv(Math.mulDiv(w.growth, ONE, w.base), growth, base);
            (w.growth, w.base) = (Math.max(growth, 1), ONE);
        }
    }

    /**
     * @notice The part of the change in LP supply by the earlier converts that the Pump has not followed yet.
     * @param lpAfter The LP supply after those converts.
     * @param lpSupply The LP supply of the capped reserves.
     * @param growth / @param base The change, as a fraction, if the Pump had not followed any of it.
     */
    function _notFollowed(
        uint256 lpAfter,
        uint256 lpSupply,
        uint256 growth,
        uint256 base
    ) private pure returns (uint256, uint256) {
        bool grew = growth > base;
        if (grew ? lpAfter <= lpSupply : lpAfter >= lpSupply) return (1, 1);
        // Not more than the change itself. The LP supply also changes by the liquidity of others.
        uint256 most = Math.mulDiv(lpSupply, growth, base);
        if (grew ? lpAfter >= most : lpAfter <= most) return (growth, base);
        return (lpAfter, lpSupply);
    }

    /**
     * @notice returns the impact of converting Beans to `lpAmount` (`adding`), of which `addedLp` was
     * added, or of converting `lpAmount` to Beans.
     * @dev In a Stable2 Well, more LP has a smaller impact per LP. Adding a lot of LP that was never
     * in the Silo would lower the penalty, which is a share of all BDV. The impact per LP is
     * therefore at least that of the LP that was not added.
     *
     * Reverts if the impact cannot be calculated, such as when a Pump fails or was never updated. The
     * cost of the convert is then unknown, and {PipelineConvertFacet.pipelineConvert} accepts any
     * loss of Grown Stalk. A Well that is not converted cannot cause this.
     * @param w The Well after the earlier converts. The LP is scaled to its LP supply.
     */
    function impactOfLp(
        address well,
        uint256 lpAmount,
        uint256 addedLp,
        WellAfterConverts memory w,
        bool adding
    ) public view returns (uint256 impact) {
        if (lpAmount == 0) return 0;
        impact = _impactOfLp(well, lpAmount, w, adding);
        if (addedLp > 0 && impact != LibDeltaB.MAX_IMPACT) {
            uint256 ownLp = lpAmount - addedLp;
            impact = Math.max(
                impact,
                Math.mulDiv(_impactOfLp(well, ownLp, w, true), lpAmount, ownLp)
            );
            impact = Math.min(impact, LibDeltaB.MAX_IMPACT);
        }
        require(impact != LibDeltaB.MAX_IMPACT, "Convert: Failed to read capped reserves");
    }

    function _impactOfLp(
        address well,
        uint256 lpAmount,
        WellAfterConverts memory w,
        bool adding
    ) private view returns (uint256) {
        lpAmount = Math.mulDiv(lpAmount, w.base, w.growth);
        return LibDeltaB.beanLpConvertImpact(well, w.reserves, w.lpSupply, lpAmount, adding);
    }

    /**
     * @notice returns the LP that moves the deltaB of `well` by `change` from `w`, the inverse of
     * {impactOfLp}. Moves the reserves of `w`.
     */
    function lpForChange(
        address well,
        WellAfterConverts memory w,
        uint256 change,
        bool adding
    ) public view returns (uint256) {
        if (change == 0) return 0;
        (uint256 growth, uint256 base) = _moveBeans(well, w, change, adding);
        uint256 lp = Math.mulDiv(w.lpSupply, adding ? growth - base : base - growth, base);
        return Math.mulDiv(lp, w.growth, w.base);
    }

    /**
     * @notice Adds `change` Beans to the reserves of `w`, or removes them, at the same LP supply. Returns
     * the other reserve before and after. See {wellAfterConverts}.
     */
    function _moveBeans(
        address well,
        WellAfterConverts memory w,
        uint256 change,
        bool adding
    ) private view returns (uint256 other, uint256 newOther) {
        Call memory wellFunction = IWell(well).wellFunction();
        uint256 i = LibWell.getBeanIndexFromWell(well);
        uint256 j = i == 0 ? 1 : 0;
        uint256 beans = w.reserves[i];
        other = w.reserves[j];
        // Leaves at least 1, such that the other reserve can be calculated.
        w.reserves[i] = adding ? beans + change : beans - Math.min(change, beans - 1);
        newOther = IBeanstalkWellFunction(wellFunction.target).calcReserve(
            w.reserves,
            j,
            w.lpSupply,
            wellFunction.data
        );
        // Only by rounding can it change the other way, or be 0.
        if (other == 0 || newOther == 0 || newOther > other == adding) {
            w.reserves[i] = beans;
            return (1, 1);
        }
        w.reserves[j] = newOther;
    }

    ////// CONVERTS BETWEEN TWO WELLS //////

    /**
     * @notice The state before a convert between two Wells, as if the Pumps had caught up with the converts
     * before it: from the reserves that these left, and in Beans at the LP supply that each Well has there.
     * @param left The deltaBs that the earlier converts left.
     * @param growth / @param base The unit of the Well converted from, the Well converted to, and all Wells
     * together. See {WellAfterConverts}.
     * @param raised / @param lowered The impacts of the LP converted from and to. 0 in the same Well.
     * @param lpPerBean Of the Well converted from. 0 if it holds hardly any Beans. See {_lpPerBean}.
     */
    struct TwoWells {
        Capacity left;
        uint256[3] growth;
        uint256[3] base;
        uint256 raised;
        uint256 lowered;
        uint256 lpPerBean;
    }

    /**
     * @param c The capacity before the convert. See {load}.
     * @param outputLp Only used if the LP converted from has no value that can be calculated. Otherwise, it is the
     * LP that is worth as much as `inputLp` in the state that the impacts are from. Its BDV is not: the Pumps do
     * not show the earlier converts yet. LP that moves in balance would then not cancel out.
     * @dev The unit of the Convert Capacity is only good within one Well. Once converts changed its LP supply,
     * a Bean in it is not a Bean in the unit of another Well.
     */
    function twoWells(
        Capacity memory c,
        uint256 inputLp,
        uint256 outputLp
    ) external view returns (TwoWells memory t) {
        for (uint256 i; i < 3; ++i) (t.growth[i], t.base[i]) = (1, 1);
        (t.left.inputToken, t.left.outputToken) = (c.inputToken, c.outputToken);
        // Also from Beans to Beans, which is only penalized for the trades in its calls.
        if (LibWell.isWell(c.inputToken)) {
            (t.left.inputDeltaB, t.raised) = _oneOfTwo(
                t,
                0,
                c.inputToken,
                c.inputDeltaB,
                c.inputUsed,
                c.inputToken == c.outputToken ? 0 : inputLp
            );
        }
        // The same Well is already counted as the input, and the same LP has no impact.
        if (c.outputToken != c.inputToken) {
            (t.left.outputDeltaB, t.lowered) = _oneOfTwo(
                t,
                1,
                c.outputToken,
                c.outputDeltaB,
                c.outputUsed,
                t.lpPerBean == 0 ? outputLp : inputLp
            );
        }
        // Adding LP to a Well is what lowers deltaB, so above peg the overall capacity is used in the unit of
        // the Well converted to. That unit is less than a Bean once the Well has grown.
        if (c.overallDeltaB > 0 && t.growth[1] > t.base[1]) {
            (t.growth[2], t.base[2]) = (t.growth[1], t.base[1]);
        }
        t.left.overallDeltaB = _left(c.overallDeltaB, c.overallUsed, t.growth[2], t.base[2]);
    }

    function _oneOfTwo(
        TwoWells memory t,
        uint256 i,
        address well,
        int256 deltaB,
        uint256 used,
        uint256 lp
    ) private view returns (int256 left, uint256 impact) {
        WellAfterConverts memory w = wellAfterConverts(well, deltaB, used);
        (t.growth[i], t.base[i]) = (w.growth, w.base);
        left = _left(deltaB, used, w.growth, w.base);
        if (i == 1 && t.lpPerBean > 0 && w.lpSupply > 0) {
            lp = Math.mulDiv(lp, _lpPerBean(well, w), t.lpPerBean);
        }
        impact = Math.mulDiv(
            impactOfLp(well, lp, 0, w, i == 1),
            w.growth,
            w.base,
            Math.Rounding.Ceil
        );
        if (i == 0 && lp > 0) t.lpPerBean = _lpPerBean(well, w);
    }

    /// @notice LP burned to remove one Bean, the same measure of value as {LibWellBdv.bdv}. Less if the Well holds
    /// hardly any.
    function _lpPerBean(address well, WellAfterConverts memory w) private view returns (uint256) {
        uint256 i = LibWell.getBeanIndexFromWell(well);
        uint256 beans = w.reserves[i];
        uint256 one = Math.min(1e6, beans / 2);
        if (one == 0) return 0;
        w.reserves[i] = beans - one;
        uint256 less = LibDeltaB.lpSupplyFromReserves(well, w.reserves);
        w.reserves[i] = beans;
        return Math.mulDiv(_sub(LibDeltaB.lpSupplyFromReserves(well, w.reserves), less), 1e6, one);
    }

    ////// THE PRICE BEFORE A CONVERT //////

    /**
     * @notice The share of a direct convert between Beans and LP that is missing from its output, out of
     * {ONE}, because its Well was moved against it before the convert. Must be called before the convert.
     * @param adding True from Beans to LP, false from LP to Beans.
     * @dev A direct convert keeps at least the BDV that was recorded for its input, so that the slippage of
     * a convert toward peg costs no Stalk. But an owner who first moves the Well, converts, and moves it
     * back takes the difference out of the Silo. A Pipeline convert loses that BDV already.
     *
     * The Well is compared with its Pump and nothing else. In particular not with what earlier converts did:
     * those can be repeated, and undone with trades, at little cost. An owner could so move the price that is
     * expected here. So a convert right after others that moved the price is charged as after a trade, until
     * the Pump has followed. That includes the later pieces of a convert that is split.
     *
     * Only the price before the convert counts, at the margin. Its own slippage does not.
     */
    function missingOutput(address well, bool adding) external view returns (uint256) {
        WellAfterConverts memory w = _wellAfter(well, 0, 0, 0);
        // The convert reverts if the Pump cannot be read. See {impactOfLp}.
        if (w.lpSupply == 0) return 0;
        uint256 expected = _lpPerBean(well, w);
        w.reserves = IWell(well).getReserves();
        uint256 current = _lpPerBean(well, w);
        // From LP, the output is Beans per LP.
        if (!adding) (expected, current) = (current, expected);
        if (current >= Math.mulDiv(expected, ONE - MAX_MISSING, ONE)) return 0;
        return ONE - Math.mulDiv(current, ONE, expected);
    }

    /// @notice What is left of `deltaB` after converts used a part of it.
    function _left(
        int256 deltaB,
        uint256 used,
        uint256 growth,
        uint256 base
    ) private pure returns (int256) {
        uint256 left = Math.mulDiv(_sub(_abs(deltaB), used), growth, base, Math.Rounding.Ceil);
        return deltaB < 0 ? -int256(left) : int256(left);
    }

    /**
     * @notice {use} for a convert between two Wells. Also stores how far its LP moved them on top of that.
     * @param toward How far it moved the Well converted from, the one converted to, and all Wells toward peg. In
     * the units of `t`. Trades in the calls can be part of it.
     * @param change What does not cancel out of the moves of its own LP.
     * @param most The most that uses capacity. Of a Well only if its LP moves that Well toward peg.
     */
    function useOfTwoWells(
        Capacity memory c,
        TwoWells memory t,
        uint256[3] memory toward,
        int256 change,
        uint256 most
    ) external {
        uint256 input = change > 0 && c.inputDeltaB < 0 ? Math.min(toward[0], most) : 0;
        uint256 output = change < 0 && c.outputDeltaB > 0 ? Math.min(toward[1], most) : 0;
        if (c.inputDeltaB < 0) {
            _storeMoved(c.inputToken, false, _movedMore(t, 0, toward[0], t.raised, input));
        }
        if (c.outputDeltaB > 0) {
            _storeMoved(c.outputToken, true, _movedMore(t, 1, toward[1], t.lowered, output));
        }
        use(
            c,
            Math.mulDiv(input, t.base[0], t.growth[0], Math.Rounding.Ceil),
            Math.mulDiv(output, t.base[1], t.growth[1], Math.Rounding.Ceil),
            Math.mulDiv(Math.min(toward[2], most), t.base[2], t.growth[2], Math.Rounding.Ceil)
        );
    }

    /// @notice What the LP moved the Well on top of `used`, in Beans at the LP supply of its capped reserves.
    function _movedMore(
        TwoWells memory t,
        uint256 i,
        uint256 toward,
        uint256 impact,
        uint256 used
    ) private pure returns (uint256) {
        return Math.mulDiv(_sub(Math.min(toward, impact), used), t.base[i], t.growth[i]);
    }

    ////// STORAGE //////

    function _atMost(uint256 amount, int256 deltaB, uint256 used) private pure returns (uint256) {
        return Math.min(amount, _sub(_abs(deltaB), used));
    }

    function _useOfToken(
        address token,
        int256 deltaB,
        uint256 ofWell,
        int256 overallDeltaB,
        uint256 ofOverall
    ) private {
        bool lowers = deltaB > 0;
        bool overallLowers = overallDeltaB > 0;
        if (lowers == overallLowers) {
            _move(token, lowers, ofWell, ofOverall);
        } else {
            _move(token, lowers, ofWell, 0);
            _move(token, overallLowers, 0, ofOverall);
        }
    }

    /**
     * @notice What earlier converts used of a Well, now. In Beans at the LP supply of the capped reserves.
     * @param distance From the capped reserves to the point.
     * @param total See {Point}. Without `returned`.
     * @param price The price at the point.
     * @param returned How far in price the total still has to return. Only if the distance is 0.
     */
    struct Used {
        uint256 ofWell;
        uint256 ofOverall;
        uint256 distance;
        uint256 total;
        int256 price;
        uint256 returned;
    }

    /**
     * @notice Uses capacity of a Well. Moves its point toward peg, unless it is further already.
     */
    function _move(address well, bool lowers, uint256 ofWell, uint256 ofOverall) private {
        if (ofWell == 0 && ofOverall == 0) return;
        (Used memory used, PumpState memory pump) = _used(well, lowers);
        if (pump.supply == 0) pump = _pumpState(well);
        require(pump.supply > 0, "Convert: Failed to read capped reserves");
        Point storage point = _capacityStorage().points[well][lowers];

        uint256 beans = pump.reserves[pump.beanIndex];
        if (used.returned > 0 && used.total > 0) used.total = _totalLeft(used, pump, lowers);
        uint256 before = Math.max(used.ofWell, used.ofOverall);
        uint256 lpAfter = _lpAfterConverts(point, pump, lowers);
        used.ofWell += ofWell;
        used.ofOverall += ofOverall;
        if (!lowers) {
            // Leaves at least 1, such that there is a price.
            used.ofWell = Math.min(used.ofWell, beans - 1);
            used.ofOverall = Math.min(used.ofOverall, beans - 1);
        }
        uint256 amount = Math.max(used.ofWell, used.ofOverall);

        point.supply = _toUint112(pump.supply);
        point.pumpPrice = pump.price.toInt72();
        // Moves `pump` to where the converts leave it.
        point.lpAfter = _toUint112(_lpAfter(pump, lpAfter, before, amount, lowers));
        if (amount > used.distance) (used.distance, used.price) = (amount, _price(pump));
        point.price = used.price.toInt72();
        point.beans = (lowers ? beans + used.distance : beans - used.distance).toUint96();
        point.total = uint96(Math.min(used.total + amount - before, type(uint96).max));
        point.overallMore = (int256(used.ofOverall) - int256(used.ofWell)).toInt96();
        point.timestamp = block.timestamp.toUint32();
    }

    /**
     * @notice The LP supply after converts that move a Well from `before` to `amount` Beans from its capped
     * reserves. Moves `pump` there.
     * @param lpAfter The LP supply after the converts that moved it to `before`.
     * @dev Converts between Beans and LP change one reserve only. So the LP supply changes by as much as the
     * other reserve changes at a constant LP supply, in the opposite direction.
     */
    function _lpAfter(
        PumpState memory pump,
        uint256 lpAfter,
        uint256 before,
        uint256 amount,
        bool adding
    ) private view returns (uint256) {
        uint256 beans = pump.reserves[pump.beanIndex];
        uint256 other = pump.reserves[pump.beanIndex == 0 ? 1 : 0];
        if (before == 0) {
            lpAfter = pump.supply;
        } else {
            uint256 otherBefore = _moveTo(pump, beans, before, adding);
            (uint256 growth, uint256 base) = _notFollowed(lpAfter, pump.supply, other, otherBefore);
            lpAfter = Math.mulDiv(pump.supply, growth, base);
            other = otherBefore;
        }
        return Math.mulDiv(lpAfter, other, _moveTo(pump, beans, amount, adding));
    }

    /// @notice The used part of the capacity of a Well with a capped deltaB of `deltaB`.
    function _usedOfWell(address well, int256 deltaB) private view returns (uint256) {
        if (deltaB == 0) return 0;
        (Used memory used, ) = _used(well, deltaB > 0);
        return used.ofWell + _moved(well, deltaB > 0);
    }

    /// @notice What converts between two Wells moved the Well by in this second. {_usedOfWell} includes it.
    function _moved(address well, bool lowers) private view returns (uint256) {
        BeansMoved memory moved = _capacityStorage().moved[well][lowers];
        return moved.timestamp == block.timestamp ? moved.amount : 0;
    }

    function _storeMoved(address well, bool lowers, uint256 amount) private {
        if (amount == 0) return;
        _capacityStorage().moved[well][lowers] = BeansMoved(
            (_moved(well, lowers) + amount).toUint192(),
            uint64(block.timestamp)
        );
    }

    /**
     * @notice What a convert between Beans and LP uses of its Well and of all Wells, if no convert between two
     * Wells had moved the Well.
     * @dev Those count for one second only, and the point does not have them. In a Stable2 Well, the same LP moves
     * deltaB less when it is closer to peg. So converts could use less than one without them does.
     */
    function _asIfNotMoved(
        address well,
        int256 deltaB,
        uint256 used,
        uint256 amount,
        uint256 overall
    ) private view returns (uint256, uint256) {
        bool lowers = deltaB > 0;
        uint256 moved = amount == 0 ? 0 : Math.min(_moved(well, lowers), used);
        if (moved == 0) return (amount, overall);
        uint256 lp = lpForChange(well, _wellAfter(well, deltaB, used, moved), amount, lowers);
        used -= moved;
        uint256 impact = _impactOfLp(well, lp, _wellAfter(well, deltaB, used, 0), lowers);
        impact = Math.max(_atMost(impact, deltaB, used), amount);
        return (impact, Math.mulDiv(overall, impact, amount));
    }

    /// @notice The LP supply after the converts that the point of a Well stores.
    /// @param w The Well at its capped reserves.
    function _lpAfterPoint(
        address well,
        WellAfterConverts memory w,
        bool lowers
    ) private view returns (uint256) {
        PumpState memory pump;
        (pump.reserves, pump.supply) = (w.reserves, w.lpSupply);
        pump.wellFunction = IWell(well).wellFunction();
        pump.beanIndex = LibWell.getBeanIndexFromWell(well);
        pump.price = _price(pump);
        return _lpAfterConverts(_capacityStorage().points[well][lowers], pump, lowers);
    }

    /**
     * @notice The LP supply after the converts that a point stores.
     * @dev While the Pump follows the price to the point, it also follows the LP supply, only faster. What it has
     * not followed of it in that time is the liquidity of others, who a convert must not pay for. After a convert
     * that was hidden, the Pump follows neither, so all of the change still counts.
     */
    function _lpAfterConverts(
        Point storage point,
        PumpState memory pump,
        bool lowers
    ) private view returns (uint256) {
        (uint256 lpAfter, uint256 start) = (point.lpAfter, point.supply);
        if (pump.price == UNKNOWN || point.pumpPrice == UNKNOWN) return lpAfter;
        uint256 followed = Math.mulDiv(
            _increase(point.pumpPrice, pump.price, lowers) * LP_SPEED_PER_PRICE,
            start,
            1e18
        );
        if (lpAfter > start) {
            return Math.min(lpAfter, pump.supply + _sub(lpAfter - start, followed));
        }
        return Math.max(lpAfter, _sub(pump.supply, _sub(start - lpAfter, followed)));
    }

    /**
     * @notice The capacity that earlier converts used and that did not return.
     * @return used All 0 if nothing is used.
     * @return pump The Well at its capped reserves. Its supply is 0 if it was not needed, or has no price.
     */
    function _used(
        address well,
        bool lowers
    ) private view returns (Used memory used, PumpState memory pump) {
        Point memory point = _capacityStorage().points[well][lowers];
        uint256 elapsed = block.timestamp - point.timestamp;
        if (point.supply == 0 || elapsed > MAX_AGE) return (used, pump);
        pump = _pumpState(well);
        if (pump.supply == 0) return (used, pump);

        used.total = Math.mulDiv(point.total, pump.supply, point.supply);
        _return(used, point, pump, lowers, elapsed * SPEED);

        uint256 most = Math.min(used.distance, used.total);
        int256 more = (int256(point.overallMore) * int256(pump.supply)) /
            int256(uint256(point.supply));
        used.ofWell = more > 0 ? _sub(most, uint256(more)) : most;
        used.ofOverall = more < 0 ? _sub(most, uint256(-more)) : most;
    }

    /**
     * @notice Sets the distance and price of `used` to what they are now, and lowers its total.
     * @param returned How far in price a point moves back in the time since the last convert.
     * @dev The point moves back in price. The Beans are the same share of the distance as the price is. That is
     * never less than the Beans on the curve, except for a few percent in a ConstantProduct2 Well: between
     * the capped reserves and peg, a Bean changes the price most at the capped reserves.
     */
    function _return(
        Used memory used,
        Point memory point,
        PumpState memory pump,
        bool lowers,
        uint256 returned
    ) private pure {
        uint256 beans = pump.reserves[pump.beanIndex];
        // A stored point always leaves at least 1 Bean. Keep that floor when scaling down, so
        // `!lowers` never yields `distance == beans` (which would zero the Bean reserve in `_moveTo`).
        uint256 pointBeans = Math.max(Math.mulDiv(point.beans, pump.supply, point.supply), 1);
        uint256 distance = lowers ? _sub(pointBeans, beans) : _sub(beans, pointBeans);
        (used.distance, used.price) = (distance, point.price);

        // Without a price, the point stays for {MAX_AGE}, or until the capped reserves get there.
        if (point.price == UNKNOWN || point.pumpPrice == UNKNOWN || pump.price == UNKNOWN) return;
        uint256 back = _sub(returned, _increase(point.pumpPrice, pump.price, lowers));
        if (back == 0) return;
        uint256 priceDistance = _increase(pump.price, point.price, lowers);
        if (back >= priceDistance) {
            (used.distance, used.price) = (0, pump.price);
            used.total = _sub(used.total, distance);
            used.returned = back - priceDistance;
            return;
        }
        used.price += lowers ? -int256(back) : int256(back);
        used.distance = Math.mulDiv(distance, priceDistance - back, priceDistance);
        used.total = _sub(used.total, distance - used.distance);
    }

    /**
     * @notice The total that is left if the capped reserves are at the point, or past it.
     * @dev The Beans that `used.returned` is worth there. Moves the Well by no more than a factor of 2, as its
     * functions can fail far off balance.
     */
    function _totalLeft(
        Used memory used,
        PumpState memory pump,
        bool adding
    ) private view returns (uint256) {
        if (pump.price == UNKNOWN) return used.total;
        uint256 otherIndex = pump.beanIndex == 0 ? 1 : 0;
        (uint256 beans, uint256 other) = (pump.reserves[pump.beanIndex], pump.reserves[otherIndex]);
        uint256 amount = Math.min(used.total, adding ? beans : beans / 2);
        if (amount == 0) return 0;
        _moveTo(pump, beans, amount, adding);
        int256 price = _price(pump);
        (pump.reserves[pump.beanIndex], pump.reserves[otherIndex]) = (beans, other);
        if (price == UNKNOWN) return used.total;
        uint256 distance = _increase(pump.price, price, adding);
        if (distance == 0) return used.total;
        return _sub(used.total, Math.mulDiv(amount, used.returned, distance));
    }

    /// @notice How far the price goes from `start` to `end` in one direction. 0 if it goes the other way.
    function _increase(int256 start, int256 end, bool lowers) private pure returns (uint256) {
        int256 change = lowers ? end - start : start - end;
        return change > 0 ? uint256(change) : 0;
    }

    /**
     * @dev Returns a supply of 0 if the Well has no price. Only the Wells of the convert need one, see {_move}:
     * a failure of another Well's Pump must not stop it.
     */
    function _pumpState(address well) private view returns (PumpState memory pump) {
        Call memory p = IWell(well).pumps()[0];
        try ICappedReservesPump(p.target).readCappedReserves(well, p.data) returns (
            uint256[] memory reserves
        ) {
            pump.reserves = reserves;
        } catch {
            return pump;
        }
        if (pump.reserves.length != 2 || pump.reserves[0] == 0 || pump.reserves[1] == 0)
            return pump;

        pump.wellFunction = IWell(well).wellFunction();
        pump.beanIndex = LibWell.getBeanIndexFromWell(well);
        try
            IBeanstalkWellFunction(pump.wellFunction.target).calcLpTokenSupply(
                pump.reserves,
                pump.wellFunction.data
            )
        returns (uint256 supply) {
            pump.price = _price(pump);
            pump.supply = supply;
        } catch {}
    }

    /**
     * @notice Moves the Well to `amount` Beans more or less than `beans`, at the same LP supply. Returns its
     * other reserve there.
     */
    function _moveTo(
        PumpState memory pump,
        uint256 beans,
        uint256 amount,
        bool adding
    ) private view returns (uint256 other) {
        uint256 otherIndex = pump.beanIndex == 0 ? 1 : 0;
        pump.reserves[pump.beanIndex] = adding ? beans + amount : Math.max(_sub(beans, amount), 1);
        other = Math.max(
            IBeanstalkWellFunction(pump.wellFunction.target).calcReserve(
                pump.reserves,
                otherIndex,
                pump.supply,
                pump.wellFunction.data
            ),
            1
        );
        pump.reserves[otherIndex] = other;
    }

    function _price(PumpState memory pump) private view returns (int256) {
        try
            IBeanstalkWellFunction(pump.wellFunction.target).calcRate(
                pump.reserves,
                pump.beanIndex,
                pump.beanIndex == 0 ? 1 : 0,
                pump.wellFunction.data
            )
        returns (uint256 rate) {
            return rate == 0 ? UNKNOWN : PRBMathSD59x18.ln(int256(rate));
        } catch {
            return UNKNOWN;
        }
    }

    /// @dev An LP supply above this does not happen, with 5 quadrillion LP. It must not stop a convert either.
    function _toUint112(uint256 a) private pure returns (uint112) {
        return uint112(Math.min(a, type(uint112).max));
    }

    function _abs(int256 a) private pure returns (uint256) {
        return uint256(a < 0 ? -a : a);
    }

    function _sub(uint256 a, uint256 b) private pure returns (uint256) {
        return a > b ? a - b : 0;
    }

    function _capacityStorage() private pure returns (CapacityStorage storage s) {
        bytes32 position = CAPACITY_POSITION;
        assembly {
            s.slot := position
        }
    }
}
