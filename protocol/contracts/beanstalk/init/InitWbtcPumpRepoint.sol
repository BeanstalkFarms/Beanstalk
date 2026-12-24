/*
 SPDX-License-Identifier: MIT
*/

pragma solidity ^0.8.20;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IWell, Call, IERC20} from "contracts/interfaces/basin/IWell.sol";
import {LibWellUpgrade} from "contracts/libraries/Basin/LibWellUpgrade.sol";
import {AppStorage} from "contracts/beanstalk/storage/AppStorage.sol";

interface ILastCappedReservesPump {
    function readLastCappedReserves(
        address well,
        bytes memory data
    ) external view returns (uint256[] memory);

    function readInstantaneousReserves(
        address well,
        bytes memory data
    ) external view returns (uint256[] memory);
}

/**
 * @title InitWbtcPumpRepoint
 * @notice Moves the BEAN:WBTC Well from MultiFlowPump 0xBA150002660BbCA20675D1C1535Cd76C98A95b13 to
 * the patched MultiFlowPump that the Stable2 Wells use.
 *
 * The Well is nearly empty. On so few units the old Pump can round a capped reserve down to 0 and
 * store it. Its next update then starts again from the Well's reserves, without a limit.
 * The patched Pump does not store reserves that it could not continue from, and so never a
 * 0.
 *
 * The init bores an implementation from the Aquifer that differs from the current one only in the
 * address of its Pump, upgrades the Well to it, starts the new Pump, and deletes the Well's minting
 * oracle snapshot, which holds cumulative reserves of the old Pump. The next Sunrise initializes
 * the oracle again. Reserves, LP tokens and balances stay as they are.
 *
 * The new Pump starts, uncapped, at the reserves that the Well has when the cut executes. The
 * bounds limit the price and the depth it can start at. They are arguments, so they are part of the
 * calldata that the Safe signs. If the Well is outside them, the cut reverts and changes nothing.
 *
 * The new Pump must be the one of BEAN:USDC. Its code alone does not show that: a constructor can
 * write reserves to a Pump before it returns the same code.
 *
 * If a reserve is 0, the Well has no price, and the new Pump starts once the Well has liquidity, as
 * that of any new Well does. The cut accepts this only if `minBeanReserve` is 0.
 * @dev Delegatecalled by the Diamond through `diamondCut`.
 */
