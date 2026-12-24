/**
 * SPDX-License-Identifier: MIT
 **/

pragma solidity ^0.8.20;

import {C} from "contracts/C.sol";
import {Invariable} from "contracts/beanstalk/Invariable.sol";
import {ReentrancyGuard} from "contracts/beanstalk/ReentrancyGuard.sol";
import {LibTractor} from "contracts/libraries/LibTractor.sol";
import {LibDiamond} from "contracts/libraries/LibDiamond.sol";
import {IFertilizer} from "contracts/interfaces/IFertilizer.sol";
import {LibBarnRaise} from "contracts/libraries/LibBarnRaise.sol";
import {LibFertilizerPrice} from "contracts/libraries/LibFertilizerPrice.sol";
import {LibFertilizer} from "contracts/libraries/LibFertilizer.sol";
import {LibTransfer} from "contracts/libraries/Token/LibTransfer.sol";
import {LibUsdOracle} from "contracts/libraries/Oracle/LibUsdOracle.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {LibRedundantMath128} from "contracts/libraries/LibRedundantMath128.sol";
import {LibRedundantMath256} from "contracts/libraries/LibRedundantMath256.sol";
import {BeanstalkERC20} from "contracts/tokens/ERC20/BeanstalkERC20.sol";
import {IWell, IERC20} from "contracts/interfaces/basin/IWell.sol";

/**
 * @author Publius
 * @title FertilizerFacet handles Minting Fertilizer and Rinsing Sprouts earned from Fertilizer.
 **/

