import { ethers } from 'ethers';

type BigNumber = ethers.BigNumber;

/** 100% in the precision of `maxGrownStalkLoss`. */
export const GROWN_STALK_LOSS_PRECISION = ethers.constants.WeiPerEther;

/**
 * Converts a slippage percentage to the whole basis points that 0x expects:
 * 0.05 (%) is 5. At least 1, as the SDK leaves out a 0 and 0x then uses its own
 * default, which is higher.
 */
export function toSlippageBps(slippage: number): number {
  return Math.max(Math.round(slippage * 100), 1);
}

/** What `pipelineConvert` returns. */
export type PipelineConvertResult = {
  fromAmount: BigNumber;
  /** The amount in the Deposit at `toStem`. */
  toAmount: BigNumber;
  fromBdv: BigNumber;
  /** The BDV of the Deposit at `toStem`. Does not include `germinatingBdv`. */
  toBdv: BigNumber;
  toStem: BigNumber;
};

export type PipelineConvertQuote = PipelineConvertResult & {
  fromStemTip: BigNumber;
  toStemTip: BigNumber;
  /**
   * BDV of the output above the BDV of the input. Beanstalk places it in a
   * second Deposit, which germinates.
   */
  germinatingBdv: BigNumber;
};

/**
 * Adds what `pipelineConvert` does not return.
 * @param depositedBdv the BDV that the farmer has Deposited of the target token:
 * before the first convert, and after each of them.
 */
export function toPipelineConvertQuotes(
  results: PipelineConvertResult[],
  depositedBdv: BigNumber[],
  fromStemTip: BigNumber,
  toStemTip: BigNumber
): PipelineConvertQuote[] {
  if (depositedBdv.length !== results.length + 1) {
    throw new Error('Expected the Deposited BDV before and after each convert');
  }
  return results.map((result, i) => ({
    ...result,
    fromStemTip,
    toStemTip,
    germinatingBdv: depositedBdv[i + 1].sub(depositedBdv[i]).sub(result.toBdv),
  }));
}

/**
 * The `maxGrownStalkLoss` to send with a convert: the loss that was quoted, and
 * `slippage` percent of the Grown Stalk that the quote keeps.
 *
 * Without it, a convert accepts any loss. Other converts in the same block can
 * increase the loss after the quote.
 */
export function getMaxGrownStalkLoss(
  quote: Pick<
    PipelineConvertQuote,
    'fromStemTip' | 'toStemTip' | 'fromBdv' | 'toBdv' | 'toStem'
  >,
  depositStem: BigNumber,
  slippage: number
): BigNumber {
  const before = quote.fromStemTip.sub(depositStem).mul(quote.fromBdv);
  // There is no Grown Stalk to lose.
  if (before.lte(0)) return GROWN_STALK_LOSS_PRECISION;

  const after = quote.toStemTip.sub(quote.toStem).mul(quote.toBdv);
  // `slippage` is a percentage with up to 4 decimals.
  const tolerance = Math.min(Math.max(Math.round(slippage * 1e4), 0), 1e6);
  // Rounded down, so the limit is never tighter than `slippage`.
  const kept = after
    .mul(1e6 - tolerance)
    .mul(GROWN_STALK_LOSS_PRECISION)
    .div(before.mul(1e6));

  if (kept.lte(0)) return GROWN_STALK_LOSS_PRECISION;
  if (kept.gte(GROWN_STALK_LOSS_PRECISION)) return ethers.constants.Zero;
  return GROWN_STALK_LOSS_PRECISION.sub(kept);
}
