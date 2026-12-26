import { TokenValue } from "@beanstalk/sdk-core";
import { ContractTransaction, PayableOverrides } from "ethers";
import { ERC20Token, Token } from "src/classes/Token";
import { BeanstalkSDK } from "../BeanstalkSDK";
import { Clipboard } from "../depot/clipboard";
import { ConvertEncoder } from "./ConvertEncoder";
import { Deposit } from "./types";
import { normaliseERC20, pickCrates, sortCratesByBDVRatio, sortCratesByStem } from "./utils";

export type ConvertDetails = {
  amount: TokenValue;
  bdv: TokenValue;
  stalk: TokenValue;
  seeds: TokenValue;
  actions: [];
  crates: Deposit[];
};

export type ConvertEstimate = {
  /** The least that the convert may give: `amountOut` less the slippage. */
  minAmountOut: TokenValue;
  /** The Deposits to convert, with the BDV and Stalk that they have before the convert. */
  conversion: ConvertDetails;
  /** What the convert gives now. */
  amountOut: TokenValue;
  /** The BDV of all of `amountOut`. */
  toBdv: TokenValue;
  /**
   * The part of `toBdv` that germinates. If the output is worth more than the input, Beanstalk puts
   * the rest in a second Deposit, which has no Grown Stalk and germinates.
   */
  germinatingBdv: TokenValue;
  /**
   * The share of the recorded BDV and Grown Stalk that the convert loses now, from 0 to 1. This
   * happens if the price in the Well moved against the convert by more than about 2% since its Pump
   * last caught up. `toBdv` is still at least what the output is worth.
   */
  loss: TokenValue;
  /** The Grown Stalk that the convert loses now: `loss` of the Grown Stalk of `conversion`. */
  grownStalkLost: TokenValue;
};

export class Convert {
  static sdk: BeanstalkSDK;
  readonly paths: Map<Token, ERC20Token[]>;

  constructor(sdk: BeanstalkSDK) {
    Convert.sdk = sdk;

    this.paths = new Map<Token, ERC20Token[]>();

    // BEAN<>LP
    this.paths.set(Convert.sdk.tokens.BEAN, [
      Convert.sdk.tokens.BEAN,
      ...(Convert.sdk.tokens.wellLP as Set<ERC20Token>)
    ]);

    this.paths.set(Convert.sdk.tokens.BEAN_ETH_WELL_LP, [
      Convert.sdk.tokens.BEAN,
      Convert.sdk.tokens.BEAN_ETH_WELL_LP
    ]);
    this.paths.set(Convert.sdk.tokens.BEAN_WSTETH_WELL_LP, [
      Convert.sdk.tokens.BEAN,
      Convert.sdk.tokens.BEAN_WSTETH_WELL_LP
    ]);
    this.paths.set(Convert.sdk.tokens.BEAN_WBTC_WELL_LP, [
      Convert.sdk.tokens.BEAN,
      Convert.sdk.tokens.BEAN_WBTC_WELL_LP
    ]);
    this.paths.set(Convert.sdk.tokens.BEAN_WEETH_WELL_LP, [
      Convert.sdk.tokens.BEAN,
      Convert.sdk.tokens.BEAN_WEETH_WELL_LP
    ]);
    this.paths.set(Convert.sdk.tokens.BEAN_USDC_WELL_LP, [
      Convert.sdk.tokens.BEAN,
      Convert.sdk.tokens.BEAN_USDC_WELL_LP
    ]);
    this.paths.set(Convert.sdk.tokens.BEAN_USDT_WELL_LP, [
      Convert.sdk.tokens.BEAN,
      Convert.sdk.tokens.BEAN_USDT_WELL_LP
    ]);

    // URBEAN<>(URBEAN_WSTETH_LP & RIPE BEAN)
    this.paths.set(Convert.sdk.tokens.UNRIPE_BEAN, [
      Convert.sdk.tokens.UNRIPE_BEAN_WSTETH,
      Convert.sdk.tokens.BEAN
    ]);
    // URBEAN_WSTETH_LP -> (URBEAN & RIPE BEAN_WSTETH LP)
    this.paths.set(Convert.sdk.tokens.UNRIPE_BEAN_WSTETH, [
      Convert.sdk.tokens.UNRIPE_BEAN,
      Convert.sdk.tokens.BEAN_WSTETH_WELL_LP
    ]);
  }

