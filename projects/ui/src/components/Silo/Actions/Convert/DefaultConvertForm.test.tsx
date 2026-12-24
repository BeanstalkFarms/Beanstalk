// @vitest-environment jsdom

import React from 'react';
import { act, render, screen } from '@testing-library/react';
import BigNumber from 'bignumber.js';
import { Formik } from 'formik';
import { BeanstalkSDK, ERC20Token, Token, TokenValue } from '@beanstalk/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DefaultConvertForm } from './DefaultConvertForm';
import { ConvertFormValues } from './types';
import { UNRIPE_WELL_MAX_REFRESH_MS } from './useMaxConvert';

/// The form is rendered with its own logic, the hook that reads the maximum
/// and the wording for Unripe Well converts. Everything it only displays, and
/// everything that reads chain or app state, is stubbed.
const getMaxConvertWithReason = vi.fn();

vi.mock('~/lib/Txn', () => ({
  FormTxn: { PLANT: 'PLANT', ENROOT: 'ENROOT' },
  ConvertFarmStep: {
    getMaxConvertWithReason: (...args: unknown[]) =>
      getMaxConvertWithReason(...args),
    isUnripeWellConvert: (_sdk: unknown, tokenIn: Token, tokenOut: Token) =>
      [tokenIn.symbol, tokenOut.symbol].sort().join() === 'urBEAN,urBEANwstETH',
  },
}));
vi.mock('~/util', async () => vi.importActual('~/util/BigNumber'));
vi.mock('~/util/wagmi/Client', () => ({ default: { provider: undefined } }));
vi.mock('~/util/Actions', () => ({ ActionType: {} }));
vi.mock('react-redux', () => ({ useSelector: () => ({}) }));
vi.mock('~/hooks/beanstalk/useBDV', () => ({
  default: () => () => new BigNumber(1),
}));
vi.mock('~/hooks/beanstalk/useCalcWellHasMinReserves', () => ({
  useCalcWellHasMinReserves: () => () => true,
}));
vi.mock('~/hooks/farmer/form-txn/useFarmerFormTxnActions', () => ({
  default: () => ({}),
}));
vi.mock('~/components/App/muiTheme', () => ({
  BeanstalkPalette: {},
  FontSize: {},
}));
vi.mock('~/components/Common/Form', () => ({
  SmartSubmitButton: (props: {
    disabled?: boolean;
    children?: React.ReactNode;
  }) => (
    <button type="submit" disabled={props.disabled}>
      {props.children}
    </button>
  ),
}));
vi.mock('~/components/Common/Form/TokenQuoteProviderWithParams', () => ({
  default: (props: { disabled?: boolean; max: BigNumber }) => (
    <input
      aria-label="Amount"
      disabled={props.disabled}
      data-max={props.max.toString()}
      readOnly
    />
  ),
}));
vi.mock('~/components/Common/Alert/WarningAlert', () => ({
  default: (props: { children?: React.ReactNode }) => (
    <div role="alert">{props.children}</div>
  ),
}));
vi.mock('~/components/Common/Form/TokenOutput', () => {
  const TokenOutput = (props: { children?: React.ReactNode }) => (
    <div>{props.children}</div>
  );
  TokenOutput.Row = (props: {
    token: Token;
    amount: BigNumber;
    amountTooltip?: React.ReactNode;
    delta?: string;
  }) => (
    <div data-testid={props.token.symbol}>
      <span>{props.amount.toFixed(2)}</span>
      <span>{props.delta}</span>
      <span>{props.amountTooltip}</span>
    </div>
  );
  return { default: TokenOutput };
});
vi.mock('~/components/Common/TxnAccordion', () => ({
  default: (props: { children?: React.ReactNode }) => (
    <div>{props.children}</div>
  ),
}));
vi.mock('~/components/Common/Form/PillRow', () => ({
  default: (props: { children?: React.ReactNode }) => (
    <div>{props.children}</div>
  ),
}));
vi.mock('~/components/Common/Form/TokenSelectDialog', () => ({
  TokenSelectMode: { SINGLE: 0 },
}));
vi.mock('~/components/Common/Form/TokenSelectDialogNew', () => ({
  default: () => null,
}));
vi.mock('~/components/Common/Form/TxnPreview', () => ({ default: () => null }));
vi.mock('~/components/Common/Form/TxnSeparator', () => ({
  default: () => null,
}));
vi.mock('~/components/Common/Form/FormTxn/AdditionalTxnsAccordion', () => ({
  default: () => null,
}));
vi.mock('~/components/Common/Form/FormTxn/AddPlantTxnToggle', () => ({
  default: () => null,
}));
vi.mock('~/components/Common/StatHorizontal', () => ({ default: () => null }));
vi.mock('~/components/Common/TokenIcon', () => ({ default: () => null }));

