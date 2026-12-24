// @vitest-environment jsdom

import React from 'react';
import { act, render, screen } from '@testing-library/react';
import BigNumber from 'bignumber.js';
import { ethers } from 'ethers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import usePlantStem from './usePlantStem';

const fetchPlantStem = vi.fn();
let account: string | undefined;
let season: BigNumber;

vi.mock('~/lib/Txn', () => ({
  PlantAndDoX: {
    fetchPlantStem: (...args: unknown[]) => fetchPlantStem(...args),
  },
}));
vi.mock('~/hooks/sdk', () => {
  const sdk = { chainId: 42161 };
  return { default: () => sdk };
});
vi.mock('~/hooks/ledger/useAccount', () => ({ default: () => account }));
vi.mock('~/hooks/beanstalk/useSeason', () => ({ default: () => season }));

const ALICE = '0x00000000000000000000000000000000000a11ce';
const stem = (value: number) => ethers.BigNumber.from(value);

const Probe = (props: { enabled: boolean; stemTip: number | null }) => {
  const value = usePlantStem(
    props.enabled,
    props.stemTip === null ? null : stem(props.stemTip)
  );
  return <output>{value ? `stem ${value.toString()}` : 'no stem'}</output>;
};

/// Lets pending promise callbacks run.
const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

describe('usePlantStem', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchPlantStem.mockReset();
    account = ALICE;
    season = new BigNumber(44149);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the Stem plant() reports for the account', async () => {
    fetchPlantStem.mockResolvedValue(stem(899));
    render(<Probe enabled stemTip={1000} />);

    expect(screen.getByText('no stem')).toBeTruthy();
    await settle();

    expect(screen.getByText('stem 899')).toBeTruthy();
    expect(fetchPlantStem).toHaveBeenCalledTimes(1);
    expect(fetchPlantStem.mock.calls[0][1]).toBe(ALICE);
  });

  it('does not read without Earned Beans, an account or a Stem Tip', async () => {
    fetchPlantStem.mockResolvedValue(stem(899));

    const { rerender } = render(<Probe enabled={false} stemTip={1000} />);
    await settle();
    rerender(<Probe enabled stemTip={null} />);
    await settle();
    account = undefined;
    rerender(<Probe enabled stemTip={1000} />);
    await settle();

    expect(screen.getByText('no stem')).toBeTruthy();
    expect(fetchPlantStem).not.toHaveBeenCalled();
  });

  it('withholds the Stem of the last Season until the new one is read', async () => {
    fetchPlantStem.mockResolvedValueOnce(stem(899));
    const { rerender } = render(<Probe enabled stemTip={1000} />);
    await settle();
    expect(screen.getByText('stem 899')).toBeTruthy();

    let resolve: (value: ethers.BigNumber) => void = () => {};
    fetchPlantStem.mockReturnValueOnce(
      new Promise<ethers.BigNumber>((r) => {
        resolve = r;
      })
    );
    season = new BigNumber(44150);
    rerender(<Probe enabled stemTip={1100} />);

    expect(screen.getByText('no stem')).toBeTruthy();

    resolve(stem(999));
    await settle();
    expect(screen.getByText('stem 999')).toBeTruthy();
    expect(fetchPlantStem).toHaveBeenCalledTimes(2);
  });

  it('drops a read that another account started', async () => {
    let resolveAlice: (value: ethers.BigNumber) => void = () => {};
    fetchPlantStem.mockReturnValueOnce(
      new Promise<ethers.BigNumber>((r) => {
        resolveAlice = r;
      })
    );
    const { rerender } = render(<Probe enabled stemTip={1000} />);

    fetchPlantStem.mockResolvedValueOnce(stem(777));
    account = '0x0000000000000000000000000000000000000b0b';
    rerender(<Probe enabled stemTip={1000} />);
    await settle();
    expect(screen.getByText('stem 777')).toBeTruthy();

    resolveAlice(stem(899));
    await settle();
    expect(screen.getByText('stem 777')).toBeTruthy();
  });

  it('retries a failed read and returns no Stem if every attempt fails', async () => {
    fetchPlantStem.mockRejectedValue(new Error('rpc down'));
    render(<Probe enabled stemTip={1000} />);

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      // eslint-disable-next-line no-await-in-loop
      await settle();
      expect(fetchPlantStem).toHaveBeenCalledTimes(attempt);
      expect(screen.getByText('no stem')).toBeTruthy();
      act(() => {
        vi.advanceTimersByTime(3000);
      });
    }

    await settle();
    expect(fetchPlantStem).toHaveBeenCalledTimes(3);
    expect(screen.getByText('no stem')).toBeTruthy();
  });

  it('returns the Stem once a retry succeeds', async () => {
    fetchPlantStem
      .mockRejectedValueOnce(new Error('rpc down'))
      .mockResolvedValueOnce(stem(899));
    render(<Probe enabled stemTip={1000} />);

    await settle();
    expect(screen.getByText('no stem')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    await settle();

    expect(screen.getByText('stem 899')).toBeTruthy();
  });
});