  /**
   * Converts Deposits of `fromToken` to `toToken`.
   *
   * @param slippage The most that the output may be below the estimate, in percent.
   * @param maxLoss The most of the BDV and Grown Stalk that may be lost, in percent. If the convert
   * would lose more now, it is not sent. See `loss` in {@link ConvertEstimate}.
   */
  async convert(
    fromToken: Token,
    toToken: Token,
    fromAmount: TokenValue,
    slippage: number = 0.1,
    overrides: PayableOverrides = {},
    maxLoss: number = slippage
  ): Promise<ContractTransaction> {
    Convert.sdk.debug("silo.convert()", { fromToken, toToken, fromAmount });

    // Get convert estimate and details
    const { minAmountOut, conversion, loss } = await this.convertEstimate(
      fromToken,
      toToken,
      fromAmount,
      slippage
    );

    const lossPct = loss.toNumber() * 100;
    if (lossPct > maxLoss) {
      throw new Error(
        `The price in the Well moved: this convert would lose ${lossPct.toFixed(2)}% of its Grown Stalk`
      );
    }

    // encoding
    const encoding = this.calculateEncoding(fromToken, toToken, fromAmount, minAmountOut);

    // format parameters
    const { stems, amounts } = this.formatCrates(conversion);

    // execute
    return Convert.sdk.contracts.beanstalk.convert(encoding, stems, amounts, overrides);
  }

  /**
   * Estimates a convert. All numbers come from Beanstalk: its view functions, and a static call of
   * the convert itself.
   *
   * Throws if Beanstalk would refuse the convert now, with its reason. For example, more than the
   * Convert Capacity left is "Convert: Non-zero Stalk Penalty".
   */
  async convertEstimate(
    fromToken: Token,
    toToken: Token,
    fromAmount: TokenValue,
    slippage: number = 0.1
  ): Promise<ConvertEstimate> {
    Convert.sdk.debug("silo.convertEstimate()", { fromToken, toToken, fromAmount });
    await this.validateTokens(fromToken, toToken);

    const { beanstalk } = Convert.sdk.contracts;
    const [account, balance, currentSeason, maxAmountIn] = await Promise.all([
      Convert.sdk.getAccount(),
      Convert.sdk.silo.getBalance(fromToken),
      Convert.sdk.sun.getSeason(),
      beanstalk.getMaxAmountIn(fromToken.address, toToken.address)
    ]);
    Convert.sdk.debug("silo.convertEstimate(): deposited balance", { balance });

    if (balance.amount.lt(fromAmount)) {
      throw new Error("Insufficient balance");
    }
    // Beanstalk skips Deposits that germinate.
    if (balance.convertibleAmount.lt(fromAmount)) {
      throw new Error("Insufficient balance: some of these Deposits are still germinating");
    }
    // Beanstalk lowers a larger amount to the maximum, which then gives less than `minAmountOut`.
    if (maxAmountIn.lt(fromAmount.toBigNumber())) {
      const max = fromToken.fromBlockchain(maxAmountIn).toHuman();
      throw new Error(
        `At most ${max} ${fromToken.symbol} can be converted to ${toToken.symbol} now`
      );
    }

    const conversion = this.calculateConvert(
      fromToken,
      toToken,
      fromAmount,
      balance.convertibleDeposits,
      currentSeason
    );

    const [amountOutBN, loss] = await Promise.all([
      beanstalk.getAmountOut(fromToken.address, toToken.address, conversion.amount.toBigNumber()),
      this.getConvertLoss(fromToken, toToken)
    ]);
    const amountOut = toToken.fromBlockchain(amountOutBN);
    const minAmountOut = amountOut.pct(100 - slippage);

    const { toBdv, germinatingBdv } = await this.simulateConvert(
      account,
      fromToken,
      toToken,
      conversion,
      minAmountOut
    );

    const grownStalk = conversion.crates.reduce(
      (total, crate) => total.add(crate.stalk.grown),
      Convert.sdk.tokens.STALK.amount(0)
    );

    return {
      minAmountOut,
      conversion,
      amountOut,
      toBdv,
      germinatingBdv,
      loss,
      grownStalkLost: grownStalk.mul(loss)
    };
  }

  /**
   * The share of its recorded BDV and Grown Stalk that a convert loses now, from 0 to 1. Only a
   * convert between Beans and LP can lose any. See `loss` in {@link ConvertEstimate}.
   */
  async getConvertLoss(fromToken: Token, toToken: Token): Promise<TokenValue> {
    const isBeanLP = !fromToken.isUnripe && !toToken.isUnripe && fromToken.isLP !== toToken.isLP;
    if (!isBeanLP) return TokenValue.fromHuman(0, 18);

    const missing = await Convert.sdk.contracts.beanstalk.getMissingConvertOutput(
      fromToken.isLP ? fromToken.address : toToken.address,
      toToken.isLP
    );
    return TokenValue.fromBlockchain(missing, 18);
  }

