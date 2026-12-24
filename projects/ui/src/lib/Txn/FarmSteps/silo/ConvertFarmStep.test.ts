import { BeanstalkSDK, Deposit, Token, TokenValue } from '@beanstalk/sdk';
import { ethers } from 'ethers';
import { describe, expect, it, vi } from 'vitest';
import { ConvertFarmStep, getUnripeWellConvertRevert } from './ConvertFarmStep';

const makeToken = (address: string) =>
  ({
    address,
    amount: (value: string | number) => TokenValue.fromHuman(value, 6),
    equals: (other: Token) =>
      address.toLowerCase() === other.address.toLowerCase(),
    fromBlockchain: (value: string | number | ethers.BigNumber) =>
      TokenValue.fromBlockchain(value, 6),
  }) as unknown as Token;

describe('ConvertFarmStep', () => {
  it('quotes urLP to urBEAN with getAmountOut, not a static convert', async () => {
    const tokenIn = makeToken('0x0000000000000000000000000000000000000001');
    const tokenOut = makeToken('0x0000000000000000000000000000000000000002');
    const amountIn = tokenIn.amount(1);
    const quotedAmountOut = tokenOut.amount('2.4');
    const crate = {
      stem: ethers.BigNumber.from(123),
      amount: amountIn,
    } as unknown as Deposit;

    const calculateConvert = vi.fn().mockReturnValue({
      amount: amountIn,
      crates: [crate],
    });
    const calculateEncoding = vi.fn().mockReturnValue('0xencoded');
    const getAmountOut = vi
      .fn()
      .mockResolvedValue(quotedAmountOut.toBlockchain());
    // A convert reverts while the Barn Raise Well's price is away from its
    // Pump's. The quote must not depend on it.
    const convert = vi
      .fn()
      .mockRejectedValue(new Error('Convert: Unripe convert below fair value'));
    const encodeFunctionData = vi.fn().mockReturnValue('0xfinal');

    const sdk = {
      contracts: {
        beanstalk: {
          callStatic: { convert },
          getAmountOut,
          interface: { encodeFunctionData },
        },
      },
      silo: {
        siloConvert: {
          calculateConvert,
          calculateEncoding,
        },
      },
      tokens: {
        UNRIPE_BEAN_WSTETH: tokenIn,
        UNRIPE_BEAN: tokenOut,
      },
    } as unknown as BeanstalkSDK;

    const result = await ConvertFarmStep._handleConversion(
      sdk,
      [crate],
      tokenIn,
      tokenOut,
      amountIn,
      1,
      1
    );

    expect(result.minAmountOut.toHuman()).toBe('2.376');
    expect(getAmountOut).toHaveBeenCalledWith(
      tokenIn.address,
      tokenOut.address,
      '1000000'
    );
    expect(convert).not.toHaveBeenCalled();
    expect(calculateEncoding).not.toHaveBeenCalled();

    expect(result.getEncoded()).toBe('0xfinal');
    expect(calculateEncoding).toHaveBeenCalledTimes(1);
    const executionMinimum = calculateEncoding.mock.calls[0][3] as TokenValue;
    expect(executionMinimum.toBlockchain()).toBe('2376000');
    expect(encodeFunctionData).toHaveBeenCalledWith('convert', [
      '0xencoded',
      ['123'],
      ['1000000'],
    ]);
  });

  it('continues to quote other convert routes with getAmountOut', async () => {
    const unripeLp = makeToken('0x0000000000000000000000000000000000000001');
    const unripeBean = makeToken('0x0000000000000000000000000000000000000002');
    const tokenIn = makeToken('0x0000000000000000000000000000000000000003');
    const tokenOut = makeToken('0x0000000000000000000000000000000000000004');
    const amountIn = tokenIn.amount(1);
    const quotedAmountOut = tokenOut.amount('2.4');
    const crate = {
      stem: ethers.BigNumber.from(123),
      amount: amountIn,
    } as unknown as Deposit;

    const getAmountOut = vi
      .fn()
      .mockResolvedValue(quotedAmountOut.toBlockchain());
    const convert = vi.fn();
    const sdk = {
      contracts: {
        beanstalk: {
          callStatic: { convert },
          getAmountOut,
        },
      },
      silo: {
        siloConvert: {
          calculateConvert: vi.fn().mockReturnValue({
            amount: amountIn,
            crates: [crate],
          }),
        },
      },
      tokens: {
        UNRIPE_BEAN_WSTETH: unripeLp,
        UNRIPE_BEAN: unripeBean,
      },
    } as unknown as BeanstalkSDK;

    const result = await ConvertFarmStep._handleConversion(
      sdk,
      [crate],
      tokenIn,
      tokenOut,
      amountIn,
      1,
      1
    );

    expect(result.minAmountOut.toHuman()).toBe('2.376');
    expect(getAmountOut).toHaveBeenCalledWith(
      tokenIn.address,
      tokenOut.address,
      '1000000'
    );
    expect(convert).not.toHaveBeenCalled();
  });
});

