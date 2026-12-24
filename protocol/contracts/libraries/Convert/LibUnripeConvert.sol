// SPDX-License-Identifier: MIT

pragma solidity ^0.8.20;

import {IBean} from "contracts/interfaces/IBean.sol";
import {Call, IWell} from "contracts/interfaces/basin/IWell.sol";
import {IWellFunction} from "contracts/interfaces/basin/IWellFunction.sol";
import {ICappedReservesPump} from "contracts/interfaces/basin/pumps/ICappedReservesPump.sol";
import {IInstantaneousPump} from "contracts/interfaces/basin/pumps/IInstantaneousPump.sol";
import {LibWellConvert} from "./LibWellConvert.sol";
import {LibUnripe} from "../LibUnripe.sol";
import {LibConvertData} from "./LibConvertData.sol";
import {LibRedundantMath256} from "contracts/libraries/LibRedundantMath256.sol";
import {LibBarnRaise} from "contracts/libraries/LibBarnRaise.sol";
import {LibWell} from "contracts/libraries/Well/LibWell.sol";
import {LibDeltaB} from "contracts/libraries/Oracle/LibDeltaB.sol";
import {LibAppStorage, AppStorage} from "contracts/libraries/LibAppStorage.sol";
import {C} from "contracts/C.sol";

/**
 * @title LibUnripeConvert
 * @author Publius
 * @notice Converts between Unripe Beans and Unripe LP through the Barn Raise Well.
 * @dev Both directions are pro rata on both sides. The Unripe burned is the input's share of
 * its own token's backing (rounded up), and the Unripe minted is the output's share of the
 * other token's backing (rounded down). A convert therefore never changes the backing per
 * token of either Unripe token, so it cannot move value from other holders to the converter.
 *
 * Earlier versions scaled the output by `percentBeansRecapped / percentLPRecapped` (or its
 * inverse). Those percentages measure different things and are not equal, so the scaling
 * minted claims on more backing than the convert added, diluting the output token's holders.
 *
 * Pro rata pricing leaves one way to take value. The convert trades the converter's
 * underlying through the Well, and what it loses to slippage, or to a Well price moved
 * against it, stays in the Well until someone trades the price back. A converter who does
 * that itself turns that part of its Unripe backing into Ripe tokens at full value instead
 * of at the Chop rate, and leaves less behind for the holders who stay than Chopping would.
 *
 * One check bounds it, and it never closes converts for a time. The convert must receive at
 * least `1 - MAX_CONVERT_LOSS` of the fair value of what it trades, priced at the margin at
 * each of three sets of reserves, all read before the convert touches the Well:
 *
 * 1. The Well's current reserves. This bounds the convert's own slippage, which is what a
 *    back-run takes, and caps one convert at roughly 2% of the Well's LP.
 * 2. The capped reserves its Pump reports. These follow the Well by at most the Pump's rate
 *    cap for each second that has passed, and are what the Convert Capacity check uses.
 * 3. The instantaneous reserves its Pump reports: a moving average of the capped reserves,
 *    and the reserves `LibWellBdv` values the Well's LP at.
 *
 * Nothing done to the Well can change what the Pump reports in the same second. Every Well
 * function that changes the reserves updates the Pump first, with the reserves from before
 * the change, and for the rest of that second the Pump reports what it stored then without
 * looking at the Well. Before the first change in a second it reports what that update would
 * store. So a price moved against the convert earlier in the transaction fails 2 and 3,
 * wherever the Well is left afterwards. To pass them at a price that is not the market's,
 * that price has to be held in the Well, open to anyone to trade against, until first the
 * capped reserves and then their average have followed it.
 *
 * A trade that leaves the price alone, such as a small swap or a `sync`, does not affect
 * the check, so it cannot be used to keep converts closed.
 */
