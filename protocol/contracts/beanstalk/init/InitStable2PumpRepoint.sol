/*
 SPDX-License-Identifier: MIT
*/

pragma solidity ^0.8.20;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {IAquifer} from "contracts/interfaces/basin/IAquifer.sol";
import {IWell, Call, IERC20} from "contracts/interfaces/basin/IWell.sol";
import {IWellUpgradeable} from "contracts/interfaces/basin/IWellUpgradeable.sol";
import {IMultiFlowPumpWellFunction} from "contracts/interfaces/basin/pumps/IMultiFlowPumpWellFunction.sol";
import {LibWellDeployer} from "contracts/libraries/Basin/LibWellDeployer.sol";
import {AppStorage} from "contracts/beanstalk/storage/AppStorage.sol";

interface ILastCappedReservesPump {
    function readLastCappedReserves(
        address well,
        bytes memory data
    ) external view returns (uint256[] memory);
}

/**
 * @title InitStable2PumpRepoint
 * @notice Moves the BEAN:USDC and BEAN:USDT Wells (Stable2) from MultiFlowPump
 * 0xBA150002660BbCA20675D1C1535Cd76C98A95b13 to a patched MultiFlowPump.
 *
 * The deployed MultiFlowPump replaces a failed Well Function call with a placeholder (`type(uint128).max` for a
 * reserve at a rate limit or an LP token supply, `type(uint256).max` for a rate, zeros for the reserves at an LP
 * token supply) and records the result. Stable2 reverts whenever the capped price leaves its lookup table and
 * stops converging at high imbalance, so the Pump can record reserves that were never observed, which the minting
 * oracle and `wellBdv` then trust. The patched Pump records
 * only reserves that the Well Function calculated: when one of the two solves at a rate limit fails it derives that
 * reserve from the curve at the same LP token supply, and when any other call fails it holds its last capped
 * reserves.
 *
 * For each Well this init:
 *   1. requires that the Well's rate (BEAN per USDC or USDT, from Stable2) and its Bean reserve are inside the
 *      bounds given as arguments, and that Stable2 can calculate the LP token supply and both rates of the
 *      Well's reserves;
 *   2. bores a new WellUpgradeable clone from the Aquifer with the same tokens, Well Function,
 *      Well Function data and Pump data, changing only the Pump address;
 *   3. upgrades the Well proxy to it (the Diamond owns both proxies);
 *   4. syncs the Well so that the new Pump is initialized with the current reserves, then makes the checks of
 *      step 1 again on the reserves the new Pump recorded and on the Well's reserves;
 *   5. deletes the Well's minting-oracle snapshot, which holds cumulative reserves from the old Pump.
 *      The next Sunrise re-initializes the oracle and the Sunrise after it reads the new Pump.
 *
 * Why step 1: the new Pump starts, uncapped, at whatever reserves the Well has when the cut executes, and it
 * cannot leave reserves that Stable2 cannot calculate from. The rate bounds fix the price it starts at. The Bean
 * reserve bounds fix the depth: without them, liquidity added just before the cut and removed just after it
 * would leave the new Pump reporting reserves the Well no longer has, at an unchanged price, until its caps let
 * it follow the Well down. With the rate bounds they bound the other reserve too.
 * The bounds are arguments, so they are part of the calldata the Safe signs. A revert of these checks changes
 * nothing: prepare the cut again at the current price and depth.
 *
 * The constant-product Wells are not affected (ConstantProduct2 has no lookup table) and are not changed.
 * The init reverts unless each Well still uses the old Pump, so it cannot run twice.
 * @dev Delegatecalled by the Diamond through `diamondCut`. `newPump` is an immutable, read from this
 * contract's code, so it is available in the Diamond's context.
 */
