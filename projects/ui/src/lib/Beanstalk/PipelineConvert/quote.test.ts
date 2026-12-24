import { ethers } from 'ethers';
import { describe, expect, it } from 'vitest';
import {
  getMaxGrownStalkLoss,
  GROWN_STALK_LOSS_PRECISION,
  PipelineConvertResult,
  toPipelineConvertQuotes,
} from './quote';

const bn = ethers.BigNumber.from;
const E18 = GROWN_STALK_LOSS_PRECISION;

const result = (
  overrides: Partial<PipelineConvertResult> = {}
): PipelineConvertResult => ({
  fromAmount: bn(1),
  toAmount: bn(1),
  fromBdv: bn(1_000e6),
  toBdv: bn(1_000e6),
  toStem: bn(0),
  ...overrides,
});

/** What the contract requires to be kept. See `PipelineConvertFacet`. */
const requiredGrownStalk = (
  grown: ethers.BigNumber,
  maxLoss: ethers.BigNumber
) => {
  const x = grown.mul(E18.sub(maxLoss));
  return x.div(E18).add(x.mod(E18).gt(0) ? 1 : 0);
};

describe('getMaxGrownStalkLoss', () => {
  // The Deposit has 100 stems of Grown Stalk per BDV.
  const depositStem = bn(900);
  const quote = (kept: number, overrides = {}) => ({
    ...result({ toStem: bn(5_000 - kept), ...overrides }),
    fromStemTip: bn(1_000),
    toStemTip: bn(5_000),
  });

  it('allows only the slippage if the quote loses nothing', () => {
    expect(getMaxGrownStalkLoss(quote(100), depositStem, 0.1)).toEqual(
      E18.div(1_000)
    );
    expect(getMaxGrownStalkLoss(quote(100), depositStem, 0)).toEqual(bn(0));
  });

  it('adds the slippage to the loss that was quoted', () => {
    // Keeps 50%, and 1% of that can be lost on top.
    expect(getMaxGrownStalkLoss(quote(50), depositStem, 1)).toEqual(
      E18.mul(505).div(1_000)
    );
  });

  it('counts BDV that is lost', () => {
    // Keeps all 100 stems, on half of the BDV.
    expect(
      getMaxGrownStalkLoss(quote(100, { toBdv: bn(500e6) }), depositStem, 0)
    ).toEqual(E18.div(2));
  });

  it('accepts any loss only if the quote keeps nothing', () => {
    expect(getMaxGrownStalkLoss(quote(0), depositStem, 1)).toEqual(E18);
    expect(getMaxGrownStalkLoss(quote(1), depositStem, 1).lt(E18)).toBe(true);
  });

  it('accepts a Deposit without Grown Stalk', () => {
    expect(getMaxGrownStalkLoss(quote(0), bn(1_000), 1)).toEqual(E18);
  });

  it('is never negative', () => {
    expect(getMaxGrownStalkLoss(quote(101), depositStem, 0)).toEqual(bn(0));
  });

  it('lets the quoted convert through without slippage', () => {
    // Numbers of the size used onchain, which do not divide evenly.
    const tip = bn('135484716842');
    const stem = bn('-28463102931');
    const fromBdv = bn('1234567891');
    const toBdv = bn('1203334567');
    const grown = tip.sub(stem).mul(fromBdv);
    // The contract rounds the stem of the new Deposit down.
    const kept = grown.mul(toBdv).div(fromBdv).mul(505).div(1_000);
    const toStemTip = bn('98765432109');
    const toStem = toStemTip.sub(kept.div(toBdv));

    const maxLoss = getMaxGrownStalkLoss(
      { fromStemTip: tip, toStemTip, fromBdv, toBdv, toStem },
      stem,
      0
    );
    expect(requiredGrownStalk(grown, maxLoss).lte(kept)).toBe(true);
    // Losing another 0.01% is refused.
    expect(
      requiredGrownStalk(grown, maxLoss).gt(kept.mul(9_999).div(10_000))
    ).toBe(true);
  });
});

describe('toPipelineConvertQuotes', () => {
  it('finds the BDV that germinates in a second Deposit', () => {
    // 2,000 BDV was Deposited before. The first convert turns 1,000 BDV into
    // 1,500, the second loses BDV.
    const quotes = toPipelineConvertQuotes(
      [result(), result({ toBdv: bn(900e6) })],
      [bn(2_000e6), bn(3_500e6), bn(4_400e6)],
      bn(1),
      bn(2)
    );
    expect(quotes.map((q) => q.germinatingBdv.toString())).toEqual([
      '500000000',
      '0',
    ]);
    expect(quotes[0].fromStemTip).toEqual(bn(1));
    expect(quotes[0].toStemTip).toEqual(bn(2));
  });

  it('throws if a convert or a BDV is missing', () => {
    expect(() =>
      toPipelineConvertQuotes([result()], [bn(0)], bn(1), bn(2))
    ).toThrow();
  });
});
