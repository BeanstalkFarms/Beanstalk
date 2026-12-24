import {
  BeanstalkSDK,
  Deposit,
  StepGenerator,
  Token,
  TokenValue,
} from '@beanstalk/sdk';
import { ethers } from 'ethers';
import FarmStep from '~/lib/Txn/Interface/FarmStep';
import type PlantAndDoX from '~/lib/Txn/Interface/PlantAndDoX';

/**
 * The reasons the contract gives for refusing a convert between Unripe Beans
 * and Unripe LP (an "Unripe Well convert").
 */
const UNRIPE_WELL_CONVERT_REVERTS = {
  /** Both directions are switched off. */
  paused: 'Convert: Unripe Well conversions paused',
  /** The Barn Raise Well's price or its Pump's prices could not be read. */
  unpriced: 'Convert: Barn Raise Well price unavailable',
  /**
   * The convert would get more than 1% less than fair value at the Barn Raise
   * Well's price or at one of its Pump's two prices: the amount is too large,
   * or the Well's price has moved against the convert.
   */
  belowFairValue: 'Convert: Unripe convert below fair value',
  /** More than the Convert Capacity left in this block. */
  capacity: 'Convert: Unripe convert exceeds capacity',
  /** The Barn Raise Well is on the other side of peg. */
  againstPeg: 'Convert: Unripe convert against capped deltaB',
  /**
   * Less than `minAmountOut` of the output token. Rarely seen: the Barn Raise
   * Well is given the minimum first and reverts with its own `SlippageOut`.
   */
  slippage: 'Convert: Unripe output below minimum',
} as const;

/**
 * Revert data of the custom error a Well reverts with when it would pay out
 * less than the minimum it was given: the selector, 0xd58ad03f, then the two
 * amounts. An Unripe Well convert passes its `minAmountOut` to the Barn Raise
 * Well, so this is how a slippage failure usually arrives. Nothing decodes it,
 * because the error is not in Beanstalk's ABI.
 */
const WELL_SLIPPAGE_OUT_DATA = new RegExp(
  `${ethers.utils
    .id('SlippageOut(uint256,uint256)')
    .slice(0, 10)}[0-9a-f]{128}(?![0-9a-f])`
);

/** How the Diamond answers a function that no facet has. */
const FUNCTION_DOES_NOT_EXIST = 'Diamond: Function does not exist';

export type UnripeWellConvertRevert = keyof typeof UNRIPE_WELL_CONVERT_REVERTS;

/**
 * Why `getMaxAmountIn` is 0 for an Unripe Well convert.
 *  - `paused`: the contract has these converts switched off.
 *  - `priceMoved`: there is an amount to convert, but the Barn Raise Well's
 *    price is too far from its Pump's prices. Lifts by itself.
 *  - `peg`: the Barn Raise Well has nothing to convert on this side of peg.
 */
export type UnripeWellZeroMaxReason = 'paused' | 'priceMoved' | 'peg';

export type MaxConvert = {
  /** The most of the input token that can be Converted now. */
  maxAmountIn: TokenValue;
  /**
   * Set when `maxAmountIn` is 0 for an Unripe Well convert
   * and the contract could be asked why.
   */
  zeroMaxReason?: UnripeWellZeroMaxReason;
};

/// Every string held by an error thrown by ethers, a wallet or an RPC node.
const collectStrings = (
  value: unknown,
  strings: string[],
  seen: Set<unknown>,
  depth = 0
) => {
  if (typeof value === 'string') {
    strings.push(value);
    return;
  }
  if (!value || typeof value !== 'object') return;
  if (seen.has(value) || depth > 5) return;
  seen.add(value);
  // `message` and `cause` are not enumerable on an Error.
  if (value instanceof Error) {
    strings.push(value.message);
    collectStrings(
      (value as { cause?: unknown }).cause,
      strings,
      seen,
      depth + 1
    );
  }
  Object.values(value).forEach((v) =>
    collectStrings(v, strings, seen, depth + 1)
  );
};

/**
 * Which Unripe Well convert revert, if any, `error` reports. Looks for the
 * reason as text and as the hex of undecoded revert data.
 *
 * @param isUnripeWellConvert Set when `error` came from an Unripe Well
 * convert. The Well's own `SlippageOut` error is then reported as `slippage`
 * too. Other converts through a Well can revert with it, so it says nothing
 * about an error from anywhere else.
 */
export const getUnripeWellConvertRevert = (
  error: unknown,
  isUnripeWellConvert = false
): UnripeWellConvertRevert | undefined => {
  const strings: string[] = [];
  collectStrings(error, strings, new Set());
  const text = strings.join('\n');
  const hex = text.toLowerCase();

  const revert = (
    Object.keys(UNRIPE_WELL_CONVERT_REVERTS) as UnripeWellConvertRevert[]
  ).find((key) => {
    const reason = UNRIPE_WELL_CONVERT_REVERTS[key];
    const reasonHex = ethers.utils
      .hexlify(ethers.utils.toUtf8Bytes(reason))
      .slice(2);
    return text.includes(reason) || hex.includes(reasonHex);
  });
  if (revert) return revert;

  return isUnripeWellConvert && WELL_SLIPPAGE_OUT_DATA.test(hex)
    ? 'slippage'
    : undefined;
};

