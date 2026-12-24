import { BeanstalkSDK, BasinWell, Deposit, TokenValue } from '@beanstalk/sdk';
import { multicall } from '@wagmi/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PipelineConvert } from './PipelineConvert';

vi.mock('@wagmi/core', () => ({ multicall: vi.fn() }));
vi.mock('~/util/wagmi/config', () => ({ config: {} }));
vi.mock('~/util/wagmi/Client', () => ({ default: { provider: undefined } }));

const E18 = 10n ** 18n;

const makeToken = (address: string, decimals: number) => ({
  address,
  symbol: address,
  fromHuman: (v: string | number) => TokenValue.fromHuman(v, decimals),
  fromBlockchain: (v: string | bigint) =>
    TokenValue.fromBlockchain(v.toString(), decimals),
});

const makeWell = (name: string, nonBean: ReturnType<typeof makeToken>) =>
  ({
    name,
    address: name,
    lpToken: makeToken(`${name}-LP`, 18),
    tokens: [makeToken('BEAN', 6), nonBean],
    getBeanWellTokenIndexes: () => ({ bean: 0, nonBean: 1 }),
  }) as unknown as BasinWell;

describe('PipelineConvert.fetchEq2Eq', () => {
  const source = makeWell('source', makeToken('WETH', 18));
  const target = makeWell('target', makeToken('WSTETH', 18));
  const deposit = {
    amount: TokenValue.fromHuman(1, 18),
  } as unknown as Deposit<TokenValue>;
  const quote = vi.fn();
  const buildPipe = vi.spyOn(PipelineConvert, 'buildEq2EqAdvancedPipe');

  const fetch = (slippage: number, deposits = [deposit]) =>
    new PipelineConvert({
      chainId: 42161,
      pools: {
        whitelistedPools: new Map([
          ['source', 1],
          ['target', 1],
        ]),
      },
      silo: {
        siloConvert: { calculateConvert: () => ({ crates: deposits }) },
      },
      contracts: { pipeline: { address: 'pipeline' } },
      zeroX: { quote },
    } as unknown as BeanstalkSDK).fetchEq2Eq(
      source,
      target,
      deposits,
      TokenValue.fromHuman(1, 18),
      slippage
    );

  beforeEach(() => {
    quote.mockReset().mockResolvedValue([{ buyAmount: E18.toString() }]);
    buildPipe.mockReset().mockReturnValue([]);
    vi.mocked(multicall)
      .mockReset()
      // Removing liquidity gives 1,000 BEAN and 1 WETH.
      .mockResolvedValueOnce([[1_000_000_000n, E18]])
      // Adding it to the target Well gives 100 LP.
      .mockResolvedValueOnce([100n * E18]);
  });

  it.each([
    // [setting in %, least BEAN and WETH removed, basis points sent to 0x, least LP added]
    [0.05, ['999.5', '0.9995'], 5, '99.95'],
    [0.07, ['999.3', '0.9993'], 7, '99.93'],
    [0.29, ['997.1', '0.9971'], 29, '99.71'],
    [1, ['990', '0.99'], 100, '99'],
    [0, ['1000', '1'], 1, '100'],
  ])(
    'uses a slippage of %s%% for each step',
    async (slippage, min, bps, lp) => {
      await fetch(slippage);
      const { source: removed, target: added } = buildPipe.mock.calls[0][0];
      expect(removed.minAmountsOut.map((v) => v.toHuman())).toEqual(min);
      expect(quote.mock.calls[0][0][0].slippageBps).toBe(bps);
      expect(added.amountOut.toHuman()).toBe(lp);
    }
  );

  it('converts several deposits one after the other', async () => {
    const deposits = [deposit, deposit, deposit];
    // Each deposit removes 1,000 BEAN and 1 WETH, and swaps that for 2 WSTETH.
    const buyAmount = (2n * E18).toString();
    quote.mockResolvedValue(deposits.map(() => ({ buyAmount })));
    vi.mocked(multicall)
      .mockReset()
      .mockResolvedValueOnce(deposits.map(() => [1_000_000_000n, E18]))
      // The LP for the total after each step. Later steps give less.
      .mockResolvedValueOnce([100n * E18, 199n * E18, 297n * E18]);

    const { results, amountOut } = await fetch(1, deposits);

    // All of each swap is added, on top of the deposits before it.
    const { contracts } = vi.mocked(multicall).mock.calls[1][1];
    expect(contracts.map((c) => c.args)).toEqual([
      [[1_000_000_000n, 2n * E18]],
      [[2_000_000_000n, 4n * E18]],
      [[3_000_000_000n, 6n * E18]],
    ]);
    expect(results.map((r) => r.amountOut.toHuman())).toEqual([
      '100',
      '99',
      '98',
    ]);
    expect(amountOut.toHuman()).toBe('297');
    expect(
      buildPipe.mock.calls.map(([p]) => p.target.amountOut.toHuman())
    ).toEqual(['99', '98.01', '97.02']);
  });
});
