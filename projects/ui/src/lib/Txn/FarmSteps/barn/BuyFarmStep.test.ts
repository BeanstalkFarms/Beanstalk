import { TokenValue } from '@beanstalk/sdk';
import { BigNumber, ethers } from 'ethers';
import { describe, expect, it, vi } from 'vitest';
import { BuyFertilizerFarmStep } from './BuyFarmStep';

vi.mock('~/util/wagmi/Client', () => ({ default: { provider: undefined } }));

const price = TokenValue.fromHuman(4000, 6);
const amount = TokenValue.fromHuman(2, 18); // 8,000 Fertilizer at most

const getSdk = (getFertilizerOut: (wstETH: string) => Promise<any>) =>
  ({
    tokens: {
      ...Object.fromEntries(
        ['BEAN', 'ETH', 'WETH', 'WEETH', 'WBTC', 'USDC', 'USDT'].map(
          (symbol) => [symbol, { symbol, equals: () => false }]
        )
      ),
      WSTETH: {
        symbol: 'wstETH',
        equals: (token: any) => token.symbol === 'wstETH',
        fromBlockchain: (a: string) => TokenValue.fromBlockchain(a, 18),
      },
    },
    wells: {
      getWell: async () => ({
        addLiquidityQuote: async () => TokenValue.fromHuman(100, 18),
      }),
    },
    contracts: {
      beanstalk: {
        address: ethers.constants.AddressZero,
        getFertilizerOut,
        interface: new ethers.utils.Interface([
          'function mintFertilizer(uint256,uint256,uint256) payable returns (uint256)',
        ]),
      },
    },
  }) as any;

const issues = (fertilizer: number) =>
  vi.fn(async (_: string) => ({
    fertilizerAmountOut: BigNumber.from(fertilizer),
    lpAmountOut: BigNumber.from(1),
  }));

const getCall = async (sdk: any, slippage: number) => {
  const step = new BuyFertilizerFarmStep(sdk, ethers.constants.AddressZero);
  step.build(
    sdk.tokens.WSTETH,
    amount,
    '0' as any,
    { getTransferStep: () => ({ input: [] }) } as any,
    price,
    slippage,
    undefined,
    undefined
  );
  const [{ input }] = step.getFarmInput() as any;
  const generator = Array.isArray(input) ? input[0] : input;
  const { prepare } = await generator(amount.toBigNumber());
  const [wstETH, minFertilizer, minLP] =
    sdk.contracts.beanstalk.interface.decodeFunctionData(
      'mintFertilizer',
      prepare().callData
    );
  return { wstETH, minFertilizer: minFertilizer.toNumber(), minLP };
};

describe('BuyFertilizerFarmStep', () => {
  it('asks for the full amount less the slippage when Beanstalk issues it', async () => {
    const quote = issues(8000);
    const call = await getCall(getSdk(quote), 1);
    expect(quote).toHaveBeenCalledWith(amount.toBlockchain());
    expect(call.wstETH.eq(amount.toBigNumber())).toBe(true);
    expect(call.minFertilizer).toBe(7920);
  });

  it('allows the slippage when Beanstalk issues less', async () => {
    const call = await getCall(getSdk(issues(7000)), 1);
    expect(call.minFertilizer).toBe(6930);
  });

  it('never asks for more than the USD value', async () => {
    const call = await getCall(getSdk(issues(9000)), 0);
    expect(call.minFertilizer).toBe(8000);
  });

  it('asks for the full amount when the contract has no quote', async () => {
    const call = await getCall(
      getSdk(async () => {
        throw new Error('Diamond: Function does not exist');
      }),
      0
    );
    expect(call.minFertilizer).toBe(8000);
  });

  it('fails when the quote fails', async () => {
    const sdk = getSdk(async () => {
      throw new Error('timeout');
    });
    await expect(getCall(sdk, 1)).rejects.toThrow('timeout');
  });
});