export class ConvertFarmStep extends FarmStep {
  constructor(
    _sdk: BeanstalkSDK,
    private _tokenIn: Token,
    private _tokenOut: Token,
    private _season: number,
    private _deposits: Deposit[]
  ) {
    super(_sdk);
    this._sdk = _sdk;
    this._deposits = _deposits;
  }

  /// this logic exists in the SDK but won't work b/c we need to add plant
  static async _handleConversion(
    sdk: BeanstalkSDK,
    _deposits: Deposit[],
    _tokenIn: Token,
    _tokenOut: Token,
    _amountIn: TokenValue,
    _season: number,
    slippage: number,
    plant?: PlantAndDoX
  ) {
    const { beanstalk } = sdk.contracts;

    const deposits = [..._deposits];

    let amountIn = _amountIn;

    if (plant?.canPrependPlant(_tokenIn)) {
      deposits.push(plant.makePlantCrate());
      amountIn = amountIn.add(plant.getAmount());
    }

    const siloConvert = sdk.silo.siloConvert;

    const conversion = siloConvert.calculateConvert(
      _tokenIn,
      _tokenOut,
      amountIn,
      deposits,
      _season
    );
    console.debug('[ConvertFarmStep][conversion]: ', conversion);

    const stems = conversion.crates.map((c) => c.stem.toString());
    const amounts = conversion.crates.map((c) => c.amount.abs().toBlockchain());

    // Every route is quoted by getAmountOut. Unripe LP to Unripe Beans used to be
    // quoted by a static call to convert(), because the getter deployed at the
    // time read Unripe LP backing from a storage slot that EBIP-23 had moved.
    // While the Unripe Well convert pause is live, getAmountOut reverts for both
    // Unripe Well routes and their maximum is 0, so no quote is asked for. The
    // release that reopens them replaces the getter with one that prices pro
    // rata, as convert() does. A static convert() would also fail for about 30
    // seconds after every trade in the Barn Raise Well, when a quote is still
    // wanted.
    const amountOutBN = await beanstalk.getAmountOut(
      _tokenIn.address,
      _tokenOut.address,
      conversion.amount.toBlockchain()
    );

    const amountOut = _tokenOut.fromBlockchain(amountOutBN);
    const minAmountOut = amountOut.pct(100 - slippage);
    console.debug('[ConvertFarmStep] minAmountOut: ', minAmountOut);

    const getEncoded = () =>
      beanstalk.interface.encodeFunctionData('convert', [
        siloConvert.calculateEncoding(
          _tokenIn,
          _tokenOut,
          amountIn,
          minAmountOut
        ),
        stems,
        amounts,
      ]);

    return {
      conversion,
      minAmountOut,
      getEncoded,
    };
  }

  async handleConversion(
    _amountIn: TokenValue,
    slippage: number,
    plant?: PlantAndDoX
  ) {
    return ConvertFarmStep._handleConversion(
      this._sdk,
      this._deposits,
      this._tokenIn,
      this._tokenOut,
      _amountIn,
      this._season,
      slippage,
      plant
    );
  }

  /**
   * The share of its Grown Stalk and recorded BDV that a direct Convert between
   * Beans and LP would lose now, from 0 to 1. That happens if the price in the
   * Well moved against the Convert by more than about 2% since its Pump last
   * caught up. If the output is worth more BDV than was recorded, the BDV still
   * rises, and only the Grown Stalk is lost.
   *
   * Returns 0 for every other Convert, and while Beanstalk does not have the
   * function yet. Throws if the loss cannot be read.
   */
  static async getMovedWellLoss(
    sdk: BeanstalkSDK,
    tokenIn: Token,
    tokenOut: Token
  ): Promise<number> {
    if (tokenIn.isUnripe || tokenOut.isUnripe) return 0;
    if (tokenIn.isLP === tokenOut.isLP) return 0;
    try {
      const missing = await sdk.contracts.beanstalk.getMissingConvertOutput(
        tokenIn.isLP ? tokenIn.address : tokenOut.address,
        tokenOut.isLP
      );
      return TokenValue.fromBlockchain(missing, 18).toNumber();
    } catch (e) {
      // A lost connection has the same error code as a revert, so only the
      // reason shows that no Convert can lose anything yet.
      const strings: string[] = [];
      collectStrings(e, strings, new Set());
      if (strings.some((s) => s.includes(FUNCTION_DOES_NOT_EXIST))) return 0;
      throw e;
    }
  }

