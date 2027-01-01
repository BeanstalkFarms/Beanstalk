// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  ERC20Token,
  FarmFromMode,
  FarmToMode,
  TokenValue,
} from '@beanstalk/sdk';
import BigNumber from 'bignumber.js';
import { beforeEach, expect, it, vi } from 'vitest';
import type { PodListing } from '~/state/farmer/market';
import FillListingForm from './FillListingForm';

// Keep Formik, TokenInputField, the quote provider and SmartSubmitButton real.
// The SDK has no provider or signer. The mock farm captures the encoded step.
const BEAN = new ERC20Token(42161, '0xBEA', 6, 'BEAN');
const tokens = {
  BEAN,
  PODS: new ERC20Token(42161, '0x123', 6, 'PODS'),
  ETH: new ERC20Token(42161, '', 18, 'ETH'),
  WETH: new ERC20Token(42161, '0x456', 18, 'WETH'),
};
const internal = new BigNumber(50);
let allowance = new BigNumber(0);
const balances = {
  [BEAN.address]: { internal, total: internal, external: new BigNumber(0) },
};
const encodeFunctionData = vi.fn();
const approve = vi.fn(async () => ({ wait: async () => ({}) }));
const onFilled = vi.fn();
const refreshField = vi.fn();
const add = vi.fn();
const execute = vi.fn(async (payment: TokenValue) => {
  add.mock.calls[0][0](payment.toBigNumber());
  return { wait: async () => ({}) };
});
const farm = { add, execute };
const sdk = { tokens, farm: { create: () => farm } };
const contract = { address: '0xabc123', interface: { encodeFunctionData } };
const amount = new BigNumber('461.478930');
const listing = {
  id: 'listing-10',
  account: '0xabc',
  index: new BigNumber(10),
  start: new BigNumber(0),
  maxHarvestableIndex: new BigNumber(100),
  pricePerPod: new BigNumber('0.0001'),
  amount,
  remainingAmount: amount,
  minFillAmount: new BigNumber(1),
  mode: FarmToMode.INTERNAL,
} as PodListing;

vi.mock('~/hooks/sdk', () => ({ default: () => sdk }));
vi.mock('~/hooks/beanstalk/useTokens', () => ({
  useBalanceTokens: () => tokens,
}));
vi.mock('~/hooks/farmer/useFarmerBalances', () => ({
  default: () => balances,
}));
vi.mock('~/hooks/farmer/usePreferredToken', () => ({ default: () => BEAN }));
vi.mock('~/hooks/chain/useTokenMap', () => ({ default: () => tokens }));
vi.mock('~/hooks/ledger/useAccount', () => ({ default: () => '0xdef' }));
vi.mock('~/hooks/ledger/useSigner', () => ({
  useSigner: () => ({ data: {} }),
}));
vi.mock('~/hooks/ledger/useContract', () => ({
  useBeanstalkContract: () => contract,
  useGetERC20Contract: () => () => [{ approve }],
}));
vi.mock('~/hooks/ledger/useFormMiddleware', () => ({
  default: () => ({ before: vi.fn() }),
}));
vi.mock('~/state/farmer/field/updater', () => ({
  useFetchFarmerField: () => [refreshField],
}));
vi.mock('~/state/farmer/balances/updater', () => ({
  useFetchFarmerBalances: () => [vi.fn()],
}));
vi.mock('~/state', () => ({
  useAppSelector: () => ({ harvestableIndex: new BigNumber(0) }),
}));
vi.mock('~/hooks/beanstalk/useMinTokensIn', () => ({
  useMinTokensIn: () => new BigNumber(0),
}));
vi.mock('~/classes/Token', () => ({
  default: class {},
  NativeToken: class {},
}));
vi.mock('~/constants/tokens', () => ({ STALK: {} }));
vi.mock('~/constants', async () => ({
  ZERO_BN: (await import('bignumber.js')).default(0),
  SupportedChainId: { ETH_MAINNET: 1, 42161: 'ARBITRUM_MAINNET' },
  CHAIN_INFO: {},
  MAX_UINT256: `0x${'f'.repeat(64)}`,
}));
vi.mock('~/constants/addresses', () => ({
  BEANSTALK_ADDRESSES: { 1: '0xabc123' },
  BEANSTALK_FERTILIZER_ADDRESSES: { 1: '0xabc456' },
}));
vi.mock('wagmi', () => ({ useAccount: () => ({ status: 'connected' }) }));
vi.mock('~/hooks/farmer/useAllowances', () => ({
  default: (_spender: string, selected: unknown[]) => [
    selected.map(() => allowance),
  ],
}));
vi.mock('~/hooks/chain/useChainId', () => ({ default: () => 42161 }));
vi.mock('~/hooks/chain/useChainConstant', () => ({ default: () => ({}) }));
vi.mock('~/hooks/app/useSetting', () => ({ default: () => [false] }));
vi.mock('~/components/Common/Connection/WalletButton', () => ({
  default: () => null,
}));
vi.mock('~/components/Common/Connection/NetworkButton', () => ({
  default: () => null,
}));
vi.mock('~/components/Common/Dialog', () => ({
  StyledDialog: () => null,
  StyledDialogActions: () => null,
  StyledDialogContent: () => null,
  StyledDialogTitle: () => null,
}));
vi.mock('~/util', async () => ({
  ...(await vi.importActual<typeof import('~/util/Tokens')>('~/util/Tokens')),
  ...(await vi.importActual<typeof import('~/util/BigNumber')>(
    '~/util/BigNumber'
  )),
  trimAddress: (s: string) => s,
  IS_DEV: false,
}));
vi.mock('~/components/App/muiTheme', () => ({
  BeanstalkPalette: {},
  FontSize: {},
}));
vi.mock('~/components/Common/Form/TokenSelectDialog', () => ({
  TokenSelectMode: { SINGLE: 0 },
}));
vi.mock('~/components/Common/Form/TokenAdornment', () => ({
  default: () => null,
}));
vi.mock('~/components/Common/AddressIcon', () => ({ default: () => null }));
vi.mock('~/components/Common/TxnToast', () => ({
  default: vi.fn(() => ({
    confirming: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  })),
}));
vi.mock('~/components/Common/Form/TokenOutput', () => ({
  default: Object.assign(
    ({ children }: React.PropsWithChildren<unknown>) => <>{children}</>,
    {
      Row: ({ amount: pods }: { amount: BigNumber }) => (
        <output>{pods.toFixed()}</output>
      ),
    }
  ),
}));
vi.mock('~/components/Common/Form', async () => ({
  SettingInput: () => null,
  TokenSelectDialog: () => null,
  TxnSeparator: () => null,
  TxnSettings: () => null,
  SmartSubmitButton: (
    await import('~/components/Common/Form/SmartSubmitButton')
  ).default,
}));