/// A revert as ethers v5 reports it from a contract read.
const callException = (reason: string) =>
  Object.assign(
    new Error(
      `call revert exception; VM Exception while processing transaction: reverted with reason string "${reason}"`
    ),
    { code: 'CALL_EXCEPTION', reason }
  );

/// The revert data of `require(false, reason)`, as a node returns it undecoded.
const revertData = (reason: string) =>
  `0x08c379a0${ethers.utils.defaultAbiCoder
    .encode(['string'], [reason])
    .slice(2)}`;

const PAUSED = 'Convert: Unripe Well conversions paused';

describe('ConvertFarmStep.getMaxConvertWithReason', () => {
  const BEAN = makeToken('0x00000000000000000000000000000000000000b1');
  const WELL_LP = makeToken('0x00000000000000000000000000000000000000b2');
  const UNRIPE_BEAN = makeToken('0x00000000000000000000000000000000000000b3');
  const UNRIPE_LP = makeToken('0x00000000000000000000000000000000000000b4');

  /**
   * @param max what getMaxAmountIn returns for each "from>to" pair, in token
   * units. A pair that is not listed reverts.
   * @param getAmountOut what the quote of the Unripe pair does.
   */
  const makeSdk = (
    max: { [pair: string]: number },
    getAmountOut = vi.fn().mockResolvedValue(ethers.BigNumber.from(1))
  ) => {
    const getMaxAmountIn = vi.fn(async (from: string, to: string) => {
      const amount = max[`${from}>${to}`];
      if (amount === undefined) throw new Error('execution reverted');
      return ethers.BigNumber.from(amount);
    });
    const sdk = {
      contracts: { beanstalk: { getMaxAmountIn, getAmountOut } },
      tokens: {
        BEAN,
        BEAN_WSTETH_WELL_LP: WELL_LP,
        UNRIPE_BEAN,
        UNRIPE_BEAN_WSTETH: UNRIPE_LP,
      },
    } as unknown as BeanstalkSDK;
    return { sdk, getMaxAmountIn, getAmountOut };
  };

  const pair = (from: Token, to: Token) => `${from.address}>${to.address}`;

  it('knows the two Unripe Well converts from every other pair', () => {
    const { sdk } = makeSdk({});
    const is = (from: Token, to: Token) =>
      ConvertFarmStep.isUnripeWellConvert(sdk, from, to);

    expect(is(UNRIPE_BEAN, UNRIPE_LP)).toBe(true);
    expect(is(UNRIPE_LP, UNRIPE_BEAN)).toBe(true);
    // Chop converts
    expect(is(UNRIPE_BEAN, BEAN)).toBe(false);
    expect(is(UNRIPE_LP, WELL_LP)).toBe(false);
    // Ripe converts through the same Well
    expect(is(BEAN, WELL_LP)).toBe(false);
    expect(is(WELL_LP, BEAN)).toBe(false);
  });

  it('returns a maximum above 0 without asking anything else', async () => {
    const { sdk, getMaxAmountIn, getAmountOut } = makeSdk({
      [pair(UNRIPE_LP, UNRIPE_BEAN)]: 80_096_300000,
    });

    const result = await ConvertFarmStep.getMaxConvertWithReason(
      sdk,
      UNRIPE_LP,
      UNRIPE_BEAN
    );

    expect(result.maxAmountIn.toHuman()).toBe('80096.3');
    expect(result.zeroMaxReason).toBeUndefined();
    expect(getMaxAmountIn).toHaveBeenCalledTimes(1);
    expect(getAmountOut).not.toHaveBeenCalled();
  });

  it('gives no reason for a maximum of 0 on any other pair', async () => {
    const { sdk, getMaxAmountIn, getAmountOut } = makeSdk({
      [pair(WELL_LP, BEAN)]: 0,
    });

    const result = await ConvertFarmStep.getMaxConvertWithReason(
      sdk,
      WELL_LP,
      BEAN
    );

    expect(result.maxAmountIn.eq(0)).toBe(true);
    expect(result.zeroMaxReason).toBeUndefined();
    expect(getMaxAmountIn).toHaveBeenCalledTimes(1);
    expect(getAmountOut).not.toHaveBeenCalled();
  });

  it.each([
    ['urLP to urBEAN', UNRIPE_LP, UNRIPE_BEAN],
    ['urBEAN to urLP', UNRIPE_BEAN, UNRIPE_LP],
  ])(
    'reports the pause while getAmountOut reverts with it: %s',
    async (_name, from, to) => {
      // The paused contract: a maximum of 0, and the quote reverts.
      const { sdk, getMaxAmountIn, getAmountOut } = makeSdk(
        {
          [pair(from, to)]: 0,
          // There is an amount to peg, which must not be read as "priceMoved".
          [pair(BEAN, WELL_LP)]: 5_000_000000,
          [pair(WELL_LP, BEAN)]: 5_000_000000,
        },
        vi.fn().mockRejectedValue(callException(PAUSED))
      );

      const result = await ConvertFarmStep.getMaxConvertWithReason(
        sdk,
        from,
        to
      );

      expect(result.maxAmountIn.eq(0)).toBe(true);
      expect(result.zeroMaxReason).toBe('paused');
      expect(getAmountOut).toHaveBeenCalledWith(
        from.address,
        to.address,
        '1000000'
      );
      expect(getMaxAmountIn).toHaveBeenCalledTimes(1);
    }
  );

  it('reports a moved price when urLP has an amount to peg', async () => {
    const { sdk, getMaxAmountIn } = makeSdk({
      [pair(UNRIPE_LP, UNRIPE_BEAN)]: 0,
      // LP to Beans is the Ripe convert on the same side of peg.
      [pair(WELL_LP, BEAN)]: 1,
      [pair(BEAN, WELL_LP)]: 0,
    });

    const result = await ConvertFarmStep.getMaxConvertWithReason(
      sdk,
      UNRIPE_LP,
      UNRIPE_BEAN
    );

    expect(result.zeroMaxReason).toBe('priceMoved');
    expect(getMaxAmountIn).toHaveBeenLastCalledWith(
      WELL_LP.address,
      BEAN.address
    );
  });

  it('reports a moved price when urBEAN has an amount to peg', async () => {
    const { sdk, getMaxAmountIn } = makeSdk({
      [pair(UNRIPE_BEAN, UNRIPE_LP)]: 0,
      // Beans to LP is the Ripe convert on the same side of peg.
      [pair(BEAN, WELL_LP)]: 1,
      [pair(WELL_LP, BEAN)]: 0,
    });

    const result = await ConvertFarmStep.getMaxConvertWithReason(
      sdk,
      UNRIPE_BEAN,
      UNRIPE_LP
    );

    expect(result.zeroMaxReason).toBe('priceMoved');
    expect(getMaxAmountIn).toHaveBeenLastCalledWith(
      BEAN.address,
      WELL_LP.address
    );
  });

  it('reports the wrong side of peg when there is nothing to peg', async () => {
    const { sdk } = makeSdk({
      [pair(UNRIPE_LP, UNRIPE_BEAN)]: 0,
      [pair(WELL_LP, BEAN)]: 0,
      // The Well is above peg: only Beans can be Converted to LP.
      [pair(BEAN, WELL_LP)]: 5_000_000000,
    });

    const result = await ConvertFarmStep.getMaxConvertWithReason(
      sdk,
      UNRIPE_LP,
      UNRIPE_BEAN
    );

    expect(result.maxAmountIn.eq(0)).toBe(true);
    expect(result.zeroMaxReason).toBe('peg');
  });

  it('does not take another failed quote for the pause', async () => {
    const { sdk } = makeSdk(
      {
        [pair(UNRIPE_LP, UNRIPE_BEAN)]: 0,
        [pair(WELL_LP, BEAN)]: 1,
      },
      vi.fn().mockRejectedValue(new Error('missing response'))
    );

    const result = await ConvertFarmStep.getMaxConvertWithReason(
      sdk,
      UNRIPE_LP,
      UNRIPE_BEAN
    );

    expect(result.zeroMaxReason).toBe('priceMoved');
  });

  it('gives no reason when the contract cannot be read', async () => {
    // Every getMaxAmountIn reverts, as when the USD oracle fails.
    const { sdk } = makeSdk({});

    const result = await ConvertFarmStep.getMaxConvertWithReason(
      sdk,
      UNRIPE_LP,
      UNRIPE_BEAN
    );

    expect(result.maxAmountIn.eq(0)).toBe(true);
    expect(result.zeroMaxReason).toBeUndefined();
  });
});