  /**
   *
   * @param callData
   * @param minAmountOut
   *
   * intended for `handleConversion` to be called prior
   * 'callData' & 'minAmountOut'
   */
  build(
    /** */
    getEncoded: () => string,
    /** */
    minAmountOut: TokenValue
  ) {
    this.clear();
    const { beanstalk } = this._sdk.contracts;

    const input: StepGenerator = async (_amountInStep) => ({
      name: 'convert',
      amountOut: ethers.BigNumber.from(minAmountOut.toBlockchain()),
      prepare: () => ({
        target: this._sdk.contracts.beanstalk.address,
        callData: getEncoded(),
      }),
      decode: (data: string) =>
        beanstalk.interface.decodeFunctionData('convert', data),
      decodeResult: (result: string) =>
        beanstalk.interface.decodeFunctionResult('convert', result),
    });

    this.pushInput({ input });

    console.debug(`[ConvertFarmStep][build]: `, this.getFarmInput());

    return this;
  }

  static async getMaxConvert(
    sdk: BeanstalkSDK,
    tokenIn: Token,
    tokenOut: Token
  ) {
    const { beanstalk } = sdk.contracts;

    return beanstalk
      .getMaxAmountIn(tokenIn.address, tokenOut.address)
      .then((amount) => tokenIn.fromBlockchain(amount))
      .catch(() => TokenValue.ZERO); // if calculation fails, consider this pathway unavailable
  }

  /**
   * Whether this is a convert between Unripe Beans and Unripe LP, in either
   * direction. These go through the Barn Raise Well.
   */
  static isUnripeWellConvert(
    sdk: BeanstalkSDK,
    tokenIn: Token,
    tokenOut: Token
  ) {
    const { UNRIPE_BEAN, UNRIPE_BEAN_WSTETH } = sdk.tokens;
    return (
      (tokenIn.equals(UNRIPE_BEAN) && tokenOut.equals(UNRIPE_BEAN_WSTETH)) ||
      (tokenIn.equals(UNRIPE_BEAN_WSTETH) && tokenOut.equals(UNRIPE_BEAN))
    );
  }

  /**
   * `getMaxConvert`, and for an Unripe Well convert whose maximum is 0, why.
   *
   * That maximum is the amount that brings the Barn Raise Well to peg, cut back
   * so that the convert gets at least 99% of fair value at the Well's price and
   * at its Pump's two prices. It is also 0 while the Well's price is more than
   * about 2% from the Pump's, against the convert, so a 0 can mean "try again
   * later" as well as "nothing to convert".
   */
  static async getMaxConvertWithReason(
    sdk: BeanstalkSDK,
    tokenIn: Token,
    tokenOut: Token
  ): Promise<MaxConvert> {
    const maxAmountIn = await ConvertFarmStep.getMaxConvert(
      sdk,
      tokenIn,
      tokenOut
    );
    if (
      maxAmountIn.gt(0) ||
      !ConvertFarmStep.isUnripeWellConvert(sdk, tokenIn, tokenOut)
    ) {
      return { maxAmountIn };
    }

    const zeroMaxReason = await ConvertFarmStep.getUnripeWellZeroMaxReason(
      sdk,
      tokenIn,
      tokenOut
    );
    return { maxAmountIn, zeroMaxReason };
  }

  /**
   * Asks the contract why the maximum of an Unripe Well convert is 0.
   *
   * 1. While these converts are paused, `getAmountOut` reverts for the pair
   *    with the pause message. Once they are open it is a plain quote.
   * 2. `getMaxAmountIn` for the Ripe tokens of the same Well (Bean and the
   *    Well's LP token) is the amount to peg that the Unripe maximum starts
   *    from, without the fair value check. If that is more than 0, the Unripe
   *    maximum is 0 because the Well's price is too far from its Pump's.
   *
   * Returns undefined if the contract cannot be asked.
   */
  static async getUnripeWellZeroMaxReason(
    sdk: BeanstalkSDK,
    tokenIn: Token,
    tokenOut: Token
  ): Promise<UnripeWellZeroMaxReason | undefined> {
    const { beanstalk } = sdk.contracts;
    const { BEAN, BEAN_WSTETH_WELL_LP, UNRIPE_BEAN } = sdk.tokens;

    const paused = await beanstalk
      .getAmountOut(
        tokenIn.address,
        tokenOut.address,
        tokenIn.amount(1).toBlockchain()
      )
      .then(() => false)
      .catch((e) => getUnripeWellConvertRevert(e) === 'paused');
    if (paused) return 'paused';

    // The Barn Raise Well is the BEANwstETH Well.
    const [ripeIn, ripeOut] = tokenIn.equals(UNRIPE_BEAN)
      ? [BEAN, BEAN_WSTETH_WELL_LP]
      : [BEAN_WSTETH_WELL_LP, BEAN];

    return beanstalk
      .getMaxAmountIn(ripeIn.address, ripeOut.address)
      .then(
        (toPeg): UnripeWellZeroMaxReason => (toPeg.gt(0) ? 'priceMoved' : 'peg')
      )
      .catch(() => undefined);
  }
}
