import { BeanstalkSDK, Token, TokenValue } from '@beanstalk/sdk';
import BigNumber from 'bignumber.js';
import { ethers } from 'ethers';
import { describe, expect, it, vi } from 'vitest';
import { EnrootFarmStep } from '~/lib/Txn/FarmSteps/silo/EnrootFarmStep';
import {
  FarmerSiloTokenBalance,
  LegacyDepositCrate,
} from '~/state/farmer/silo';
import { selectCratesForEnrootNew } from '~/util/Crates';

const UNRIPE = '0x1BEA054dddBca12889e07B3E076f511Bf1d27543';

const token = {
  address: UNRIPE,
  fromHuman: (value: string) => TokenValue.fromHuman(value, 6),
} as unknown as Token;

const crate = (stem: number, bdv: number, isGerminating: boolean) =>
  ({
    stem: ethers.BigNumber.from(stem),
    amount: new BigNumber(10),
    bdv: new BigNumber(bdv),
    isGerminating,
  }) as unknown as LegacyDepositCrate;

// At 0.5 BDV per token, a Deposit of 10 is worth 5 BDV.
const getBDV = () => new BigNumber(0.5);
const enrootable = crate(-4_000_000, 1, false);
const germinating = crate(0, 1, true);
const noIncrease = crate(-2_000_000, 6, false);
const balances = {
  [UNRIPE]: { deposited: { crates: [enrootable, germinating, noIncrease] } },
} as unknown as Record<string, FarmerSiloTokenBalance>;

describe('Enroot crate selection', () => {
  it('skips germinating Deposits when encoding the Enroot', () => {
    const encodeFunctionData = vi.fn().mockReturnValue('0xenroot');
    const sdk = {
      tokens: { unripeTokens: new Set([token]) },
      contracts: { beanstalk: { interface: { encodeFunctionData } } },
    } as unknown as BeanstalkSDK;

    const selected = selectCratesForEnrootNew(sdk, balances, getBDV as any);

    expect(selected[UNRIPE].crates).toEqual([enrootable]);
    expect(encodeFunctionData).toHaveBeenCalledTimes(1);
    expect(encodeFunctionData.mock.calls[0][0]).toBe('enrootDeposit');
    expect(encodeFunctionData.mock.calls[0][1][1]).toBe('-4000000');
  });

  it('selects nothing when the only Deposit with a BDV increase is germinating', () => {
    const sdk = {
      tokens: { unripeTokens: new Set([token]) },
      contracts: { beanstalk: { interface: { encodeFunctionData: vi.fn() } } },
    } as unknown as BeanstalkSDK;
    const onlyGerminating = {
      [UNRIPE]: { deposited: { crates: [germinating] } },
    } as unknown as Record<string, FarmerSiloTokenBalance>;

    expect(
      selectCratesForEnrootNew(sdk, onlyGerminating, getBDV as any)
    ).toEqual({});
  });

  it('EnrootFarmStep.pickUnripeCrates skips germinating Deposits', () => {
    const picked = EnrootFarmStep.pickUnripeCrates(
      new Set([token]) as any,
      balances,
      getBDV
    );
    expect(picked[UNRIPE]).toEqual([enrootable]);
  });
});