contract InitWbtcPumpRepoint {
    address internal constant OLD_PUMP = 0xBA150002660BbCA20675D1C1535Cd76C98A95b13;
    address internal constant BEAN_WBTC = 0xBea00DDe4b34ACDcB1a30442bD2B39CA8Be1b09c;
    address internal constant BEAN_USDC = 0xBea00ee04D8289aEd04f92EA122a96dC76A91bd7;
    address internal constant BEAN = 0xBEA0005B8599265D41256905A9B3073D397812E4;
    uint256 internal constant WBTC_UNIT = 1e8;

    /**
     * @notice What the Well's reserves must satisfy when the cut executes. All four are inclusive.
     * @param minRate, maxRate BEAN per WBTC, with 6 decimals: the Bean reserve times 1e8, divided
     * by the WBTC reserve.
     * @param minBeanReserve, maxBeanReserve the Bean reserve, with 6 decimals.
     */
    struct Bounds {
        uint256 minRate;
        uint256 maxRate;
        uint256 minBeanReserve;
        uint256 maxBeanReserve;
    }

    AppStorage internal s;

    event WbtcWellPumpChanged(address implementation, address pump);

    /**
     * @notice Moves the Well to `newPump`, the Pump of BEAN:USDC.
     */
    function init(address newPump, Bounds calldata bounds) external {
        require(
            newPump != OLD_PUMP && newPump == IWell(BEAN_USDC).pumps()[0].target,
            "InitWbtcPumpRepoint: bad pump"
        );
        Call[] memory pumps = IWell(BEAN_WBTC).pumps();
        require(
            pumps.length == 1 && pumps[0].target == OLD_PUMP,
            "InitWbtcPumpRepoint: unexpected pump"
        );
        IERC20[] memory tokens = IWell(BEAN_WBTC).tokens();
        require(address(tokens[0]) == BEAN, "InitWbtcPumpRepoint: Bean is not token 0");

        bool hasPrice = _checkReserves("", IWell(BEAN_WBTC).getReserves(), bounds);

        pumps[0].target = newPump;
        address implementation = LibWellUpgrade.upgrade(
            BEAN_WBTC,
            tokens,
            IWell(BEAN_WBTC).wellFunction(),
            pumps
        );
        _pumpChanged(implementation, newPump);

        if (!hasPrice) return;
        // Start the new Pump. Every removal of liquidity updates it first. This one removes
        // nothing.
        IWell(BEAN_WBTC).removeLiquidity(0, new uint256[](2), address(this), block.timestamp);
        // The Well ignores a Pump that reverts, so check both the last capped and instantaneous
        // (EMA) reserves that the new Pump reports.
        try
            ILastCappedReservesPump(newPump).readLastCappedReserves(BEAN_WBTC, pumps[0].data)
        returns (uint256[] memory started) {
            require(
                _checkReserves("the new Pump's ", started, bounds),
                "InitWbtcPumpRepoint: the pump stored a 0"
            );
        } catch {
            revert("InitWbtcPumpRepoint: pump not initialized");
        }
        try
            ILastCappedReservesPump(newPump).readInstantaneousReserves(BEAN_WBTC, pumps[0].data)
        returns (uint256[] memory average) {
            _checkAverageReserves(average, bounds);
        } catch {
            revert("InitWbtcPumpRepoint: pump not initialized");
        }
    }

    /**
     * @notice Undoes {init}: upgrades the Well to the given implementation, which must differ from
     * the current one only in that it uses the old Pump. That is the implementation from before
     * {init}.
     * @dev The old Pump still has what it stored before {init}, and follows the Well from there
     * within its limits.
     */
    function rollback(address implementation) external {
        Call[] memory pumps = IWell(BEAN_WBTC).pumps();
        require(
            pumps.length == 1 && pumps[0].target != OLD_PUMP,
            "InitWbtcPumpRepoint: the Well uses the old Pump"
        );
        pumps[0].target = OLD_PUMP;
        LibWellUpgrade.upgradeTo(
            BEAN_WBTC,
            implementation,
            IWell(BEAN_WBTC).tokens(),
            IWell(BEAN_WBTC).wellFunction(),
            pumps
        );
        _pumpChanged(implementation, OLD_PUMP);
    }

    /// @dev The minting oracle snapshot was recorded with the other Pump.
    function _pumpChanged(address implementation, address pump) internal {
        delete s.sys.wellOracleSnapshots[BEAN_WBTC];
        emit WbtcWellPumpChanged(implementation, pump);
    }

    /**
     * @dev Reverts unless the Bean reserve and the rate are inside the bounds.
     * @param whose For the error.
     * @return hasPrice false if a reserve is 0. There is then no rate to check.
     */
    function _checkReserves(
        string memory whose,
        uint256[] memory reserves,
        Bounds memory bounds
    ) internal pure returns (bool hasPrice) {
        _checkBounds(
            string.concat(whose, "Bean reserve "),
            reserves[0],
            bounds.minBeanReserve,
            bounds.maxBeanReserve
        );
        if (reserves[0] == 0 || reserves[1] == 0) {
            require(
                bounds.minBeanReserve == 0,
                "InitWbtcPumpRepoint: no price, as a reserve is 0, re-prepare"
            );
            return false;
        }
        _checkBounds(
            string.concat(whose, "rate "),
            (reserves[0] * WBTC_UNIT) / reserves[1],
            bounds.minRate,
            bounds.maxRate
        );
        return true;
    }

    /**
     * @dev Reverts unless the Pump's instantaneous (EMA) reserves are consistent with `bounds`.
     * MultiFlowPump stores EMA reserves in log2 fixed-point, so a round trip from an integer reserve
     * can return `reserve - 1`. Each reported reserve `r` therefore represents the interval
     * `[r, r + 1]`, and we require that interval (and the resulting rate interval) to intersect
     * `bounds`. Exact bounds and small reserves remain accepted while materially stale or poisoned
     * averages revert.
     */
    function _checkAverageReserves(
        uint256[] memory average,
        Bounds memory bounds
    ) internal pure {
        require(
            average.length == 2 && average[0] > 0 && average[1] > 0,
            "InitWbtcPumpRepoint: the pump average has a 0"
        );
        if (average[0] + 1 < bounds.minBeanReserve || average[0] > bounds.maxBeanReserve) {
            _revertBounds(
                "the new Pump's average Bean reserve ",
                average[0],
                bounds.minBeanReserve,
                bounds.maxBeanReserve
            );
        }
        uint256 low = average[0] > bounds.minBeanReserve ? average[0] : bounds.minBeanReserve;
        uint256 high = average[0] + 1 < bounds.maxBeanReserve
            ? average[0] + 1
            : bounds.maxBeanReserve;
        uint256 rateLow = (low * WBTC_UNIT) / (average[1] + 1);
        uint256 rateHigh = (high * WBTC_UNIT) / average[1];
        if (rateHigh < bounds.minRate || rateLow > bounds.maxRate) {
            _revertBounds(
                "the new Pump's average rate ",
                (average[0] * WBTC_UNIT) / average[1],
                bounds.minRate,
                bounds.maxRate
            );
        }
    }

    function _checkBounds(
        string memory what,
        uint256 value,
        uint256 min,
        uint256 max
    ) private pure {
        if (value >= min && value <= max) return;
        _revertBounds(what, value, min, max);
    }

    function _revertBounds(
        string memory what,
        uint256 value,
        uint256 min,
        uint256 max
    ) private pure {
        revert(
            string.concat(
                "InitWbtcPumpRepoint: ",
                what,
                Strings.toString(value),
                " outside bounds [",
                Strings.toString(min),
                ", ",
                Strings.toString(max),
                "], re-prepare"
            )
        );
    }
}
