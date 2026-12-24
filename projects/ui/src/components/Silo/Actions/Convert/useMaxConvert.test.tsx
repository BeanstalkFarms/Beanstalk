// @vitest-environment jsdom

import React from 'react';
import { act, render } from '@testing-library/react';
import { BeanstalkSDK, Token, TokenValue } from '@beanstalk/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import useMaxConvert, { UNRIPE_WELL_MAX_REFRESH_MS } from './useMaxConvert';

const getMaxConvertWithReason = vi.fn();

const makeToken = (symbol: string) => ({ symbol }) as unknown as Token;
const BEAN = makeToken('BEAN');
const WELL_LP = makeToken('BEANwstETH');
const urBEAN = makeToken('urBEAN');
const urLP = makeToken('urBEANwstETH');

vi.mock('~/lib/Txn', () => ({
  ConvertFarmStep: {
    getMaxConvertWithReason: (...args: unknown[]) =>
      getMaxConvertWithReason(...args),
    isUnripeWellConvert: (_sdk: unknown, tokenIn: Token, tokenOut: Token) =>
      [tokenIn.symbol, tokenOut.symbol].sort().join() === 'urBEAN,urBEANwstETH',
  },
}));

const sdk = {} as BeanstalkSDK;
const max = (amount: number, zeroMaxReason?: string) => ({
  maxAmountIn: TokenValue.fromHuman(amount, 6),
  zeroMaxReason,
});

const onRead = vi.fn();
/// What `onRead` was last given, as "amount" or "amount (reason)".
const lastRead = () => {
  const last = onRead.mock.calls[onRead.mock.calls.length - 1]?.[0];
  if (!last) return undefined;
  const amount = last.maxAmountIn.toHuman();
  return last.zeroMaxReason ? `${amount} (${last.zeroMaxReason})` : amount;
};

const Probe = (props: {
  tokenIn: Token;
  tokenOut?: Token;
  paused?: boolean;
}) => {
  useMaxConvert(sdk, props.tokenIn, props.tokenOut, !!props.paused, onRead);
  return null;
};

/// Lets pending promise callbacks run.
const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

const advance = (ms: number) =>
  act(async () => {
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
    await Promise.resolve();
  });

