/**
 * What the Convert form tells a Farmer about converts between Unripe Beans and
 * Unripe LP ("Unripe Well converts"). They go through the Barn Raise Well, the
 * BEANwstETH Well, and the contract limits them in ways other converts are not:
 *
 *  - one convert must get at least 99% of fair value at the Well's price,
 *    which caps it at about 2% of the Well's LP (Unripe LP to Unripe Beans) or
 *    4% of its Beans (the reverse);
 *  - and at least 99% of fair value at the Well's recent average prices, which
 *    its Pump keeps. So none goes through while the Well's price is more than
 *    about 2% from those averages, against the convert.
 *
 * Nothing closes them for a set time. The maximum is 0 while the price is
 * that far from its average, which is the case straight after the largest
 * convert, and a large Deposit takes several converts.
 */
import BigNumber from 'bignumber.js';
import { BeanstalkSDK, Token, TokenValue } from '@beanstalk/sdk';
import { tokenValueToBN } from '~/util/BigNumber';
import { displayFullBN } from '~/util/Tokens';
import {
  ConvertFarmStep,
  getUnripeWellConvertRevert,
  MaxConvert,
  UnripeWellConvertRevert,
  UnripeWellZeroMaxReason,
} from '~/lib/Txn/FarmSteps/silo/ConvertFarmStep';

const WELL = 'BEANwstETH Well';

/**
 * Why nothing can be Converted, when the maximum of an Unripe Well convert is
 * 0. Undefined when the Well is on the wrong side of peg or the contract could
 * not say: the form's wording for every other pair covers those.
 */
export const unripeWellZeroMaxMessage = (
  reason: UnripeWellZeroMaxReason | undefined,
  tokenIn: Token,
  tokenOut: Token
): string | undefined => {
  switch (reason) {
    case 'paused':
      return `Converting ${tokenIn.symbol} to ${tokenOut.symbol} is paused.`;
    case 'priceMoved':
      return `The price of Bean in the ${WELL} has moved away from the Well's recent average price. ${tokenIn.symbol} can be Converted to ${tokenOut.symbol} once the two are within about 2% of each other again: when the price comes back, or when the average catches up, which takes up to about 20 minutes after a large trade or Convert. This form checks again by itself.`;
    default:
      return undefined;
  }
};

/**
 * Shown when the amount is close to the maximum of an Unripe Well convert.
 * @param maxAmountUsed the amount as a fraction of the maximum
 */
export const unripeWellNearMaxMessage = (
  maxAmountUsed: BigNumber,
  maxAmountIn: BigNumber,
  tokenIn: Token
) =>
  `You are Converting ${displayFullBN(
    maxAmountUsed.times(100),
    4,
    0
  )}% of the most that can be Converted in one transaction right now, about ${displayFullBN(
    maxAmountIn,
    tokenIn.displayDecimals
  )} ${tokenIn.symbol}. A larger amount takes several Converts. After one this large, the next has to wait until the price in the ${WELL} comes back or the Well's average price catches up, which takes up to about 20 minutes. If the price moves against your Convert before your transaction confirms, it will fail; if it does, try a smaller amount.`;

/**
 * Shown when the maximum, read again just before submitting, no longer covers
 * the amount.
 */
export const unripeWellMaxExceededMessage = (
  maxAmountIn: BigNumber,
  reason: UnripeWellZeroMaxReason | undefined,
  tokenIn: Token,
  tokenOut: Token
) => {
  if (maxAmountIn.gt(0)) {
    return `The most ${tokenIn.symbol} that can be Converted in one transaction changed. It is now about ${displayFullBN(
      maxAmountIn,
      tokenIn.displayDecimals
    )} ${tokenIn.symbol}. Convert that or less.`;
  }
  return (
    unripeWellZeroMaxMessage(reason, tokenIn, tokenOut) ||
    `${tokenIn.symbol} cannot be Converted to ${tokenOut.symbol} right now.`
  );
};

/**
 * Called just before a convert is built. For an Unripe Well convert, reads the
 * maximum again and throws, saying why, if it no longer covers `amountIn`:
 * the maximum changes with every trade in the Well and is 0 while the Well's
 * price is too far from its recent average. `onExceeded` is given the maximum
 * just read. Any other pair is not read.
 */
export const checkUnripeWellMax = async (
  sdk: BeanstalkSDK,
  tokenIn: Token,
  tokenOut: Token,
  amountIn: TokenValue,
  onExceeded: (max: MaxConvert) => void
) => {
  if (!ConvertFarmStep.isUnripeWellConvert(sdk, tokenIn, tokenOut)) return;

  const max = await ConvertFarmStep.getMaxConvertWithReason(
    sdk,
    tokenIn,
    tokenOut
  );
  if (amountIn.lte(max.maxAmountIn)) return;

  onExceeded(max);
  throw new Error(
    unripeWellMaxExceededMessage(
      tokenValueToBN(max.maxAmountIn),
      max.zeroMaxReason,
      tokenIn,
      tokenOut
    )
  );
};

const REVERT_MESSAGES: { [revert in UnripeWellConvertRevert]: string } = {
  paused: 'Converts between Unripe Beans and Unripe LP are paused.',
  unpriced: `The price of the ${WELL} could not be read, so this Convert was refused. Try again later.`,
  belowFairValue: `This is more than can be Converted in one transaction right now: it would get more than 1% less than its fair value at the ${WELL}'s current or recent average price. Convert a smaller amount, or try again once the price has come back.`,
  capacity:
    'This is more than the Convert capacity available right now. Convert a smaller amount, or try again later.',
  againstPeg: `The ${WELL} is on the wrong side of peg for this Convert right now.`,
  slippage:
    'The price moved by more than your slippage tolerance. Try again, or raise the slippage tolerance.',
};

/**
 * Replaces an Unripe Well convert's revert with an Error that says what to do
 * about it. Any other error is returned as it is.
 *
 * @param isUnripeWellConvert Whether the convert that failed was between
 * Unripe Beans and Unripe LP. Only then is the Well's own slippage error, which
 * other converts can meet too, replaced.
 */
export const describeUnripeWellConvertError = (
  error: unknown,
  isUnripeWellConvert = false
) => {
  const revert = getUnripeWellConvertRevert(error, isUnripeWellConvert);
  return revert ? new Error(REVERT_MESSAGES[revert]) : error;
};