  /**
   * Runs the convert in a static call, and reads the new Deposit after it.
   */
  private async simulateConvert(
    account: string,
    fromToken: Token,
    toToken: Token,
    conversion: ConvertDetails,
    minAmountOut: TokenValue
  ) {
    const { beanstalk } = Convert.sdk.contracts;
    const { BEAN } = Convert.sdk.tokens;
    const { stems, amounts } = this.formatCrates(conversion);
    const encoding = this.calculateEncoding(fromToken, toToken, conversion.amount, minAmountOut);

    const [convertResult, depositResult] = await beanstalk.callStatic.advancedFarm(
      [
        {
          callData: beanstalk.interface.encodeFunctionData("convert", [encoding, stems, amounts]),
          clipboard: Clipboard.encode([])
        },
        {
          // The stem is the first value that `convert` returns.
          callData: beanstalk.interface.encodeFunctionData("getDeposit", [
            account,
            toToken.address,
            0
          ]),
          clipboard: Clipboard.encodeSlot(0, 0, 2)
        }
      ],
      { from: account }
    );
    const { toStem, toBdv } = beanstalk.interface.decodeFunctionResult("convert", convertResult);
    const after = beanstalk.interface.decodeFunctionResult("getDeposit", depositResult);

    // A convert to the same token has a single output.
    if (fromToken.equals(toToken)) {
      return { toBdv: BEAN.fromBlockchain(toBdv), germinatingBdv: BEAN.amount(0) };
    }

    const [[, bdvBefore], germinatingStem] = await Promise.all([
      beanstalk.getDeposit(account, toToken.address, toStem),
      beanstalk.getGerminatingStem(toToken.address)
    ]);
    const bdvAtStem = after[1].sub(bdvBefore);
    // Without enough Grown Stalk, the whole output germinates.
    const germinatingBdv = toStem.gte(germinatingStem) ? toBdv : toBdv.sub(bdvAtStem);

    return {
      toBdv: BEAN.fromBlockchain(toBdv),
      germinatingBdv: BEAN.fromBlockchain(germinatingBdv)
    };
  }

  private formatCrates(conversion: ConvertDetails) {
    return {
      stems: conversion.crates.map((crate) => crate.stem.toString()),
      amounts: conversion.crates.map((crate) => crate.amount.toBlockchain())
    };
  }

  calculateConvert(
    fromToken: Token,
    toToken: Token,
    fromAmount: TokenValue,
    deposits: Deposit[],
    currentSeason: number
  ): ConvertDetails {
    if (deposits.length === 0) throw new Error("No crates to withdraw from");
    const sortedCrates =
      !fromToken.isLP && toToken.isLP
        ? /// BEAN -> LP: oldest crates are best. Grown stalk is equivalent
          /// on both sides of the convert, but having more seeds in older crates
          /// allows you to accrue stalk faster after convert.
          /// Note that during this convert, BDV is approx. equal after the convert.
          sortCratesByStem(deposits, "asc")
        : /// X -> LP: use the crates with the lowest [BDV/Amount] ratio first.
          /// Since LP deposits can have varying BDV, the best option for the Farmer
          /// is to increase the BDV of their existing lowest-BDV crates.
          sortCratesByBDVRatio(deposits, "asc");

    const pickedCrates = pickCrates(sortedCrates, fromAmount, fromToken, currentSeason);

    return {
      amount: pickedCrates.totalAmount,
      bdv: pickedCrates.totalBDV,
      stalk: pickedCrates.totalStalk,
      seeds: fromToken.getSeeds(pickedCrates.totalBDV),
      actions: [],
      crates: pickedCrates.crates
    };
  }