describe('useMaxConvert', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    getMaxConvertWithReason.mockReset();
    onRead.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads the maximum of any other pair once', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(500));
    render(<Probe tokenIn={WELL_LP} tokenOut={BEAN} />);
    await settle();

    expect(lastRead()).toBe('500');
    expect(getMaxConvertWithReason).toHaveBeenCalledWith(sdk, WELL_LP, BEAN);

    await advance(UNRIPE_WELL_MAX_REFRESH_MS * 6);
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(1);
  });

  it('does not read until an output token is chosen', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(500));
    render(<Probe tokenIn={urLP} />);
    await advance(UNRIPE_WELL_MAX_REFRESH_MS * 2);

    expect(getMaxConvertWithReason).not.toHaveBeenCalled();
  });

  it('keeps reading an Unripe Well maximum, so a 0 lifts by itself', async () => {
    // The Well's price is away from its average: nothing can be Converted yet.
    getMaxConvertWithReason.mockResolvedValue(max(0, 'priceMoved'));
    render(<Probe tokenIn={urLP} tokenOut={urBEAN} />);
    await settle();
    expect(lastRead()).toBe('0 (priceMoved)');

    await advance(UNRIPE_WELL_MAX_REFRESH_MS);
    await advance(UNRIPE_WELL_MAX_REFRESH_MS);
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(3);
    expect(lastRead()).toBe('0 (priceMoved)');

    // The price and its average are close enough again.
    getMaxConvertWithReason.mockResolvedValue(max(80096.3));
    await advance(UNRIPE_WELL_MAX_REFRESH_MS);
    expect(lastRead()).toBe('80096.3');

    // A trade moves the price away again.
    getMaxConvertWithReason.mockResolvedValue(max(0, 'priceMoved'));
    await advance(UNRIPE_WELL_MAX_REFRESH_MS);
    expect(lastRead()).toBe('0 (priceMoved)');
  });

  it('polls in the other direction too', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(0, 'peg'));
    render(<Probe tokenIn={urBEAN} tokenOut={urLP} />);
    await settle();
    await advance(UNRIPE_WELL_MAX_REFRESH_MS);

    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(2);
    expect(getMaxConvertWithReason).toHaveBeenLastCalledWith(sdk, urBEAN, urLP);
    expect(lastRead()).toBe('0 (peg)');
  });

  it('stops polling when the pair changes or the form goes away', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(100));
    const { rerender, unmount } = render(
      <Probe tokenIn={urLP} tokenOut={urBEAN} />
    );
    await settle();
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(1);

    // Chop instead: read once for the new pair, then no more.
    rerender(<Probe tokenIn={urLP} tokenOut={WELL_LP} />);
    await settle();
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(2);
    expect(getMaxConvertWithReason).toHaveBeenLastCalledWith(
      sdk,
      urLP,
      WELL_LP
    );
    await advance(UNRIPE_WELL_MAX_REFRESH_MS * 3);
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(2);

    // Back to the Unripe Well convert, then leave.
    rerender(<Probe tokenIn={urLP} tokenOut={urBEAN} />);
    await settle();
    await advance(UNRIPE_WELL_MAX_REFRESH_MS);
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(4);
    unmount();
    await advance(UNRIPE_WELL_MAX_REFRESH_MS * 3);
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(4);
  });

  it('drops a maximum that arrives for a pair no longer selected', async () => {
    let resolveUnripe: (value: unknown) => void = () => {};
    getMaxConvertWithReason.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveUnripe = resolve;
      })
    );
    const { rerender } = render(<Probe tokenIn={urLP} tokenOut={urBEAN} />);
    await settle();

    getMaxConvertWithReason.mockResolvedValue(max(7));
    rerender(<Probe tokenIn={urLP} tokenOut={WELL_LP} />);
    await settle();
    expect(lastRead()).toBe('7');

    // The slow answer for urLP to urBEAN lands after the switch.
    resolveUnripe(max(0, 'priceMoved'));
    await settle();
    expect(lastRead()).toBe('7');
    expect(onRead).toHaveBeenCalledTimes(1);
  });

  it('drops a slow read once a later one has started', async () => {
    let resolveFirst: (value: unknown) => void = () => {};
    getMaxConvertWithReason.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirst = resolve;
      })
    );
    render(<Probe tokenIn={urLP} tokenOut={urBEAN} />);
    await settle();

    getMaxConvertWithReason.mockResolvedValue(max(0, 'priceMoved'));
    await advance(UNRIPE_WELL_MAX_REFRESH_MS);
    expect(lastRead()).toBe('0 (priceMoved)');

    // The first read answers late, with a maximum from before the trade.
    resolveFirst(max(80096.3));
    await settle();
    expect(lastRead()).toBe('0 (priceMoved)');
  });

  it('waits while a Convert is submitted, then reads at once', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(100));
    const { rerender } = render(<Probe tokenIn={urLP} tokenOut={urBEAN} />);
    await settle();
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(1);

    rerender(<Probe tokenIn={urLP} tokenOut={urBEAN} paused />);
    await advance(UNRIPE_WELL_MAX_REFRESH_MS * 3);
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(1);

    // The Convert went through and moved the Well.
    getMaxConvertWithReason.mockResolvedValue(max(0, 'priceMoved'));
    rerender(<Probe tokenIn={urLP} tokenOut={urBEAN} />);
    await settle();
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(2);
    expect(lastRead()).toBe('0 (priceMoved)');

    await advance(UNRIPE_WELL_MAX_REFRESH_MS);
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(3);
  });
});