beforeEach(() => {
  vi.clearAllMocks();
  allowance = new BigNumber(0);
  balances[BEAN.address] = {
    internal,
    total: internal,
    external: new BigNumber(0),
  };
});

it('previews the default BEAN input and fills from Farm on Max without approval', async () => {
  render(<FillListingForm podListing={listing} onFilled={onFilled} />);
  const input = screen.getByRole('textbox') as HTMLInputElement;
  await waitFor(() => expect(input.disabled).toBe(false));
  fireEvent.change(input, { target: { value: '0.000099' } });
  expect(screen.getByText(/minimum fill/i)).toBeTruthy();
  expect(
    (screen.getByRole('button', { name: 'Fill' }) as HTMLButtonElement).disabled
  ).toBe(true);
  fireEvent.change(input, { target: { value: '0.02' } });
  expect(
    (screen.getByRole('button', { name: 'Fill' }) as HTMLButtonElement).disabled
  ).toBe(false);
  expect(screen.queryByRole('status')?.textContent).toBe('200');
  fireEvent.click(screen.getByText('(Max)'));
  expect(input.value).toBe('0.046147');
  expect(screen.queryByRole('status')?.textContent).toBe('461.47893');
  fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
  expect(execute.mock.calls[0][0].toBlockchain()).toBe('46147');
  expect(encodeFunctionData).toHaveBeenCalledWith('fillPodListing', [
    expect.objectContaining({ podAmount: '461478930' }),
    execute.mock.calls[0][0].toBigNumber(),
    FarmFromMode.INTERNAL,
  ]);
  expect(onFilled).toHaveBeenCalledWith(listing.id);
  expect(approve).not.toHaveBeenCalled();
});

it('keeps wallet approval separate from submitting a fill', async () => {
  balances[BEAN.address] = {
    internal: new BigNumber(0),
    total: internal,
    external: internal,
  };
  render(<FillListingForm podListing={listing} onFilled={onFilled} />);
  fireEvent.click(screen.getByText('(Max)'));
  const button = screen.getByRole('button', {
    name: 'Approve BEAN',
  }) as HTMLButtonElement;
  expect(button.type).toBe('button');
  fireEvent.click(button);
  await waitFor(() => expect(approve).toHaveBeenCalledTimes(1));
  expect(execute).not.toHaveBeenCalled();
  expect(onFilled).not.toHaveBeenCalled();
});

it('fills with the exact wallet allowance when the Farm covers the rest', async () => {
  balances[BEAN.address] = {
    internal: new BigNumber('0.02'),
    external: new BigNumber('0.026147'),
    total: new BigNumber('0.046147'),
  };
  allowance = balances[BEAN.address].external;
  render(<FillListingForm podListing={listing} onFilled={onFilled} />);
  fireEvent.click(screen.getByText('(Max)'));
  fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
  await waitFor(() => expect(onFilled).toHaveBeenCalledWith(listing.id));
  expect(approve).not.toHaveBeenCalled();
  expect(encodeFunctionData.mock.calls[0][1][2]).toBe(
    FarmFromMode.INTERNAL_EXTERNAL
  );
});
