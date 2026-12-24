import { BeanstalkSDK, Deposit, Token, TokenValue } from '@beanstalk/sdk';
import { ethers } from 'ethers';
import { describe, expect, it, vi } from 'vitest';
import PlantAndDoX from '~/lib/Txn/Interface/PlantAndDoX';
import { WithdrawFarmStep } from '~/lib/Txn/FarmSteps/silo/WithdrawFarmStep';

const ACCOUNT = '0x00000000000000000000000000000000000A11cE';
const STALK_PER_BEAN = 1e10;

// Stems of the Arbitrum Diamond at block 532733515.
const STEM_TIP = ethers.BigNumber.from('160170326290');
const GERMINATING_STEM = ethers.BigNumber.from('160163971113');

const BEAN = {
  amount: (value: string | number) => TokenValue.fromHuman(value, 6),
  getStalk: (bdv: TokenValue) =>
    TokenValue.fromBlockchain(bdv.toBigNumber().mul(STALK_PER_BEAN), 16),
  getSeeds: (bdv: TokenValue) =>
    TokenValue.fromBlockchain(bdv.toBigNumber(), 6),
  equals: (other: unknown) => other === BEAN,
} as unknown as Token;

const STALK = {
  amount: (value: string | number) => TokenValue.fromHuman(value, 16),
  fromBlockchain: (value: ethers.BigNumber) =>
    TokenValue.fromBlockchain(value, 16),
};

/// A Diamond whose `plant()` returns `stem` for the Stem of the Planted Deposit.
const sdkPlantingAt = (stem: ethers.BigNumber) => {
  const plant = vi
    .fn()
    .mockResolvedValue([ethers.BigNumber.from(1_000e6), stem]);
  const connect = vi.fn().mockReturnValue({ callStatic: { plant } });
  const provider = { provider: true };
  const sdk = {
    provider,
    tokens: { BEAN, STALK },
    contracts: { beanstalk: { connect } },
  } as unknown as BeanstalkSDK;
  return { sdk, plant, connect, provider };
};

const earned = BEAN.amount(1000);

describe('PlantAndDoX', () => {
  it('reads the Stem from a static call to plant() from the account', async () => {
    const stem = GERMINATING_STEM.sub(1);
    const { sdk, plant, connect, provider } = sdkPlantingAt(stem);

    const result = await PlantAndDoX.fetchPlantStem(sdk, ACCOUNT);

    expect(result.eq(stem)).toBe(true);
    expect(connect).toHaveBeenCalledWith(provider);
    expect(plant).toHaveBeenCalledWith({ from: ACCOUNT });
  });

  it('puts the crate at the highest non-Germinating Stem with its Grown Stalk', async () => {
    const { sdk } = sdkPlantingAt(GERMINATING_STEM.sub(1));
    const stem = await PlantAndDoX.fetchPlantStem(sdk, ACCOUNT);
    const plant = new PlantAndDoX(sdk, earned, stem, STEM_TIP);

    const crate = plant.makePlantCrate();
    const grown = earned.toBigNumber().mul(STEM_TIP.sub(stem));
    const base = earned.toBigNumber().mul(STALK_PER_BEAN);

    expect(crate.stem.eq(GERMINATING_STEM.sub(1))).toBe(true);
    expect(crate.stem.lt(STEM_TIP)).toBe(true);
    expect(crate.isGerminating).toBe(false);
    expect(crate.amount.eq(earned)).toBe(true);
    expect(crate.bdv.eq(earned)).toBe(true);
    expect(grown.gt(0)).toBe(true);
    expect(crate.stalk.grown.toBigNumber().eq(grown)).toBe(true);
    expect(crate.stalk.base.toBigNumber().eq(base)).toBe(true);
    expect(crate.stalk.total.toBigNumber().eq(base.add(grown))).toBe(true);

    const crateBN = plant.makePlantCrateBN();
    expect(crateBN.stem.eq(stem)).toBe(true);
    expect(crateBN.amount.toString()).toBe('1000');
    expect(crateBN.stalk.grown.toString()).toBe(crate.stalk.grown.toHuman());
    expect(crateBN.stalk.total.toString()).toBe(crate.stalk.total.toHuman());
    expect(crateBN.isGerminating).toBe(false);
  });

  it('puts the crate at the Stem Tip with no Grown Stalk while plant() still Plants there', async () => {
    const { sdk } = sdkPlantingAt(STEM_TIP);
    const stem = await PlantAndDoX.fetchPlantStem(sdk, ACCOUNT);
    const plant = new PlantAndDoX(sdk, earned, stem, STEM_TIP);

    const crate = plant.makePlantCrate();

    expect(crate.stem.eq(STEM_TIP)).toBe(true);
    expect(crate.stalk.grown.toBigNumber().isZero()).toBe(true);
    expect(crate.stalk.total.eq(crate.stalk.base)).toBe(true);
    expect(plant.makePlantCrateBN().stalk.grown.toString()).toBe('0');
  });

  it('withdraws the Planted Beans from the Stem plant() returned', async () => {
    const { sdk } = sdkPlantingAt(GERMINATING_STEM.sub(1));
    const stem = await PlantAndDoX.fetchPlantStem(sdk, ACCOUNT);
    const plant = new PlantAndDoX(sdk, earned, stem, STEM_TIP);
    const existing = { stem: ethers.BigNumber.from(1) } as unknown as Deposit;
    const calculateWithdraw = vi.fn().mockReturnValue({ crates: [] });

    WithdrawFarmStep.calculateWithdraw(
      { calculateWithdraw } as unknown as BeanstalkSDK['silo']['siloWithdraw'],
      BEAN,
      [existing],
      BEAN.amount(50),
      44149,
      plant
    );

    const [, amount, crates] = calculateWithdraw.mock.calls[0];
    expect(amount.eq(BEAN.amount(1050))).toBe(true);
    expect(crates).toHaveLength(2);
    expect(crates[0]).toBe(existing);
    expect(crates[1].stem.eq(GERMINATING_STEM.sub(1))).toBe(true);
    expect(crates[1].amount.eq(earned)).toBe(true);
  });
});