contract InitStable2PumpRepoint {
    address internal constant AQUIFER = 0xBA51AAAa8C2f911AE672e783707Ceb2dA6E97521;
    address internal constant U_WELL_IMPLEMENTATION = 0xBA510995783111be5301d93CCfD5dE4e3B28e50B;
    address internal constant OLD_PUMP = 0xBA150002660BbCA20675D1C1535Cd76C98A95b13;
    address internal constant STABLE2 = 0xba150052e11591D0648b17A0E608511874921CBC;
    address internal constant BEAN_USDC = 0xBea00ee04D8289aEd04f92EA122a96dC76A91bd7;
    address internal constant BEAN_USDT = 0xbEA00fF437ca7E8354B174339643B4d1814bED33;
    address internal constant BEAN = 0xBEA0005B8599265D41256905A9B3073D397812E4;
    bytes32 internal constant SALT = bytes32("stable2-pump-repoint");

    /**
     * @notice What a Well's reserves must satisfy when the cut executes. All four are inclusive.
     * @param minRate, maxRate `Stable2.calcRate(reserves, 0, 1, data)`: the BEAN received for 1 USDC or USDT at
     * the margin, with 6 decimals (1e6 = 1 BEAN per token).
     * @param minBeanReserve, maxBeanReserve the Well's Bean reserve, with 6 decimals.
     */
    struct Bounds {
        uint256 minRate;
        uint256 maxRate;
        uint256 minBeanReserve;
        uint256 maxBeanReserve;
    }

    AppStorage internal s;

    /// @notice The patched MultiFlowPump.
    address public immutable newPump;

    event Stable2WellPumpRepointed(address indexed well, address implementation, address pump);

    constructor(address _newPump) {
        require(_newPump != OLD_PUMP && _newPump.code.length > 0, "InitStable2PumpRepoint: bad pump");
        newPump = _newPump;
    }

    /**
     * @notice Repoints both Stable2 Wells. Reverts unless each Well's rate and Bean reserve are inside its
     * bounds (inclusive).
     * @dev Each `Bounds` is four words of calldata, in the order of its fields.
     */
    function init(Bounds calldata beanUsdc, Bounds calldata beanUsdt) external {
        _repoint(BEAN_USDC, "BEAN:USDC", beanUsdc);
        _repoint(BEAN_USDT, "BEAN:USDT", beanUsdt);
    }

    function _repoint(address well, string memory label, Bounds memory bounds) internal {
        Call memory wellFunction = IWell(well).wellFunction();
        Call[] memory pumps = IWell(well).pumps();
        require(wellFunction.target == STABLE2, "InitStable2PumpRepoint: not Stable2");
        require(
            pumps.length == 1 && pumps[0].target == OLD_PUMP,
            "InitStable2PumpRepoint: unexpected pump"
        );
        // The Bean reserve bounds are checked against reserve 0.
        require(
            address(IWell(well).tokens()[0]) == BEAN,
            "InitStable2PumpRepoint: Bean is not token 0"
        );

        // The reserves the new Pump will start at.
        _requireStartingReserves(label, IWell(well).getReserves(), wellFunction.data, bounds);

        address implementation = _upgrade(well, wellFunction, pumps);

        // Initialize the new Pump with the current reserves. Any LP minted for surplus tokens goes to the Diamond.
        IWell(well).sync(address(this), 0);

        // The Well updates its Pump before it syncs, and it ignores a Pump that reverts. Check what the new Pump
        // recorded, and the Well's reserves after the sync, which differ if the Well held surplus tokens.
        try ILastCappedReservesPump(newPump).readLastCappedReserves(well, pumps[0].data) returns (
            uint256[] memory started
        ) {
            _requireStartingReserves(label, started, wellFunction.data, bounds);
        } catch {
            revert(string.concat("InitStable2PumpRepoint: ", label, " pump not initialized"));
        }
        _requireStartingReserves(label, IWell(well).getReserves(), wellFunction.data, bounds);

        // The snapshot holds the old Pump's cumulative reserves; the next capture re-initializes it.
        delete s.sys.wellOracleSnapshots[well];

        emit Stable2WellPumpRepointed(well, implementation, newPump);
    }

    /**
     * @dev Bores a clone that differs from the Well's implementation only in its Pump address and upgrades the
     * Well to it. Sets `pumps[0].target` to the new Pump.
     */
    function _upgrade(
        address well,
        Call memory wellFunction,
        Call[] memory pumps
    ) internal returns (address implementation) {
        IERC20[] memory tokens = IWell(well).tokens();

        // Same immutable data as today, except for the Pump address.
        pumps[0].target = newPump;
        (bytes memory immutableData, bytes memory initData) = LibWellDeployer
            .encodeWellDeploymentData(AQUIFER, tokens, wellFunction, pumps);
        implementation = IAquifer(AQUIFER).boreWell(
            U_WELL_IMPLEMENTATION,
            immutableData,
            initData,
            SALT
        );
        IWellUpgradeable(well).upgradeTo(implementation);

        // The Well must now differ only in its Pump address.
        Call[] memory newPumps = IWell(well).pumps();
        require(
            newPumps.length == 1 &&
                newPumps[0].target == newPump &&
                keccak256(newPumps[0].data) == keccak256(pumps[0].data),
            "InitStable2PumpRepoint: pump mismatch"
        );
        require(
            keccak256(abi.encode(IWell(well).wellFunction())) == keccak256(abi.encode(wellFunction)) &&
                keccak256(abi.encode(IWell(well).tokens())) == keccak256(abi.encode(tokens)),
            "InitStable2PumpRepoint: well mismatch"
        );
    }

    /**
     * @dev Reverts unless both reserves are non-zero (the Pump does not start on a reserve of 0), Stable2 can
     * calculate from `reserves` everything the Pump calculates from its last capped reserves (the LP token supply
     * and the rate, in either direction), and the rate and the Bean reserve are inside the bounds.
     */
    function _requireStartingReserves(
        string memory label,
        uint256[] memory reserves,
        bytes memory wellFunctionData,
        Bounds memory bounds
    ) internal view {
        IMultiFlowPumpWellFunction stable2 = IMultiFlowPumpWellFunction(STABLE2);
        bool solvable = reserves.length == 2 && reserves[0] > 0 && reserves[1] > 0;
        uint256 rate;
        if (solvable) {
            try stable2.calcLpTokenSupply(reserves, wellFunctionData) returns (uint256) {} catch {
                solvable = false;
            }
        }
        if (solvable) {
            try stable2.calcRate(reserves, 0, 1, wellFunctionData) returns (uint256 _rate) {
                rate = _rate;
            } catch {
                solvable = false;
            }
        }
        if (solvable) {
            try stable2.calcRate(reserves, 1, 0, wellFunctionData) returns (uint256) {} catch {
                solvable = false;
            }
        }
        if (!solvable) {
            revert(
                string.concat(
                    "InitStable2PumpRepoint: ",
                    label,
                    " reserves not solvable by Stable2, re-prepare"
                )
            );
        }
        if (rate < bounds.minRate || rate > bounds.maxRate) {
            revert(_outside(label, " rate ", rate, bounds.minRate, bounds.maxRate));
        }
        if (reserves[0] < bounds.minBeanReserve || reserves[0] > bounds.maxBeanReserve) {
            revert(
                _outside(
                    label,
                    " Bean reserve ",
                    reserves[0],
                    bounds.minBeanReserve,
                    bounds.maxBeanReserve
                )
            );
        }
    }

    function _outside(
        string memory label,
        string memory what,
        uint256 value,
        uint256 min,
        uint256 max
    ) private pure returns (string memory) {
        return
            string.concat(
                "InitStable2PumpRepoint: ",
                label,
                what,
                Strings.toString(value),
                " outside bounds [",
                Strings.toString(min),
                ", ",
                Strings.toString(max),
                "], re-prepare"
            );
    }
}