describe('getUnripeWellConvertRevert', () => {
  it.each([
    ['paused', PAUSED],
    ['unpriced', 'Convert: Barn Raise Well price unavailable'],
    ['belowFairValue', 'Convert: Unripe convert below fair value'],
    ['capacity', 'Convert: Unripe convert exceeds capacity'],
    ['againstPeg', 'Convert: Unripe convert against capped deltaB'],
    ['slippage', 'Convert: Unripe output below minimum'],
  ])('finds %s however the revert is reported', (revert, reason) => {
    // A contract read.
    expect(getUnripeWellConvertRevert(callException(reason))).toBe(revert);
    // A failed gas estimate, with the node's error nested inside.
    expect(
      getUnripeWellConvertRevert(
        Object.assign(new Error('cannot estimate gas'), {
          code: 'UNPREDICTABLE_GAS_LIMIT',
          error: Object.assign(new Error(`execution reverted: ${reason}`), {
            code: -32000,
          }),
        })
      )
    ).toBe(revert);
    // A wallet's plain object.
    expect(
      getUnripeWellConvertRevert({
        code: -32603,
        data: { message: `execution reverted: ${reason}` },
      })
    ).toBe(revert);
    // Revert data that nothing decoded.
    expect(
      getUnripeWellConvertRevert({
        code: 3,
        message: 'execution reverted',
        data: revertData(reason),
      })
    ).toBe(revert);
    // An error that wraps the cause.
    const wrapped = new Error('The contract function "farm" reverted.');
    (wrapped as { cause?: unknown }).cause = new Error(reason);
    expect(getUnripeWellConvertRevert(wrapped)).toBe(revert);
  });

  it('finds nothing in other errors', () => {
    expect(getUnripeWellConvertRevert(undefined)).toBeUndefined();
    expect(getUnripeWellConvertRevert('Wallet connection required')).toBe(
      undefined
    );
    expect(
      getUnripeWellConvertRevert({ code: 4001, message: 'User rejected' })
    ).toBeUndefined();
    expect(
      getUnripeWellConvertRevert(callException('Convert: P must be < 1.'))
    ).toBeUndefined();
    expect(
      getUnripeWellConvertRevert(
        callException('Convert: Not enough tokens removed.')
      )
    ).toBeUndefined();
  });

  describe("the Well's SlippageOut custom error", () => {
    // What a fork of Arbitrum returned for an Unripe LP to Unripe Bean convert
    // that asked for one unit more than getAmountOut quoted:
    // SlippageOut(amountOut = 666293, minAmountOut = 666294).
    const SLIPPAGE_OUT =
      '0xd58ad03f' +
      '00000000000000000000000000000000000000000000000000000000000a2ab5' +
      '00000000000000000000000000000000000000000000000000000000000a2ab6';
    const fromNode = {
      code: 3,
      message: 'execution reverted',
      data: SLIPPAGE_OUT,
    };
    const fromGasEstimate = Object.assign(new Error('cannot estimate gas'), {
      code: 'UNPREDICTABLE_GAS_LIMIT',
      error: {
        code: -32000,
        message: 'execution reverted',
        data: SLIPPAGE_OUT.toUpperCase().replace('0X', '0x'),
      },
    });

    it('is slippage for an Unripe Well convert', () => {
      expect(getUnripeWellConvertRevert(fromNode, true)).toBe('slippage');
      expect(getUnripeWellConvertRevert(fromGasEstimate, true)).toBe(
        'slippage'
      );
    });

    it('is left alone for any other convert', () => {
      expect(getUnripeWellConvertRevert(fromNode)).toBeUndefined();
      expect(getUnripeWellConvertRevert(fromNode, false)).toBeUndefined();
      expect(
        getUnripeWellConvertRevert(fromGasEstimate, false)
      ).toBeUndefined();
    });

    it('is not read out of other data that starts or continues differently', () => {
      // Another custom error.
      expect(
        getUnripeWellConvertRevert(
          {
            code: 3,
            message: 'execution reverted',
            data: `0xdeadbeef${SLIPPAGE_OUT.slice(10)}`,
          },
          true
        )
      ).toBeUndefined();
      // The selector alone, or with the wrong amount of data after it.
      expect(
        getUnripeWellConvertRevert({ message: 'see 0xd58ad03f' }, true)
      ).toBeUndefined();
      expect(
        getUnripeWellConvertRevert({ data: `${SLIPPAGE_OUT}00` }, true)
      ).toBeUndefined();
    });

    it('does not hide a reason the contract gave', () => {
      expect(
        getUnripeWellConvertRevert(
          {
            message:
              'execution reverted: Convert: Barn Raise Well price unavailable',
            data: SLIPPAGE_OUT,
          },
          true
        )
      ).toBe('unpriced');
    });
  });

  it('reads an error that refers to itself', () => {
    const error: { message: string; self?: unknown } = {
      message: 'execution reverted: Convert: Barn Raise Well price unavailable',
    };
    error.self = error;
    expect(getUnripeWellConvertRevert(error)).toBe('unpriced');
  });
});