  // TODO: use this.paths to determine encoding
  calculateEncoding(
    _fromToken: Token,
    _toToken: Token,
    amountIn: TokenValue,
    minAmountOut: TokenValue
  ) {
    let encoding;

    const tks = Convert.sdk.tokens;

    // Ensure token instances.
    const fromToken = Convert.sdk.tokens.findByAddress(_fromToken.address);
    const toToken = Convert.sdk.tokens.findByAddress(_toToken.address);

    if (!fromToken || !toToken) {
      throw new Error(`Unknown token ${_fromToken.address} or ${_toToken.address}`);
    }

    const deprecatedLPs = new Set<Token>([Convert.sdk.tokens.BEAN_CRV3_LP]);
    const isFromWlLP = Convert.sdk.tokens.wellLP.has(fromToken);
    const isToWlLP = Convert.sdk.tokens.wellLP.has(toToken);

    if (deprecatedLPs.has(fromToken) || deprecatedLPs.has(toToken)) {
      throw new Error(
        `Deprecated LP conversion pathway: ${fromToken.address} -> ${toToken.address}`
      );
    }

    if (fromToken.equals(toToken)) {
      return ConvertEncoder.lambdaLambda(amountIn.toBlockchain(), fromToken.address);
    }

    if (
      fromToken.address === tks.UNRIPE_BEAN.address &&
      toToken.address === tks.UNRIPE_BEAN_WSTETH.address
    ) {
      encoding = ConvertEncoder.unripeBeansToLP(
        amountIn.toBlockchain(), // amountBeans
        minAmountOut.toBlockchain() // minLP
      );
    } else if (
      fromToken.address === tks.UNRIPE_BEAN_WSTETH.address &&
      toToken.address === tks.UNRIPE_BEAN.address
    ) {
      encoding = ConvertEncoder.unripeLPToBeans(
        amountIn.toBlockchain(), // amountLP
        minAmountOut.toBlockchain() // minBeans
      );
    } else if (
      fromToken.address === tks.BEAN.address &&
      toToken.address === tks.BEAN_CRV3_LP.address
    ) {
      encoding = ConvertEncoder.beansToCurveLP(
        amountIn.toBlockchain(), // amountBeans
        minAmountOut.toBlockchain(), // minLP
        toToken.address // output token address = pool address
      );
    } else if (
      fromToken.address === tks.BEAN_CRV3_LP.address &&
      toToken.address === tks.BEAN.address
    ) {
      encoding = ConvertEncoder.curveLPToBeans(
        amountIn.toBlockchain(), // amountLP
        minAmountOut.toBlockchain(), // minBeans
        fromToken.address // output token address = pool address
      );
    } else if (fromToken.address === tks.BEAN.address && isToWlLP) {
      encoding = ConvertEncoder.beansToWellLP(
        amountIn.toBlockchain(), // amountBeans
        minAmountOut.toBlockchain(), // minLP
        toToken.address // output token address = pool address
      );
    } else if (isFromWlLP && toToken.address === tks.BEAN.address) {
      encoding = ConvertEncoder.wellLPToBeans(
        amountIn.toBlockchain(), // amountLP
        minAmountOut.toBlockchain(), // minBeans
        fromToken.address // output token address = pool address
      );
    } else if (
      fromToken.address === tks.UNRIPE_BEAN.address &&
      toToken.address === tks.BEAN.address
    ) {
      encoding = ConvertEncoder.unripeToRipe(
        amountIn.toBlockchain(), // unRipe Amount
        fromToken.address // unRipe Token
      );
    } else if (
      fromToken.address === tks.UNRIPE_BEAN_WSTETH.address &&
      toToken.address === tks.BEAN_WSTETH_WELL_LP.address
    ) {
      encoding = ConvertEncoder.unripeToRipe(
        amountIn.toBlockchain(), // unRipe Amount
        fromToken.address // unRipe Token
      );
    } else {
      throw new Error(`Unknown conversion pathway ${fromToken.address} -> ${toToken.address}`);
    }

    return encoding;
  }

  async validateTokens(_fromToken: Token, _toToken: Token) {
    const fromToken = normaliseERC20(_fromToken, Convert.sdk);
    const toToken = normaliseERC20(_toToken, Convert.sdk);

    if (!Convert.sdk.tokens.isWhitelisted(fromToken)) {
      throw new Error("fromToken is not whitelisted");
    }

    if (!Convert.sdk.tokens.isWhitelisted(toToken)) {
      throw new Error("toToken is not whitelisted");
    }

    const path = this.getConversionPaths(fromToken as ERC20Token);
    const found = path.find((tk) => tk.address.toLowerCase() === toToken.address.toLowerCase());

    if (!found) {
      throw new Error("No conversion path found");
    }
  }

  getConversionPaths(fromToken: ERC20Token): ERC20Token[] {
    const token = Convert.sdk.tokens.findByAddress(fromToken.address);
    return token ? this.paths.get(token) || [] : [];
  }
}
