// @vitest-environment jsdom
import React from 'react';
import BigNumber from 'bignumber.js';
import { TokenValue } from '@beanstalk/sdk';
import { ThemeProvider } from '@mui/material/styles';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { vi } from 'vitest';
import theme from '~/components/App/muiTheme';
import { BEAN_ADDRESS, WSTETH_ADDRESS } from '~/lib/Rff/request';
import {
  RffApiError,
  type RffQuote,
  type RffQuoteInput,
} from '~/lib/Rff/client';
import RffRequestDialog from './RffRequestDialog';

const account = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const makeToken = (address: string, symbol: string, decimals: number) => ({
  address,
  symbol,
  decimals,
  displayDecimals: 6,
  equals: (other: { address: string }) => other.address === address,
  fromHuman: (amount: string) => TokenValue.fromHuman(amount, decimals),
  fromBlockchain: (amount: bigint) =>
    TokenValue.fromBlockchain(amount.toString(), decimals),
});
const sdk = {
  tokens: {
    BEAN: makeToken(BEAN_ADDRESS, 'BEAN', 6),
    WSTETH: makeToken(WSTETH_ADDRESS, 'wstETH', 18),
  },
};
const events: string[] = [];
const reserveRead = vi.fn();
vi.mock('~/util/wagmi/config', () => ({ config: {} }));
vi.mock('@wagmi/core', () => ({
  multicall: (...args: unknown[]) => reserveRead(...args),
}));
let failVerification = false;
// Snapshot of the combined Well and RFF reserves at Arbitrum block 532575165.
const bean = 15_818_065_987_267n;
const wsteth = 1_272_783_571_819_310_613_442n;
const getQuote = vi.fn(
  async ({ tokenIn, amountIn }: RffQuoteInput): Promise<RffQuote> => {
    events.push('quote');
    const [reserveIn, reserveOut] =
      tokenIn === BEAN_ADDRESS ? [bean, wsteth] : [wsteth, bean];
    return {
      amountOut: (reserveOut * amountIn) / (reserveIn + amountIn),
      expiresAt: Math.floor(Date.now() / 1000) + 30,
    };
  }
);
const createRequest = vi.fn(async () => {
  events.push('create');
  return { requestId: '0x1234' };
});
const signer = {
  signMessage: async () => {
    events.push('sign-session');
    return '0x1234';
  },
  _signTypedData: vi.fn(async () => {
    events.push('sign-request');
    return '0x5678';
  }),
};
const api = {
  getQuote,
  getSession: async () => {
    events.push('session');
    throw new RffApiError('Authentication required', 401);
  },
  createSessionChallenge: async (_account: string, token: string) => {
    events.push(`challenge:${token}`);
    return {
      challengeId: 'challenge',
      message: 'Authenticate',
      expiresAt: 2_000_000_000,
    };
  },
  verifySession: async () => {
    events.push('verify-session');
    return { requester: account };
  },
  createRequest,
};
vi.mock('~/hooks/sdk', () => ({ default: () => sdk }));
vi.mock('~/hooks/ledger/useAccount', () => ({ default: () => account }));
vi.mock('~/hooks/ledger/useSigner', () => ({
  useSigner: () => ({ data: signer }),
}));
vi.mock('wagmi', () => ({
  useAccount: () => ({ chainId: 42161 }),
  useSwitchChain: () => ({}),
}));
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('~/hooks/farmer/useFarmerBalances', () => ({
  default: () => ({
    [BEAN_ADDRESS]: {
      external: new BigNumber(150000),
      internal: new BigNumber(0),
      total: new BigNumber(150000),
    },
    [WSTETH_ADDRESS]: {
      external: new BigNumber(10),
      internal: new BigNumber(0),
      total: new BigNumber(10),
    },
  }),
}));
vi.mock('~/hooks/rff/useRffApproval', () => ({
  default: () => ({ isApproved: true, isCorrectChain: true }),
}));
vi.mock('~/hooks/rff/useRff', () => ({
  useRffConfig: () => ({
    data: {
      chainId: 42161,
      safeAddress: '0x1111111111111111111111111111111111111111',
      turnstileSiteKey: 'key',
    },
  }),
  rffQueryKeys: { requests: () => ['requests'] },
}));
const getToken = async () => {
  if (failVerification)
    throw new Error(
      'Unable to load verification. Check your connection or content blocker and try again.'
    );
  const token = `token-${events.filter((e) => e.startsWith('token-')).length + 1}`;
  events.push(token);
  return token;
};
vi.mock('~/hooks/rff/useRffTurnstile', () => ({
  default: () => ({ containerRef: { current: null }, getToken }),
}));
vi.mock('~/lib/Rff/runtime', () => ({
  get rffApi() {
    return api;
  },
}));
vi.mock('~/components/Common/Dialog', () => ({
  StyledDialog: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  StyledDialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  StyledDialogTitle: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock('~/components/Common/Form/TokenSelectDialog', () => ({
  TokenSelectMode: { SINGLE: 'single' },
}));
vi.mock('~/components/Common/Form/BalanceFromRow', () => ({
  BalanceFrom: { EXTERNAL: 'external', INTERNAL: 'internal' },
}));
vi.mock('~/components/Common/Form', () => ({
  TokenAdornment: () => null,
  TokenSelectDialog: ({
    handleSubmit,
  }: {
    handleSubmit: (tokens: Set<typeof sdk.tokens.WSTETH>) => void;
  }) => (
    <button
      type="button"
      onClick={() => handleSubmit(new Set([sdk.tokens.WSTETH]))}
    >
      Select wstETH
    </button>
  ),
}));
vi.mock('~/components/Common/Connection/WalletButton', () => ({
  default: () => null,
}));
vi.mock('./RffRequestInfo', () => ({
  default: () => null,
  RffMinimumReceivedLabel: () => <span>Minimum received</span>,
}));
vi.mock('~/util', () => ({
  getTokenIndex: (t: { address: string }) => t.address,
  displayFullBN: (n: BigNumber | TokenValue) =>
    BigNumber.isBigNumber(n)
      ? n.toString()
      : Number(n.toHuman()).toLocaleString('en-US', {
          maximumFractionDigits: 6,
        }),
}));

beforeEach(() => {
  events.length = 0;
  getQuote.mockClear();
  reserveRead.mockReset();
  signer._signTypedData.mockClear();
  failVerification = false;
  createRequest.mockClear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const submitButton = () =>
  screen.getByRole('button', { name: 'Request for Fill' }) as HTMLButtonElement;
const changeAmount = (value: string) =>
  fireEvent.change(screen.getByPlaceholderText('0'), { target: { value } });
function openDialog(amount = '1') {
  render(
    <ThemeProvider theme={theme}>
      <RffRequestDialog
        open
        onClose={vi.fn()}
        announcementUrl="https://bean.money"
      />
    </ThemeProvider>
  );
  changeAmount(amount);
}

it('shows and signs 99% of the same combined-reserve quote with separate verification for each step', async () => {
  openDialog('136106.922811');
  expect(submitButton().disabled).toBe(true);
  expect(await screen.findByText('10.858266')).toBeTruthy();
  expect(screen.getByText('10.749683 wstETH').getAttribute('title')).toBe(
    '10.749683470130706471'
  );
  expect(getQuote).toHaveBeenCalledWith(
    {
      tokenIn: BEAN_ADDRESS,
      tokenOut: WSTETH_ADDRESS,
      amountIn: 136_106_922_811n,
    },
    'token-1',
    expect.anything()
  );
  fireEvent.click(submitButton());
  await screen.findByText('Request submitted');
  expect(events).toEqual([
    'token-1',
    'quote',
    'session',
    'token-2',
    'challenge:token-2',
    'sign-session',
    'verify-session',
    'sign-request',
    'token-3',
    'create',
  ]);
  const request = expect.objectContaining({
    requestedAmountIn: 136_106_922_811n,
    minAmountOutAtRequestedIn: 10_749_683_470_130_706_471n,
  });
  expect(signer._signTypedData).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    request
  );
  expect(createRequest).toHaveBeenCalledWith(request, '0x5678', 'token-3');
});

it('discards the previous price immediately when the token changes and signs a BEAN minimum', async () => {
  openDialog();
  await waitFor(() => expect(submitButton().disabled).toBe(false));
  fireEvent.click(screen.getByText('Select wstETH'));
  expect(submitButton().disabled).toBe(true);
  expect(await screen.findByText('12,293.992223 BEAN')).toBeTruthy();
  fireEvent.click(submitButton());
  await screen.findByText('Request submitted');
  expect(createRequest).toHaveBeenCalledWith(
    expect.objectContaining({
      tokenIn: WSTETH_ADDRESS,
      tokenOut: BEAN_ADDRESS,
      requestedAmountIn: 1_000_000_000_000_000_000n,
      minAmountOutAtRequestedIn: 12_293_992_223n,
    }),
    '0x5678',
    'token-4'
  );
});

it('ignores a late response for an edited amount', async () => {
  let resolveFirst!: (quote: RffQuote) => void;
  getQuote.mockImplementationOnce(
    () =>
      new Promise<RffQuote>((resolve) => {
        resolveFirst = resolve;
      })
  );
  openDialog();
  await waitFor(() => expect(getQuote).toHaveBeenCalledTimes(1));
  changeAmount('136106.922811');
  expect(await screen.findByText('10.749683 wstETH')).toBeTruthy();
  await act(async () => {
    resolveFirst({
      amountOut: 123n,
      expiresAt: Math.floor(Date.now() / 1000) + 30,
    });
  });
  expect(screen.getByText('10.749683 wstETH')).toBeTruthy();
  changeAmount('');
  expect(submitButton().disabled).toBe(true);
  expect(screen.queryByText('10.749683 wstETH')).toBeNull();
});

it('blocks signing until a failed quote is refreshed', async () => {
  getQuote.mockRejectedValueOnce(new Error('Unable to load the RFF quote.'));
  openDialog();
  await screen.findByText('Unable to load the RFF quote.');
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(submitButton().disabled).toBe(true);
  expect(createRequest).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Refresh quote'));
  await waitFor(() => expect(submitButton().disabled).toBe(false));
  expect(getQuote).toHaveBeenCalledTimes(2);
});

it('blocks an expired quote even if it just arrived', async () => {
  getQuote.mockResolvedValueOnce({
    amountOut: 100n,
    expiresAt: Math.floor(Date.now() / 1000),
  });
  openDialog();
  await screen.findByText(/RFF quote expired/);
  expect(submitButton().disabled).toBe(true);
  expect(signer._signTypedData).not.toHaveBeenCalled();
});

it('does not submit or silently reprice if the wallet takes longer than the quote lifetime', async () => {
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  signer._signTypedData.mockImplementationOnce(async () => {
    clock.mockReturnValue(now + 31_000);
    return '0x5678';
  });
  openDialog();
  await waitFor(() => expect(submitButton().disabled).toBe(false));
  fireEvent.click(submitButton());
  await screen.findByText(/RFF quote expired/);
  expect(submitButton().disabled).toBe(true);
  expect(signer._signTypedData).toHaveBeenCalledTimes(1);
  expect(createRequest).not.toHaveBeenCalled();
  expect(getQuote).toHaveBeenCalledTimes(1);
});

it('does not sign a minimum that rounds to zero', async () => {
  getQuote.mockResolvedValueOnce({
    amountOut: 1n,
    expiresAt: Math.floor(Date.now() / 1000) + 30,
  });
  openDialog();
  await screen.findByText(/positive minimum/);
  expect(submitButton().disabled).toBe(true);
});

it('preserves actionable verification errors and does not submit', async () => {
  openDialog();
  await waitFor(() => expect(submitButton().disabled).toBe(false));
  failVerification = true;
  fireEvent.click(submitButton());
  await screen.findByText(
    'Unable to load verification. Check your connection or content blocker and try again.'
  );
  expect(createRequest).not.toHaveBeenCalled();
  expect(submitButton().disabled).toBe(false);
});

const rpcLimit = () =>
  new RffApiError(
    'Request exceeds defined limit. Request body: {"method":"eth_call"} Details: Rate limit exceeded.',
    400
  );

it('uses one Arbitrum read when the provider throttles and signs the same 99% minimum', async () => {
  getQuote.mockRejectedValueOnce(rpcLimit());
  reserveRead.mockResolvedValueOnce([
    [WSTETH_ADDRESS, BEAN_ADDRESS],
    [wsteth - 200n, bean - 100n],
    100n,
    200n,
  ]);
  openDialog('136106.922811');
  await screen.findByText('10.749683 wstETH');
  expect(reserveRead).toHaveBeenCalledTimes(1);
  const { chainId, contracts, allowFailure, batchSize } =
    reserveRead.mock.calls[0][1];
  expect([chainId, allowFailure, batchSize]).toEqual([42161, false, 0]);
  expect(
    contracts.map((x: { functionName: string }) => x.functionName)
  ).toEqual(['tokens', 'getReserves', 'balanceOf', 'balanceOf']);
  expect(contracts[0].address.toLowerCase()).toBe(
    '0xbea00bbe8b5da39a3f57824a1a13ec2a8848d74f'
  );
  expect(contracts[1].address).toBe(contracts[0].address);
  expect(contracts[2].address).toBe(BEAN_ADDRESS);
  expect(contracts[3].address).toBe(WSTETH_ADDRESS);
  expect(contracts[2].args).toEqual([
    '0x1111111111111111111111111111111111111111',
  ]);
  expect(contracts[3].args).toEqual(contracts[2].args);
  fireEvent.click(submitButton());
  await screen.findByText('Request submitted');
  expect(createRequest).toHaveBeenCalledWith(
    expect.objectContaining({
      minAmountOutAtRequestedIn: 10_749_683_470_130_706_471n,
    }),
    '0x5678',
    'token-3'
  );
});

it('quotes wstETH to BEAN through the same reserve calculation', async () => {
  getQuote.mockRejectedValueOnce(rpcLimit());
  reserveRead.mockResolvedValueOnce([
    [BEAN_ADDRESS, WSTETH_ADDRESS],
    [bean, wsteth],
    0n,
    0n,
  ]);
  openDialog();
  fireEvent.click(screen.getByText('Select wstETH'));
  await screen.findByText('12,293.992223 BEAN');
  expect(submitButton().disabled).toBe(false);
});

it('rejects unexpected Well tokens and stays disabled when the reserve read fails', async () => {
  getQuote.mockRejectedValueOnce(rpcLimit()).mockRejectedValueOnce(rpcLimit());
  reserveRead
    .mockResolvedValueOnce([
      [BEAN_ADDRESS, BEAN_ADDRESS],
      [bean, wsteth],
      0n,
      0n,
    ])
    .mockRejectedValueOnce(new Error('RPC detail'));
  openDialog();
  await screen.findByText(/Unexpected BEAN/);
  expect(submitButton().disabled).toBe(true);
  fireEvent.click(screen.getByText('Refresh quote'));
  await screen.findByText(/Unable to read the RFF reserves/);
  expect(submitButton().disabled).toBe(true);
  expect(screen.queryByText(/RPC detail/)).toBeNull();
  expect(signer._signTypedData).not.toHaveBeenCalled();
});

it.each<[string, number]>([
  ['Verification failed', 400],
  ['Rate limit exceeded', 429],
  ['Rate limit exceeded', 400],
])('respects a service rejection (%s, %i)', async (message, status) => {
  getQuote.mockRejectedValueOnce(new RffApiError(message, status));
  openDialog();
  await screen.findByText(message);
  expect(reserveRead).not.toHaveBeenCalled();
  expect(submitButton().disabled).toBe(true);
});