const makeToken = (symbol: string, isLP = false) => {
  const address = `0x${symbol}`;
  return {
    symbol,
    address,
    name: symbol,
    isLP,
    isUnripe: symbol.startsWith('ur'),
    displayDecimals: 2,
    equals: (other: Token) => other.address === address,
    amount: (value: string | number) => TokenValue.fromHuman(value, 6),
    // 1 Stalk per BDV
    getStalk: (bdv?: TokenValue) => bdv ?? TokenValue.fromHuman(1, 6),
    getSeeds: () => TokenValue.ZERO,
  } as unknown as ERC20Token;
};

const BEAN = makeToken('BEAN');
const WELL_LP = makeToken('BEANwstETH', true);
const urBEAN = makeToken('urBEAN');
const urLP = makeToken('urBEANwstETH');

const sdk = {
  tokens: {
    BEAN,
    BEAN_WSTETH_WELL_LP: WELL_LP,
    BEAN_CRV3_LP: makeToken('BEAN3CRV', true),
    UNRIPE_BEAN: urBEAN,
    UNRIPE_BEAN_WSTETH: urLP,
    STALK: makeToken('STALK'),
    SEEDS: makeToken('SEEDS'),
  },
} as unknown as BeanstalkSDK;

const max = (amount: number, zeroMaxReason?: string) => ({
  maxAmountIn: TokenValue.fromHuman(amount, 6),
  zeroMaxReason,
});

/// The Farmer has 1,000 of `tokenIn` Deposited and has typed `amount`. The part
/// of the Deposit that this Converts has a BDV of `depositedBdv` and 50 Grown Stalk.
const renderForm = (
  tokenIn: ERC20Token,
  tokenOut: Token,
  amount?: number,
  movedWellLoss?: number,
  depositedBdv = 100
) => {
  const initialValues = {
    settings: { slippage: 0.05 },
    tokens: [
      {
        token: tokenIn,
        amount: amount === undefined ? undefined : new BigNumber(amount),
        quoting: false,
        // The quote, which the stubbed input does not ask for.
        amountOut: amount === undefined ? undefined : new BigNumber(amount),
      },
    ],
    maxAmountIn: undefined,
    tokenOut,
    farmActions: {
      preset: 'noPrimary',
      primary: undefined,
      secondary: undefined,
      implied: [],
    },
    pipe: { callData: [], amountOut: undefined },
  } as unknown as ConvertFormValues;

  const siloBalances = {
    [tokenIn.address]: {
      deposited: { convertibleAmount: new BigNumber(1000) },
    },
  };
  const conversion = {
    amount: TokenValue.ZERO,
    bdv: TokenValue.fromHuman(depositedBdv, 6),
    stalk: TokenValue.fromHuman(depositedBdv + 50, 6),
    seeds: TokenValue.ZERO,
    actions: [],
    crates: [20, 30].map((grown) => ({
      stalk: { grown: TokenValue.fromHuman(grown, 6) },
    })),
  };

  return render(
    <Formik initialValues={initialValues} onSubmit={() => {}}>
      {(formikProps) => (
        <DefaultConvertForm
          {...formikProps}
          {...({
            sdk,
            fromToken: tokenIn,
            tokenList: [tokenOut],
            siloBalances,
            currentSeason: new BigNumber(1),
            plantAndDoX: {},
            conversion,
            movedWellLoss,
            handleQuote: async () => null,
          } as any)}
        />
      )}
    </Formik>
  );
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

const warning = () => screen.queryByRole('alert')?.textContent;
/// The amount, what is below it and the tooltip of an output row.
const output = (symbol: string) =>
  Array.from(screen.getByTestId(symbol).children).map((e) => e.textContent);
const amountInput = () => screen.getByLabelText('Amount') as HTMLInputElement;

describe('DefaultConvertForm, between Unripe Beans and Unripe LP', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    getMaxConvertWithReason.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("says why while the Well's price is away from its average, then opens by itself", async () => {
    getMaxConvertWithReason.mockResolvedValue(max(0, 'priceMoved'));
    renderForm(urLP, urBEAN);
    await settle();

    expect(warning()).toContain(
      "The price of Bean in the BEANwstETH Well has moved away from the Well's recent average price."
    );
    expect(warning()).toContain('This form checks again by itself.');
    expect(warning()).not.toContain('deltaB');
    expect(amountInput().disabled).toBe(true);

    // Still closed at the next read.
    await advance(UNRIPE_WELL_MAX_REFRESH_MS);
    expect(warning()).toContain('has moved away from');

    // The price and its average are close enough again. Nothing was clicked.
    getMaxConvertWithReason.mockResolvedValue(max(250));
    await advance(UNRIPE_WELL_MAX_REFRESH_MS);

    expect(warning()).toBeUndefined();
    expect(amountInput().disabled).toBe(false);
    expect(amountInput().dataset.max).toBe('250');

    // Someone moves the price: closed again, with the same explanation.
    getMaxConvertWithReason.mockResolvedValue(max(0, 'priceMoved'));
    await advance(UNRIPE_WELL_MAX_REFRESH_MS);
    expect(warning()).toContain('has moved away from');
    expect(amountInput().disabled).toBe(true);
  });

  it('says there is nothing to convert on the wrong side of peg', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(0, 'peg'));
    renderForm(urLP, urBEAN);
    await settle();

    expect(warning()).toBe(
      'urBEANwstETH can only be Converted to urBEAN when deltaB in the BEANwstETH Well is less than 0.'
    );
    expect(amountInput().disabled).toBe(true);
  });

  it('says the same in the other direction', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(0, 'peg'));
    renderForm(urBEAN, urLP);
    await settle();

    expect(warning()).toBe(
      'urBEAN can only be Converted to urBEANwstETH when deltaB in the BEANwstETH Well is greater than 0.'
    );
  });

  it('says so while the contract has these converts paused', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(0, 'paused'));
    renderForm(urBEAN, urLP);
    await settle();

    expect(warning()).toBe('Converting urBEAN to urBEANwstETH is paused.');
    expect(amountInput().disabled).toBe(true);
  });

  it('caps the amount at the maximum, not at the Deposit', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(250));
    renderForm(urLP, urBEAN);
    await settle();

    // 1,000 Deposited, but one Convert takes at most 250 right now.
    expect(amountInput().dataset.max).toBe('250');
    expect(warning()).toBeUndefined();
  });

  it('explains the limit of one convert when the amount is close to it', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(250));
    renderForm(urLP, urBEAN, 240);
    await settle();

    expect(warning()).toContain(
      'You are Converting 96% of the most that can be Converted in one transaction right now, about 250 urBEANwstETH.'
    );
    expect(warning()).toContain('several Converts');
    expect(warning()).not.toContain('to the peg');
  });
});

