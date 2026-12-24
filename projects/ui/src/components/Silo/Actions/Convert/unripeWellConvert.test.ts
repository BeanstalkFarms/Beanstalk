import BigNumber from 'bignumber.js';
import { BeanstalkSDK, Token, TokenValue } from '@beanstalk/sdk';
import { ethers } from 'ethers';
import { describe, expect, it, vi } from 'vitest';
import { parseError } from '~/util/Ledger';
import {
  checkUnripeWellMax,
  describeUnripeWellConvertError,
  unripeWellMaxExceededMessage,
  unripeWellNearMaxMessage,
  unripeWellZeroMaxMessage,
} from './unripeWellConvert';

const urBEAN = { symbol: 'urBEAN', displayDecimals: 2 } as unknown as Token;
const urLP = { symbol: 'urBEANwstETH', displayDecimals: 2 } as unknown as Token;

const messageOf = (error: unknown) => (error as Error).message;

describe('unripeWellZeroMaxMessage', () => {
  it('tells a price away from its average from having nothing to convert', () => {
    const priceMoved = unripeWellZeroMaxMessage('priceMoved', urLP, urBEAN);

    expect(priceMoved).toContain('BEANwstETH Well');
    expect(priceMoved).toContain(
      "has moved away from the Well's recent average price"
    );
    expect(priceMoved).toContain(
      'urBEANwstETH can be Converted to urBEAN once the two are within about 2% of each other again'
    );
    expect(priceMoved).toContain('This form checks again by itself.');
    expect(priceMoved).not.toContain('30 seconds');

    // On the wrong side of peg the form keeps the wording it has for every pair.
    expect(unripeWellZeroMaxMessage('peg', urLP, urBEAN)).toBeUndefined();
    expect(unripeWellZeroMaxMessage(undefined, urLP, urBEAN)).toBeUndefined();
  });

  it('says so while the contract has these converts paused', () => {
    expect(unripeWellZeroMaxMessage('paused', urBEAN, urLP)).toBe(
      'Converting urBEAN to urBEANwstETH is paused.'
    );
  });
});

describe('unripeWellNearMaxMessage', () => {
  it('describes the limit of one convert, not the distance to peg', () => {
    const message = unripeWellNearMaxMessage(
      new BigNumber('0.95'),
      new BigNumber('80096.296'),
      urLP
    );

    expect(message).toContain(
      'You are Converting 95% of the most that can be Converted in one transaction right now, about 80,096.3 urBEANwstETH.'
    );
    expect(message).toContain('several Converts');
    expect(message).toContain(
      "the next has to wait until the price in the BEANwstETH Well comes back or the Well's average price catches up"
    );
    expect(message).not.toContain('30 seconds');
    expect(message).not.toContain('to the peg');
  });
});

describe('unripeWellMaxExceededMessage', () => {
  it('gives the new maximum when it shrank below the amount', () => {
    expect(
      unripeWellMaxExceededMessage(
        new BigNumber('1234.5'),
        undefined,
        urLP,
        urBEAN
      )
    ).toBe(
      'The most urBEANwstETH that can be Converted in one transaction changed. It is now about 1,234.5 urBEANwstETH. Convert that or less.'
    );
  });

  it('gives the reason when the maximum fell to 0', () => {
    const zero = new BigNumber(0);

    expect(unripeWellMaxExceededMessage(zero, 'priceMoved', urLP, urBEAN)).toBe(
      unripeWellZeroMaxMessage('priceMoved', urLP, urBEAN)
    );
    expect(unripeWellMaxExceededMessage(zero, 'paused', urLP, urBEAN)).toBe(
      'Converting urBEANwstETH to urBEAN is paused.'
    );
    expect(unripeWellMaxExceededMessage(zero, 'peg', urLP, urBEAN)).toBe(
      'urBEANwstETH cannot be Converted to urBEAN right now.'
    );
    expect(unripeWellMaxExceededMessage(zero, undefined, urBEAN, urLP)).toBe(
      'urBEAN cannot be Converted to urBEANwstETH right now.'
    );
  });
});

