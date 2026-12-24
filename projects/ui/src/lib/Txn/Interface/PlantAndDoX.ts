import {
  BeanstalkSDK,
  Token,
  TokenSiloBalance,
  TokenValue,
} from '@beanstalk/sdk';
import { ethers } from 'ethers';
import BigNumber from 'bignumber.js';
import { LegacyDepositCrate } from '~/state/farmer/silo';
import { tokenValueToBN } from '~/util';

/**
 * The Deposit a Plant will create, so that it can be withdrawn, transferred or
 * converted in the same transaction as the Plant.
 *
 * `stem` must be the Stem `plant()` returns for the Farmer, read with
 * `PlantAndDoX.fetchPlantStem`. It is not the Stem Tip: Beanstalk Plants at the
 * highest non-Germinating Stem (`germinatingStem - 1`). Before that change was
 * deployed it Planted at the Stem Tip, and `plant()` returned that instead.
 */
export default class PlantAndDoX {
  constructor(
    private _sdk: BeanstalkSDK,
    private _earnedBeans: TokenValue,
    private _stem: ethers.BigNumber,
    private _stemTip: ethers.BigNumber
  ) {
    this._sdk = _sdk;
    this._earnedBeans = _earnedBeans;
    this._stem = _stem;
    this._stemTip = _stemTip;
  }

  /// Returns whether 'plant' can be called
  canPrependPlant(tokenIn: Token) {
    return this._earnedBeans.gt(0) && tokenIn.equals(this._sdk.tokens.BEAN);
  }

  getAmount() {
    return this._earnedBeans;
  }

  /// The Stem of the Deposit the Plant creates.
  getStem() {
    return this._stem;
  }

  /// creates a DepositCrate of type DepositCrate in the SDK
  makePlantCrate() {
    return PlantAndDoX.makeCrate.tokenValue(
      this._sdk,
      this._earnedBeans,
      this._stem,
      this._stemTip
    );
  }

  /// creates a DepositCrate of type DepositCrate in the UI
  makePlantCrateBN() {
    return PlantAndDoX.makeCrate.bigNumber(
      this._sdk,
      tokenValueToBN(this._earnedBeans),
      this._stem,
      this._stemTip
    );
  }

  /**
   * The Stem at which `plant()` will Deposit `account`'s Earned Beans.
   *
   * Asks `plant()` itself, with a static call from `account` that changes
   * nothing, instead of deriving the Stem here. The answer is then right for
   * whichever version of `plant()` the Diamond serves: the Stem Tip, or
   * `germinatingStem - 1` once Beanstalk Plants at a non-Germinating Stem.
   *
   * The Stem changes at every Sunrise, so it must be read again each Season.
   */
  static async fetchPlantStem(
    sdk: BeanstalkSDK,
    account: string
  ): Promise<ethers.BigNumber> {
    // A Contract with a Signer cannot set `from`, so call through the provider.
    const beanstalk = sdk.contracts.beanstalk.connect(sdk.provider);
    const result = await beanstalk.callStatic.plant({ from: account });
    // returns (uint256 beans, int96 stem)
    return ethers.BigNumber.from(result[1]);
  }

  /**
   * Grown Stalk the Plant mints for the Deposit: `bdv * (stemTip - stem)`,
   * as a Mow of the Deposit would. Zero when the Deposit is at the Stem Tip.
   */
  static grownStalk(
    sdk: BeanstalkSDK,
    earnedBeans: TokenValue,
    stem: ethers.BigNumber,
    stemTip: ethers.BigNumber
  ) {
    const { STALK } = sdk.tokens;
    const deltaStem = stemTip.sub(stem);
    if (deltaStem.lte(0)) return STALK.amount(0);
    // 1 Bean = 1 BDV
    return STALK.fromBlockchain(earnedBeans.toBigNumber().mul(deltaStem));
  }

  static makeCrate = {
    // as DepositCrate from SDK
    tokenValue(
      sdk: BeanstalkSDK,
      earnedBeans: TokenValue,
      stem: ethers.BigNumber,
      stemTip: ethers.BigNumber
    ) {
      const { BEAN } = sdk.tokens;

      const stalk = BEAN.getStalk(earnedBeans);
      const seeds = BEAN.getSeeds(earnedBeans);
      const grownStalk = PlantAndDoX.grownStalk(
        sdk,
        earnedBeans,
        stem,
        stemTip
      );

      // asTV => as DepositCrate<TokenValue> from SDK;
      const crate: TokenSiloBalance['deposits'][number] = {
        id: stem, // TODO: fix me
        stem: stem,
        // season: ethers.BigNumber.from(season),
        amount: earnedBeans,
        bdv: earnedBeans,
        stalk: {
          total: stalk.add(grownStalk),
          base: stalk,
          grown: grownStalk,
        },
        seeds,
        // Earned Beans do not Germinate: their Stalk is already active.
        isGerminating: false,
      };

      return crate;
    },

    // as DepositCrate from UI;
    bigNumber(
      sdk: BeanstalkSDK,
      earnedBeans: BigNumber,
      stem: ethers.BigNumber,
      stemTip: ethers.BigNumber
    ): LegacyDepositCrate {
      const { BEAN } = sdk.tokens;
      const earnedTV = BEAN.amount(earnedBeans.toString());

      const stalk = BEAN.getStalk(earnedTV);
      const seeds = BEAN.getSeeds(earnedTV);
      const grownStalk = PlantAndDoX.grownStalk(sdk, earnedTV, stem, stemTip);

      const crate: LegacyDepositCrate = {
        id: stem, // TODO: fix me
        amount: earnedBeans,
        stem: stem,
        bdv: earnedBeans,
        stalk: {
          total: tokenValueToBN(stalk.add(grownStalk)),
          base: tokenValueToBN(stalk),
          grown: tokenValueToBN(grownStalk),
        },
        seeds: tokenValueToBN(seeds),
        isGerminating: false,
      };

      return crate;
    },
  };
}