describe('DefaultConvertForm, every other pair', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    getMaxConvertWithReason.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps its wording for a maximum of 0 and reads it once', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(0));
    renderForm(WELL_LP, BEAN);
    await settle();

    expect(warning()).toBe(
      'BEANwstETH can only be Converted to BEAN when deltaB in the BEANwstETH Well is less than 0.'
    );

    await advance(UNRIPE_WELL_MAX_REFRESH_MS * 6);
    expect(getMaxConvertWithReason).toHaveBeenCalledTimes(1);
  });

  it('keeps its wording close to the peg', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(250));
    renderForm(WELL_LP, BEAN, 240);
    await settle();

    expect(warning()).toContain(
      'You are converting 96% of the way to the peg.'
    );
  });

  it('says how much a Convert would lose right after the price moved', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(250));
    renderForm(WELL_LP, BEAN, 100, 0.1034, 120);
    await settle();

    expect(warning()).toContain(
      'The price in the BEANwstETH Well moved in the last minutes. This Convert would lose about 10.34% of the Grown Stalk and 10.34% of the BDV of your Deposit. If the price'
    );
    expect(amountInput().disabled).toBe(false);
    expect(output('BEAN')[1]).toBe('~107.59 BDV');
    // 10.34% of 120 and of 50.
    expect(output('STALK')).toEqual([
      '-17.58',
      '',
      'Converting now will decrease the BDV and Grown Stalk of your Deposit.',
    ]);
  });

  it('says less BDV is lost when the output is worth more than what is kept', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(250));
    renderForm(WELL_LP, BEAN, 100, 0.1034, 105);
    await settle();

    expect(warning()).toContain(
      'about 10.34% of the Grown Stalk and 4.76% of the BDV of your Deposit.'
    );
    expect(output('BEAN')[1]).toBe('~100 BDV');
    expect(output('STALK')[0]).toBe('-10.17');
  });

  it('says only Grown Stalk is lost when the BDV stays the same', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(250));
    renderForm(WELL_LP, BEAN, 100, 0.1034, 100);
    await settle();

    expect(warning()).toContain(
      'about 10.34% of the Grown Stalk of your Deposit.'
    );
    expect(output('STALK')).toEqual([
      '-5.17',
      '',
      'Converting now will decrease the Grown Stalk of your Deposit.',
    ]);
  });

  it('says so too when the BDV rises and hides the loss', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(250));
    renderForm(WELL_LP, BEAN, 100, 0.1034, 50);
    await settle();

    expect(warning()).toContain(
      'This Convert would lose about 10.34% of the Grown Stalk of your Deposit.'
    );
    // 50 more BDV, and 10.34% of 50 Grown Stalk less.
    expect(output('STALK')).toEqual([
      '44.83',
      '',
      'Converting will increase the BDV of your Deposit by 50, but your Deposit will lose Grown Stalk.',
    ]);
  });

  it('says nothing when the Convert keeps all', async () => {
    getMaxConvertWithReason.mockResolvedValue(max(250));
    renderForm(WELL_LP, BEAN, 100, 0, 120);
    await settle();

    expect(warning()).toBeUndefined();
    expect(output('BEAN')[1]).toBe('~120 BDV');
    expect(output('STALK')).toEqual([
      '0.00',
      '',
      "The BDV of your Deposit won't change with this Convert.",
    ]);
  });
});