describe('describeUnripeWellConvertError', () => {
  /// A failed gas estimate, as ethers v5 throws it.
  const gasEstimateRevert = (reason: string) =>
    Object.assign(new Error('cannot estimate gas; transaction may fail'), {
      code: 'UNPREDICTABLE_GAS_LIMIT',
      reason: `execution reverted: ${reason}`,
    });

  it("says so when the Well's price cannot be read", () => {
    const message = messageOf(
      describeUnripeWellConvertError(
        gasEstimateRevert('Convert: Barn Raise Well price unavailable')
      )
    );
    expect(message).toContain('could not be read, so this Convert was refused');
    expect(message).toContain('Try again later.');
  });

  it('says to convert less, or later, when the amount is too large', () => {
    expect(
      messageOf(
        describeUnripeWellConvertError(
          gasEstimateRevert('Convert: Unripe convert below fair value')
        )
      )
    ).toBe(
      "This is more than can be Converted in one transaction right now: it would get more than 1% less than its fair value at the BEANwstETH Well's current or recent average price. Convert a smaller amount, or try again once the price has come back."
    );
    expect(
      messageOf(
        describeUnripeWellConvertError(
          gasEstimateRevert('Convert: Unripe convert exceeds capacity')
        )
      )
    ).toContain('Convert a smaller amount, or try again later.');
  });

  it('explains the wrong side of peg, slippage and the pause', () => {
    expect(
      messageOf(
        describeUnripeWellConvertError(
          gasEstimateRevert('Convert: Unripe convert against capped deltaB')
        )
      )
    ).toBe(
      'The BEANwstETH Well is on the wrong side of peg for this Convert right now.'
    );
    expect(
      messageOf(
        describeUnripeWellConvertError(
          gasEstimateRevert('Convert: Unripe output below minimum')
        )
      )
    ).toContain('slippage tolerance');
    expect(
      messageOf(
        describeUnripeWellConvertError(
          gasEstimateRevert('Convert: Unripe Well conversions paused')
        )
      )
    ).toBe('Converts between Unripe Beans and Unripe LP are paused.');
  });

  it('reaches the transaction toast as its message', () => {
    const raw = gasEstimateRevert('Convert: Barn Raise Well price unavailable');

    // Without it the toast shows the contract's own words.
    expect(parseError(raw).message).toBe(
      'Convert: Barn Raise Well price unavailable'
    );
    expect(parseError(describeUnripeWellConvertError(raw)).message).toBe(
      'The price of the BEANwstETH Well could not be read, so this Convert was refused. Try again later.'
    );
  });

  it("explains the Well's own slippage error, for these converts only", () => {
    // SlippageOut(amountOut = 666293, minAmountOut = 666294), undecoded.
    const raw = {
      code: 3,
      message: 'execution reverted',
      data:
        '0xd58ad03f' +
        '00000000000000000000000000000000000000000000000000000000000a2ab5' +
        '00000000000000000000000000000000000000000000000000000000000a2ab6',
    };

    expect(
      (describeUnripeWellConvertError(raw, true) as Error).message
    ).toContain('slippage tolerance');
    expect(describeUnripeWellConvertError(raw, false)).toBe(raw);
    expect(describeUnripeWellConvertError(raw)).toBe(raw);
  });

  it('leaves every other error as it is', () => {
    const rejected = { code: 4001, message: 'User rejected the request.' };
    const other = gasEstimateRevert('Convert: Not enough tokens removed.');
    const validation = new Error('Wallet connection required');

    expect(describeUnripeWellConvertError(rejected)).toBe(rejected);
    expect(describeUnripeWellConvertError(other)).toBe(other);
    expect(describeUnripeWellConvertError(validation)).toBe(validation);
  });
});