library LibUnripeConvert {
    using LibConvertData for bytes;
    using LibRedundantMath256 for uint256;

    /// @notice The most an Unripe Well convert may receive below the fair value of what it
    /// trades, as a fraction (1e18 = 100%), at each of the three prices it is checked
    /// against. It limits how much a converter can take back from the Well, and caps one
    /// convert at roughly 2% of the Well's LP.
    uint256 internal constant MAX_CONVERT_LOSS = 0.01e18;

    uint256 private constant PRECISION = 1e18;
    uint256 private constant BEAN_UNIT = 1e6;

    function convertLPToBeans(
        bytes memory convertData
    ) internal returns (address tokenOut, address tokenIn, uint256 amountOut, uint256 amountIn) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        tokenOut = s.sys.tokens.urBean;
        tokenIn = s.sys.tokens.urLp;
        (uint256 lp, uint256 minBeans) = convertData.basicConvert();
        (amountOut, amountIn) = _convert(tokenIn, tokenOut, lp, minBeans, true);
    }

    function convertBeansToLP(
        bytes memory convertData
    ) internal returns (address tokenOut, address tokenIn, uint256 amountOut, uint256 amountIn) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        tokenIn = s.sys.tokens.urBean;
        tokenOut = s.sys.tokens.urLp;
        (uint256 beans, uint256 minLP) = convertData.basicConvert();
        (amountOut, amountIn) = _convert(tokenIn, tokenOut, beans, minLP, false);
    }

    /**
     * @dev Trades `amountIn` Unripe's share of underlying through the Barn Raise Well towards
     * peg, burns the Unripe that the underlying used backs, and mints the Unripe that the
     * underlying received backs.
     * @param lpToBeans true to remove LP for Beans, false to add Beans for LP.
     */
    function _convert(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        bool lpToBeans
    ) private returns (uint256 amountOut, uint256 amountInUsed) {
        uint256 inSupply = IBean(tokenIn).totalSupply();
        uint256 underlyingIn = LibUnripe.unripeToUnderlying(tokenIn, amountIn, inSupply);
        // Rounded up so that `minAmountOut` Unripe is never short of the underlying it needs.
        uint256 minUnderlyingOut = _unripeToUnderlyingUp(tokenOut, minAmountOut);

        address well = LibBarnRaise.getBarnRaiseWell();
        // Read before the convert touches the Well.
        (uint256 lpPerBean, bool priced) = _fairLpPerBean(well, lpToBeans);
        require(priced, "Convert: Barn Raise Well price unavailable");
        (uint256 outUnderlying, uint256 inUnderlying) = lpToBeans
            ? LibWellConvert._wellRemoveLiquidityTowardsPeg(underlyingIn, minUnderlyingOut, well)
            : LibWellConvert._wellAddLiquidityTowardsPeg(underlyingIn, minUnderlyingOut, well);
        require(
            _isFair(lpToBeans, inUnderlying, outUnderlying, lpPerBean),
            "Convert: Unripe convert below fair value"
        );

        // Burn rounds up and mint rounds down, so rounding never favours the converter.
        amountInUsed = _underlyingToUnripeUp(tokenIn, inUnderlying);
        LibUnripe.removeUnderlying(tokenIn, inUnderlying);
        IBean(tokenIn).burn(amountInUsed);

        amountOut = LibUnripe.underlyingToUnripe(tokenOut, outUnderlying);
        require(amountOut >= minAmountOut, "Convert: Unripe output below minimum");
        LibUnripe.addUnderlying(tokenOut, outUnderlying);
        IBean(tokenOut).mint(address(this), amountOut);
    }

    /// @notice The most urBEAN that can be converted to urLP now: up to peg, and no more than
    /// passes the fair value check. 0 while the Well's price is further below the Pump's
    /// than the check allows, or cannot be read, while the capped reserves are not above
    /// peg, when the Convert Capacity check would refuse the convert, and when less than
    /// about one Bean is left to trade.
    function beansToPeg() internal view returns (uint256 beans) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        address well = LibBarnRaise.getBarnRaiseWell();
        if (LibDeltaB.cappedReservesDeltaB(well) <= 0) return 0;
        beans = _maxFairUnripeIn(
            well,
            s.sys.tokens.urBean,
            LibWellConvert.beansToPeg(well),
            false
        );
    }

    /// @notice The most urLP that can be converted to urBEAN now: up to peg, and no more than
    /// passes the fair value check. 0 while the Well's price is further above the Pump's
    /// than the check allows, or cannot be read, while the capped reserves are not below
    /// peg, when the Convert Capacity check would refuse the convert, and when less than
    /// about one Bean's worth is left to trade.
    function lpToPeg() internal view returns (uint256 lp) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        address well = LibBarnRaise.getBarnRaiseWell();
        if (LibDeltaB.cappedReservesDeltaB(well) >= 0) return 0;
        lp = _maxFairUnripeIn(well, s.sys.tokens.urLp, LibWellConvert.lpToPeg(well), true);
    }

    //////////////////////// FAIR VALUE ////////////////////////

    /**
     * @dev The rate, in LP per Bean, that an Unripe Well convert's fair value is measured at:
     * the most demanding of the marginal rates at the Well's current reserves, at its Pump's
     * capped reserves and at its Pump's instantaneous reserves. `priced` is false if any of
     * the three cannot be read, and then no convert passes.
     */
    function _fairLpPerBean(
        address well,
        bool lpToBeans
    ) private view returns (uint256 lpPerBean, bool priced) {
        return
            _strictestLpPerBean(
                well,
                IWell(well).pumps()[0],
                LibWell.getBeanIndexFromWell(well),
                lpToBeans
            );
    }

    /**
     * @dev See {_fairLpPerBean}. LP removed for Beans is worth the most Beans at the lowest
     * rate, and Beans added for LP are worth the most LP at the highest, so that is the rate
     * returned. The Well's first Pump is used for both readings, as `LibDeltaB` and
     * `LibWellBdv` do.
     *
     * The marginal rate depends only on the ratio of the reserves, so it does not matter
     * that the Pump's reserves can differ from the Well's in size, as they do while the Pump
     * is following a change in LP supply.
     */
    function _strictestLpPerBean(
        address well,
        Call memory pump,
        uint256 beanIndex,
        bool lpToBeans
    ) internal view returns (uint256 lpPerBean, bool priced) {
        Call memory wellFunction = IWell(well).wellFunction();
        uint256[] memory reserves = IWell(well).getReserves();
        uint256 n = reserves.length;
        (lpPerBean, priced) = _lpPerBean(reserves, n, beanIndex, wellFunction);
        if (!priced) return (0, false);

        try ICappedReservesPump(pump.target).readCappedReserves(well, pump.data) returns (
            uint256[] memory cappedReserves
        ) {
            reserves = cappedReserves;
        } catch {
            return (0, false);
        }
        uint256 rate;
        (rate, priced) = _lpPerBean(reserves, n, beanIndex, wellFunction);
        if (!priced) return (0, false);
        lpPerBean = _stricter(lpToBeans, lpPerBean, rate);

        try
            IInstantaneousPump(pump.target).readInstantaneousReserves(well, pump.data)
        returns (uint256[] memory instantaneousReserves) {
            reserves = instantaneousReserves;
        } catch {
            return (0, false);
        }
        (rate, priced) = _lpPerBean(reserves, n, beanIndex, wellFunction);
        if (!priced) return (0, false);
        lpPerBean = _stricter(lpToBeans, lpPerBean, rate);
    }

    /**
     * @dev The LP minted for the last Bean added at `reserves`, as `LibWellBdv` measures it.
     * Fails closed, as `LibDeltaB` does: `ok` is false for reserves of the wrong length or
     * with less than the minimum Bean balance, and for a Well function that reverts or
     * returns no rate. Changes `reserves`.
     */
    function _lpPerBean(
        uint256[] memory reserves,
        uint256 n,
        uint256 beanIndex,
        Call memory wellFunction
    ) private view returns (uint256 lpPerBean, bool ok) {
        if (reserves.length != n || reserves[beanIndex] < C.WELL_MINIMUM_BEAN_BALANCE) {
            return (0, false);
        }
        uint256 supply;
        try
            IWellFunction(wellFunction.target).calcLpTokenSupply(reserves, wellFunction.data)
        returns (uint256 lpTokenSupply) {
            supply = lpTokenSupply;
        } catch {
            return (0, false);
        }
        reserves[beanIndex] = reserves[beanIndex] - BEAN_UNIT;
        try
            IWellFunction(wellFunction.target).calcLpTokenSupply(reserves, wellFunction.data)
        returns (uint256 lpTokenSupply) {
            if (lpTokenSupply >= supply) return (0, false);
            lpPerBean = supply - lpTokenSupply;
        } catch {
            return (0, false);
        }
        ok = true;
    }

    function _stricter(bool lpToBeans, uint256 a, uint256 b) private pure returns (uint256) {
        if (lpToBeans) return a < b ? a : b;
        return a > b ? a : b;
    }

    /**
     * @dev Whether `outUnderlying` for `inUnderlying` is at least `1 - MAX_CONVERT_LOSS` of the
     * fair amount at `lpPerBean`: Beans for LP removed, or LP for Beans added. A rate of 0
     * cannot price either side, so nothing passes.
     *
     * The fair amount is `inUnderlying * BEAN_UNIT / lpPerBean` Beans, or
     * `inUnderlying * lpPerBean / BEAN_UNIT` LP. The two sides are compared as products,
     * without dividing. Rounding the fair amount down to a whole unit first would pass a
     * trade of a few units at any price: one that is owed 1.99 units and receives 1.
     * Compared exactly, a trade that receives nothing never passes, and a trade so small
     * that rounding alone costs it more than `MAX_CONVERT_LOSS` is refused.
     */
    function _isFair(
        bool lpToBeans,
        uint256 inUnderlying,
        uint256 outUnderlying,
        uint256 lpPerBean
    ) internal pure returns (bool) {
        if (lpPerBean == 0) return false;
        (uint256 received, uint256 fair) = lpToBeans
            ? (outUnderlying.mul(lpPerBean), inUnderlying.mul(BEAN_UNIT))
            : (outUnderlying.mul(BEAN_UNIT), inUnderlying.mul(lpPerBean));
        return received.mul(PRECISION) >= fair.mul(PRECISION - MAX_CONVERT_LOSS);
    }

    /**
     * @dev The most of `unripeToken`, backed by no more than `maxUnderlying`, that a convert
     * could trade now and pass the fair value check, found by bisection to within one part
     * per million. 0 if a trade worth about one Bean does not pass, or if less than that is
     * left to trade.
     *
     * About one Bean is the least this reports. A smaller trade can lose more than the
     * check allows to rounding alone, or be too small to deposit, so a convert of it could
     * revert. Reporting 0 there keeps the promise below: what this returns, converts.
     *
     * No more is reported than the token's own backing can supply. The rest of its backing
     * is protected and a convert cannot spend it.
     *
     * Each amount is priced as the convert prices it: on the Well's quote for the underlying
     * that amount of Unripe is backed by. A convert of the result therefore passes for as
     * long as the Well and its Pump stay as they are. Bisecting on the underlying instead
     * would leave the two a unit of rounding apart, which decides when little is left
     * inside the bound. The Well's average rate worsens as the amount grows, so smaller
     * amounts pass as well, give or take that unit.
     *
     * The result is the Unripe the convert would burn: the least that is backed by the same
     * underlying. A convert of it trades that underlying and uses all of it.
     */
    function _maxFairUnripeIn(
        address well,
        address unripeToken,
        uint256 maxUnderlying,
        bool lpToBeans
    ) private view returns (uint256) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        uint256 local = s.sys.silo.unripeSettings[unripeToken].balanceOfUnderlying;
        if (maxUnderlying > local) maxUnderlying = local;
        uint256 fails = LibUnripe.underlyingToUnripe(unripeToken, maxUnderlying);
        (uint256 lpPerBean, bool priced) = _fairLpPerBean(well, lpToBeans);
        if (!priced) return 0;
        // A trade worth about one Bean: the least reported. If it does not pass, the only
        // amounts that would are those too small to price, so nothing is convertible.
        uint256 passes = LibUnripe.underlyingToUnripe(
            unripeToken,
            lpToBeans ? lpPerBean : BEAN_UNIT
        );
        if (passes == 0 || fails < passes) return 0;
        if (_unripeIsFair(well, unripeToken, fails, lpToBeans, lpPerBean)) {
            return _unripeUsed(unripeToken, fails);
        }
        if (passes == fails) return 0;
        if (!_unripeIsFair(well, unripeToken, passes, lpToBeans, lpPerBean)) return 0;
        while (fails - passes > 1 && (fails - passes).mul(1e6) > fails) {
            uint256 mid = (passes + fails) / 2;
            if (_unripeIsFair(well, unripeToken, mid, lpToBeans, lpPerBean)) passes = mid;
            else fails = mid;
        }
        return _unripeUsed(unripeToken, passes);
    }

    /// @dev The Unripe a convert of `unripe` burns: what backs the underlying it trades,
    /// rounded up as the convert rounds it. No more than `unripe`, and backed by the same
    /// underlying, so a convert of the result trades exactly what a convert of `unripe` does.
    function _unripeUsed(address unripeToken, uint256 unripe) private view returns (uint256) {
        return
            _underlyingToUnripeUp(
                unripeToken,
                LibUnripe.unripeToUnderlying(
                    unripeToken,
                    unripe,
                    IBean(unripeToken).totalSupply()
                )
            );
    }

    /// @dev Whether a convert of `unripe` of `unripeToken` would pass the fair value check
    /// at `lpPerBean`, going by the Well's quote for the underlying it would trade.
    function _unripeIsFair(
        address well,
        address unripeToken,
        uint256 unripe,
        bool lpToBeans,
        uint256 lpPerBean
    ) private view returns (bool) {
        uint256 amountIn = LibUnripe.unripeToUnderlying(
            unripeToken,
            unripe,
            IBean(unripeToken).totalSupply()
        );
        if (amountIn == 0) return false;
        uint256 out = lpToBeans
            ? LibWellConvert.getBeanAmountOut(well, amountIn)
            : LibWellConvert.getLPAmountOut(well, amountIn);
        return _isFair(lpToBeans, amountIn, out, lpPerBean);
    }

    function getLPAmountOut(uint256 amountIn) internal view returns (uint256 lp) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        uint256 beans = LibUnripe.unripeToUnderlying(
            s.sys.tokens.urBean,
            amountIn,
            IBean(s.sys.tokens.urBean).totalSupply()
        );
        lp = LibWellConvert.getLPAmountOut(LibBarnRaise.getBarnRaiseWell(), beans);
        lp = LibUnripe.underlyingToUnripe(s.sys.tokens.urLp, lp);
    }

    function getBeanAmountOut(uint256 amountIn) internal view returns (uint256 bean) {
        AppStorage storage s = LibAppStorage.diamondStorage();
        uint256 lp = LibUnripe.unripeToUnderlying(
            s.sys.tokens.urLp,
            amountIn,
            IBean(s.sys.tokens.urLp).totalSupply()
        );
        bean = LibWellConvert.getBeanAmountOut(LibBarnRaise.getBarnRaiseWell(), lp);
        bean = LibUnripe.underlyingToUnripe(s.sys.tokens.urBean, bean);
    }

    function _underlyingToUnripeUp(
        address unripeToken,
        uint256 underlying
    ) private view returns (uint256) {
        uint256 total = LibUnripe.getTotalUnderlying(unripeToken);
        uint256 product = IBean(unripeToken).totalSupply().mul(underlying);
        return product == 0 ? 0 : (product - 1) / total + 1;
    }

    function _unripeToUnderlyingUp(
        address unripeToken,
        uint256 unripe
    ) private view returns (uint256) {
        uint256 supply = IBean(unripeToken).totalSupply();
        uint256 product = LibUnripe.getTotalUnderlying(unripeToken).mul(unripe);
        return product == 0 ? 0 : (product - 1) / supply + 1;
    }
}