contract FertilizerFacet is Invariable, ReentrancyGuard {
    using LibRedundantMath256 for uint256;
    using SafeCast for uint256;
    using LibRedundantMath128 for uint128;

    event SetFertilizer(uint128 id, uint128 bpf);

    uint256 private constant FERTILIZER_AMOUNT_PRECISION = 1e24;

    struct Supply {
        uint128 endBpf;
        uint256 supply;
    }

    /**
     * @notice Rinses Rinsable Sprouts earned from Fertilizer.
     * @param ids The ids of the Fertilizer to rinse.
     * @param mode The balance to transfer Beans to; see {LibTrasfer.To}
     */
    function claimFertilized(
        uint256[] calldata ids,
        LibTransfer.To mode
    ) external payable fundsSafu noSupplyChange oneOutFlow(s.sys.tokens.bean) nonReentrant {
        uint256 amount = IFertilizer(s.sys.tokens.fertilizer).beanstalkUpdate(
            LibTractor._user(),
            ids,
            s.sys.fert.bpf
        );
        s.sys.fert.fertilizedPaidIndex += amount;
        LibTransfer.sendToken(BeanstalkERC20(s.sys.tokens.bean), amount, LibTractor._user(), mode);
    }

    /**
     * @notice Purchase Fertilizer from the Barn Raise with the Barn Raise token.
     * @param tokenAmountIn Amount of tokens to buy Fertilizer with 18 decimal precision.
     * @param minFertilizerOut The minimum amount of Fertilizer to purchase. Protects against a significant Barn Raise Token/USD price decrease, and against a change of the price of the Barn Raise Well.
     * @param minLPTokensOut The minimum amount of LP tokens to receive after adding liquidity with Barn Raise tokens.
     * @dev The # of Fertilizer minted is equal to the value of the tokens paid in USD. It is less if Beanstalk
     * receives over 1% less LP than at the lowest recent price of Beans in the Barn Raise Well. See
     * {getFertilizerOut} and {LibFertilizerPrice.getFertilizerForLp}.
     */
    function mintFertilizer(
        uint256 tokenAmountIn,
        uint256 minFertilizerOut,
        uint256 minLPTokensOut
    ) external payable fundsSafu noOutFlow nonReentrant returns (uint256 fertilizerAmountOut) {
        uint256 usdAmount = _getMintFertilizerOut(tokenAmountIn, LibBarnRaise.getBarnRaiseToken());
        require(usdAmount > 0, "Fertilizer: None bought.");

        uint128 remaining = uint128(LibFertilizer.remainingRecapitalization().div(1e6)); // remaining <= 77_000_000 so downcasting is safe.
        require(usdAmount <= remaining, "Fertilizer: Not enough remaining.");

        uint128 id;
        (id, fertilizerAmountOut) = LibFertilizer.addFertilizer(
            uint128(s.sys.season.current),
            tokenAmountIn,
            usdAmount,
            minLPTokensOut
        );
        require(fertilizerAmountOut >= minFertilizerOut, "Fertilizer: Not enough bought.");
        require(fertilizerAmountOut > 0, "Fertilizer: None bought.");

        IFertilizer(s.sys.tokens.fertilizer).beanstalkMint(
            LibTractor._user(),
            uint256(id),
            (fertilizerAmountOut).toUint128(),
            s.sys.fert.bpf
        );
    }

    /**
     * @dev Callback from Fertilizer contract in `claimFertilized` function.
     * @dev Entrance cycle from Fertilizer contract.
     */
    function payFertilizer(
        address account,
        uint256 amount
    ) external payable fundsSafu noSupplyChange oneOutFlow(s.sys.tokens.bean) {
        require(msg.sender == s.sys.tokens.fertilizer, "Fertilizer: Not Fertilizer.");
        s.sys.fert.fertilizedPaidIndex += amount;
        LibTransfer.sendToken(
            BeanstalkERC20(s.sys.tokens.bean),
            amount,
            account,
            LibTransfer.To.INTERNAL
        );
    }

    /**
     * @notice Returns the Fertilizer that {mintFertilizer} issues for `tokenAmountIn` Barn Raise tokens at
     * the current price of the Barn Raise Well, and the LP that Beanstalk receives.
     */
    function getFertilizerOut(
        uint256 tokenAmountIn
    ) external view returns (uint256 fertilizerAmountOut, uint256 lpAmountOut) {
        if (tokenAmountIn == 0) return (0, 0);
        address well = LibBarnRaise.getBarnRaiseWell();
        uint256 usdAmount = _getMintFertilizerOut(tokenAmountIn, LibBarnRaise.getBarnRaiseToken());
        (uint256[] memory amountsIn, uint256 beanIndex) = LibFertilizer.getLiquidityToAdd(
            well,
            tokenAmountIn,
            usdAmount
        );
        lpAmountOut = IWell(well).getAddLiquidityOut(amountsIn);
        fertilizerAmountOut = LibFertilizerPrice.getFertilizerForLp(
            well,
            IERC20(well).totalSupply(),
            amountsIn,
            beanIndex,
            lpAmountOut,
            usdAmount
        );
    }

    /**
     * @dev Returns the value of `tokenAmountIn` Barn Raise tokens in USD: the most Fertilizer that they buy.
     * {getFertilizerOut} also takes the price of the Barn Raise Well into account.
     * `tokenAmountIn` has 18 decimals, `getUsdPrice()` of eth has 6 decimals and `fertilizerAmountOut` has 0 decimals.
     */
    function getMintFertilizerOut(
        uint256 tokenAmountIn
    ) external view returns (uint256 fertilizerAmountOut) {
        address barnRaiseToken = LibBarnRaise.getBarnRaiseToken();
        return _getMintFertilizerOut(tokenAmountIn, barnRaiseToken);
    }

    function _getMintFertilizerOut(
        uint256 tokenAmountIn,
        address barnRaiseToken
    ) public view returns (uint256 fertilizerAmountOut) {
        fertilizerAmountOut = tokenAmountIn.div(LibUsdOracle.getUsdPrice(barnRaiseToken));
    }

    ///////////////////////////// Fertilizer Getters //////////////////////////////

    function totalFertilizedBeans() external view returns (uint256 beans) {
        return s.sys.fert.fertilizedIndex;
    }

    function totalUnfertilizedBeans() external view returns (uint256 beans) {
        return s.sys.fert.unfertilizedIndex - s.sys.fert.fertilizedIndex;
    }

    function totalFertilizerBeans() external view returns (uint256 beans) {
        return s.sys.fert.unfertilizedIndex;
    }

    function rinsedSprouts() external view returns (uint256) {
        return s.sys.fert.fertilizedPaidIndex;
    }

    function rinsableSprouts() external view returns (uint256) {
        return s.sys.fert.fertilizedIndex - s.sys.fert.fertilizedPaidIndex;
    }

    function leftoverBeans() external view returns (uint256) {
        return s.sys.fert.leftoverBeans;
    }

    function getFertilizer(uint128 id) external view returns (uint256) {
        return s.sys.fert.fertilizer[id];
    }

    function getNext(uint128 id) external view returns (uint128) {
        return LibFertilizer.getNext(id);
    }

    function getFirst() external view returns (uint128) {
        return s.sys.fert.fertFirst;
    }

    function getLast() external view returns (uint128) {
        return s.sys.fert.fertLast;
    }

    function getActiveFertilizer() external view returns (uint256) {
        return s.sys.fert.activeFertilizer;
    }

    function isFertilizing() external view returns (bool) {
        return s.sys.season.fertilizing;
    }

    function beansPerFertilizer() external view returns (uint128 bpf) {
        return s.sys.fert.bpf;
    }

    function getHumidity(uint128 _s) external pure returns (uint128 humidity) {
        humidity = LibFertilizer.getHumidity(_s);
    }

    function getCurrentHumidity() external view returns (uint128 humidity) {
        humidity = LibFertilizer.getHumidity(s.sys.season.current);
    }

    function getEndBpf() external view returns (uint128 endBpf) {
        endBpf = s.sys.fert.bpf.add(LibFertilizer.getBpf(uint128(s.sys.season.current)));
    }

    function remainingRecapitalization() external view returns (uint256) {
        return LibFertilizer.remainingRecapitalization();
    }

    function balanceOfUnfertilized(
        address account,
        uint256[] memory ids
    ) external view returns (uint256 beans) {
        return IFertilizer(s.sys.tokens.fertilizer).balanceOfUnfertilized(account, ids);
    }

    function balanceOfFertilized(
        address account,
        uint256[] memory ids
    ) external view returns (uint256 beans) {
        return IFertilizer(s.sys.tokens.fertilizer).balanceOfFertilized(account, ids);
    }

    function balanceOfFertilizer(
        address account,
        uint256 id
    ) external view returns (IFertilizer.Balance memory) {
        return IFertilizer(s.sys.tokens.fertilizer).lastBalanceOf(account, id);
    }

    function balanceOfBatchFertilizer(
        address[] memory accounts,
        uint256[] memory ids
    ) external view returns (IFertilizer.Balance[] memory) {
        return IFertilizer(s.sys.tokens.fertilizer).lastBalanceOfBatch(accounts, ids);
    }

    function getFertilizers() external view returns (Supply[] memory fertilizers) {
        uint256 numFerts = 0;
        uint128 idx = s.sys.fert.fertFirst;
        while (idx > 0) {
            numFerts = numFerts.add(1);
            idx = LibFertilizer.getNext(idx);
        }
        fertilizers = new Supply[](numFerts);
        numFerts = 0;
        idx = s.sys.fert.fertFirst;
        while (idx > 0) {
            fertilizers[numFerts].endBpf = idx;
            fertilizers[numFerts].supply = LibFertilizer.getAmount(idx);
            numFerts = numFerts.add(1);
            idx = LibFertilizer.getNext(idx);
        }
    }

    function getBarnRaiseWell() external view returns (address) {
        return LibBarnRaise.getBarnRaiseWell();
    }

    function getBarnRaiseToken() external view returns (address) {
        return LibBarnRaise.getBarnRaiseToken();
    }

    /**
     * @notice Begins the process of Migration the Barn Raise to a new Well.
     * @param well The address of the Well to migrate to.
     * @dev
     * Withdraws all underlying Unripe LP tokens to the owner contract.
     * Converting, chopping and purchasing Fertilizer will be disabled until the migration is complete.
     * The migration process is completed by calling {UnripeFacet.addMigratedUnderlying}.
     * After migration, Unripe liquidity will be added into `well`. and Fertilizer purchases can only happen
     * with the non-Bean token in `well`.
     *
     */
    function beginBarnRaiseMigration(address well) external {
        LibDiamond.enforceIsOwnerOrContract();
        LibFertilizer.beginBarnRaiseMigration(well);
    }

    /**
     * @notice returns the total recapitalization dollars needed to recapitalize the Barn Raise.
     */
    function getTotalRecapDollarsNeeded() external view returns (uint256) {
        return LibFertilizer.getTotalRecapDollarsNeeded();
    }
}