describe('checkUnripeWellMax', () => {
  const makeToken = (address: string, symbol: string) =>
    ({
      address,
      symbol,
      displayDecimals: 2,
      amount: (value: string | number) => TokenValue.fromHuman(value, 6),
      equals: (other: Token) => address === other.address,
      fromBlockchain: (value: ethers.BigNumber) =>
        TokenValue.fromBlockchain(value, 6),
    }) as unknown as Token;

  const BEAN = makeToken('0xb1', 'BEAN');
  const WELL_LP = makeToken('0xb2', 'BEANwstETH');
  const UNRIPE_BEAN = makeToken('0xb3', 'urBEAN');
  const UNRIPE_LP = makeToken('0xb4', 'urBEANwstETH');

  /// `unripeMax` and `toPeg` are what getMaxAmountIn returns for the Unripe
  /// pair and for the Ripe pair of the same Well.
  const makeSdk = (unripeMax: number, toPeg = 0) => {
    const getMaxAmountIn = vi.fn(async (from: string) =>
      ethers.BigNumber.from(
        from === UNRIPE_LP.address || from === UNRIPE_BEAN.address
          ? unripeMax
          : toPeg
      )
    );
    const sdk = {
      contracts: {
        beanstalk: {
          getMaxAmountIn,
          getAmountOut: vi.fn().mockResolvedValue(ethers.BigNumber.from(1)),
        },
      },
      tokens: {
        BEAN,
        BEAN_WSTETH_WELL_LP: WELL_LP,
        UNRIPE_BEAN,
        UNRIPE_BEAN_WSTETH: UNRIPE_LP,
      },
    } as unknown as BeanstalkSDK;
    return { sdk, getMaxAmountIn };
  };

  it('lets an amount within the maximum just read go ahead', async () => {
    const { sdk, getMaxAmountIn } = makeSdk(80_096_300000);
    const onExceeded = vi.fn();

    await checkUnripeWellMax(
      sdk,
      UNRIPE_LP,
      UNRIPE_BEAN,
      UNRIPE_LP.amount('80096.3'),
      onExceeded
    );

    expect(getMaxAmountIn).toHaveBeenCalledWith(
      UNRIPE_LP.address,
      UNRIPE_BEAN.address
    );
    expect(onExceeded).not.toHaveBeenCalled();
  });

  it('stops an amount above a maximum that shrank', async () => {
    // A trade moved the Well towards peg since the form read 80,096.3.
    const { sdk } = makeSdk(51_000_000000);
    const onExceeded = vi.fn();

    await expect(
      checkUnripeWellMax(
        sdk,
        UNRIPE_LP,
        UNRIPE_BEAN,
        UNRIPE_LP.amount('80096.3'),
        onExceeded
      )
    ).rejects.toThrow(
      'It is now about 51,000 urBEANwstETH. Convert that or less.'
    );

    expect(onExceeded).toHaveBeenCalledTimes(1);
    expect(onExceeded.mock.calls[0][0].maxAmountIn.toHuman()).toBe('51000');
    expect(onExceeded.mock.calls[0][0].zeroMaxReason).toBeUndefined();
  });

  it("stops with the reason when the Well's price is away from its average", async () => {
    const { sdk } = makeSdk(0, 5_000_000000);
    const onExceeded = vi.fn();

    await expect(
      checkUnripeWellMax(
        sdk,
        UNRIPE_BEAN,
        UNRIPE_LP,
        UNRIPE_BEAN.amount(10),
        onExceeded
      )
    ).rejects.toThrow(
      'urBEAN can be Converted to urBEANwstETH once the two are within about 2% of each other again'
    );

    expect(onExceeded.mock.calls[0][0].zeroMaxReason).toBe('priceMoved');
  });

  it('stops without "try again" when the Well is past peg', async () => {
    const { sdk } = makeSdk(0, 0);
    const onExceeded = vi.fn();

    await expect(
      checkUnripeWellMax(
        sdk,
        UNRIPE_LP,
        UNRIPE_BEAN,
        UNRIPE_LP.amount(10),
        onExceeded
      )
    ).rejects.toThrow('urBEANwstETH cannot be Converted to urBEAN right now.');

    expect(onExceeded.mock.calls[0][0].zeroMaxReason).toBe('peg');
  });

  it('does not read anything for other pairs', async () => {
    const { sdk, getMaxAmountIn } = makeSdk(0);
    const onExceeded = vi.fn();

    // A Chop convert and a Ripe convert through the same Well.
    await checkUnripeWellMax(
      sdk,
      UNRIPE_LP,
      WELL_LP,
      UNRIPE_LP.amount(1_000_000),
      onExceeded
    );
    await checkUnripeWellMax(
      sdk,
      WELL_LP,
      BEAN,
      WELL_LP.amount(1_000_000),
      onExceeded
    );

    expect(getMaxAmountIn).not.toHaveBeenCalled();
    expect(onExceeded).not.toHaveBeenCalled();
  });
});
