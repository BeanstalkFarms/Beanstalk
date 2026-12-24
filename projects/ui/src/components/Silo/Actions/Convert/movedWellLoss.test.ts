import { describe, expect, it, vi } from 'vitest';
import { ethers } from 'ethers';
import { BeanstalkSDK, Token } from '@beanstalk/sdk';
import { QueryClient } from '@tanstack/react-query';
import { checkMovedWellLoss } from './movedWellLoss';

const lp = { address: '0x01', symbol: 'BEANwstETH', isLP: true } as Token;
const bean = { address: '0x02', symbol: 'BEAN', isLP: false } as Token;

const setUp = () => {
  const getMissingConvertOutput = vi.fn();
  const sdk = {
    contracts: { beanstalk: { getMissingConvertOutput } },
  } as unknown as BeanstalkSDK;
  const client = new QueryClient();
  const check = (loss: string) => {
    getMissingConvertOutput.mockResolvedValue(ethers.utils.parseEther(loss));
    return checkMovedWellLoss(sdk, client, lp, bean);
  };
  const checkUnread = () => {
    getMissingConvertOutput.mockRejectedValue(new Error('timeout'));
    return checkMovedWellLoss(sdk, client, lp, bean);
  };
  return { check, checkUnread };
};

describe('checkMovedWellLoss', () => {
  it('lets a Convert through that loses nothing', async () => {
    await expect(setUp().check('0')).resolves.toBeUndefined();
  });

  it('stops a Convert once if it would lose more than the form showed', async () => {
    const { check } = setUp();
    await expect(check('0.1034')).rejects.toThrow(
      'The price in the BEANwstETH Well just moved. This Convert would now lose about 10.34% of the Grown Stalk of your Deposit.'
    );
    // The form shows it now, and the Farmer submits again.
    await expect(check('0.1034')).resolves.toBeUndefined();
    await expect(check('0.05')).resolves.toBeUndefined();
    await expect(check('0.1034')).rejects.toThrow('10.34%');
  });

  it('keeps what the form showed when the loss cannot be read', async () => {
    const { check, checkUnread } = setUp();
    await expect(check('0.1034')).rejects.toThrow('10.34%');
    await expect(checkUnread()).resolves.toBeUndefined();
    // Still shown, so the same loss does not stop the Farmer a second time.
    await expect(check('0.1034')).resolves.toBeUndefined();
  });
});