describe('ConvertFarmStep.getMovedWellLoss', () => {
  const lp = {
    ...makeToken('0x0000000000000000000000000000000000000003'),
    isLP: true,
  } as unknown as Token;
  const bean = {
    ...makeToken('0x0000000000000000000000000000000000000004'),
    isLP: false,
  } as unknown as Token;
  const unripe = (token: Token) =>
    ({ ...token, isUnripe: true }) as unknown as Token;

  const lossOf = (
    getMissingConvertOutput: ReturnType<typeof vi.fn>,
    tokenIn: Token = lp,
    tokenOut: Token = bean
  ) =>
    ConvertFarmStep.getMovedWellLoss(
      {
        contracts: { beanstalk: { getMissingConvertOutput } },
      } as unknown as BeanstalkSDK,
      tokenIn,
      tokenOut
    );
  const returns = (share: string) =>
    vi.fn().mockResolvedValue(ethers.utils.parseEther(share));

  it('is what Beanstalk says is missing, in either direction', async () => {
    const get = returns('0.25');
    expect(await lossOf(get)).toBeCloseTo(0.25, 12);
    expect(get).toHaveBeenLastCalledWith(lp.address, false);
    expect(await lossOf(get, bean, lp)).toBeCloseTo(0.25, 12);
    expect(get).toHaveBeenLastCalledWith(lp.address, true);
  });

  it('is 0 when nothing is missing', async () => {
    expect(await lossOf(returns('0'))).toBe(0);
  });

  // ethers throws the same code for both of these.
  const callException = (reason: string) =>
    vi
      .fn()
      .mockRejectedValue(
        Object.assign(new Error(reason), { code: 'CALL_EXCEPTION', reason })
      );

  it('is 0 while Beanstalk does not have the function yet', async () => {
    expect(
      await lossOf(callException('Diamond: Function does not exist'))
    ).toBe(0);
  });

  it('throws when it cannot be read', async () => {
    const reason =
      'missing revert data in call exception; Transaction reverted without a reason string';
    await expect(lossOf(callException(reason))).rejects.toThrow(reason);
  });

  it('does not ask for other Converts', async () => {
    const get = returns('0.25');
    expect(await lossOf(get, unripe(lp), bean)).toBe(0);
    expect(await lossOf(get, unripe(lp), unripe(bean))).toBe(0);
    expect(await lossOf(get, lp, lp)).toBe(0);
    expect(get).not.toHaveBeenCalled();
  });
});
