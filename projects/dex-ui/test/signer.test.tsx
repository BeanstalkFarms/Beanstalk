import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ERC20Token, NativeToken, TokenValue } from "@beanstalk/sdk";

import { AddLiquidity } from "src/components/Liquidity/AddLiquidity";
import { RemoveLiquidity } from "src/components/Liquidity/RemoveLiquidity";
import { SwapRoot } from "src/components/Swap/SwapRoot";
import { sdkAtom } from "src/state/atoms";

// The wallet signs as SIGNER. A faulty wallet can tell the app that the account is OTHER.
const SIGNER = "0x00000000000000000000000000000000000000Aa";
const OTHER = "0x00000000000000000000000000000000000000bB";
const WELL = "0x00000000000000000000000000000000000000f1";
const CHAIN_ID = 42161;

const state = vi.hoisted(() => ({ account: "", toastError: vi.fn(), builder: {} as any }));

vi.mock("src/utils/wagmi/urls", () => ({ getRpcUrl: () => "https://rpc.invalid" }));
vi.mock("connectkit", () => ({ useModal: () => ({}), ConnectKitButton: { Custom: () => null } }));
vi.mock("wagmi", async (original) => ({
  ...(await original<object>()),
  useAccount: () => ({ address: state.account }),
  useChainId: () => 42161
}));
vi.mock("src/utils/chain", async (original) => ({
  ...(await original<object>()),
  useSdkChainId: () => 42161
}));
vi.mock("src/components/TxnToast/TransactionToast", () => ({
  TransactionToast: class {
    confirming = vi.fn();
    success = vi.fn();
    error = state.toastError;
  }
}));
vi.mock("src/components/Swap/TokenInput", () => ({
  TokenInput: ({ id, token, onAmountChange }: any) => (
    <button onClick={() => onAmountChange(token.amount(1))}>{id}</button>
  )
}));
vi.mock("src/components/Liquidity/QuoteDetails", () => ({ default: () => null }));
vi.mock("src/utils/price/usePrice", () => ({ getPrice: async () => null }));
vi.mock("src/utils/price/useTokenPrices", () => ({ useTokenPrices: () => ({ data: [] }) }));

// Swap
vi.mock("src/components/Swap/useSwapBuilder", () => ({ useSwapBuilder: () => state.builder }));
vi.mock("src/tokens/useTokens", () => ({ useTokens: () => ({ ETH, BEAN }) }));
vi.mock("src/tokens/useAllTokenBalance", () => ({
  useAllTokensBalance: () => ({ isLoading: false })
}));

// Liquidity
vi.mock("src/wells/useWellReserves", () => ({
  useWellReserves: () => ({ reserves: undefined, refetch: vi.fn() })
}));
vi.mock("src/components/Liquidity/allowance", () => ({
  ensureAllowance: vi.fn(),
  hasMinimumAllowance: async () => true
}));
vi.mock("src/tokens/useLPPositionSummary", () => ({
  useLPPositionSummary: () => ({
    getPositionWithWell: () => ({ external: well.lpToken.amount(100) }),
    refetch: vi.fn()
  })
}));
vi.mock("src/wells/useLiquidityQuote", () => ({
  useLiquidityQuote: () => ({
    balanced: { balancedQuote: { quote: [BEAN.amount(1), USDC.amount(1)], estimate: GAS } },
    oneToken: {},
    custom: {}
  })
}));

const GAS = TokenValue.fromHuman(100, 0);
const makeToken = (address: string, symbol: string) => {
  const token = new ERC20Token(CHAIN_ID, address, 6, symbol, {}, {} as any);
  vi.spyOn(token, "getBalance").mockImplementation(async () => token.amount(1000));
  return token;
};
const ETH = new NativeToken(CHAIN_ID, null, 18, "ETH", {}, {} as any);
vi.spyOn(ETH, "getBalance").mockImplementation(async () => ETH.amount(1000));
const BEAN = makeToken("0x0000000000000000000000000000000000000b01", "BEAN");
const USDC = makeToken("0x0000000000000000000000000000000000000c01", "USDC");
const WETH = makeToken("0x0000000000000000000000000000000000000e01", "WETH");

const send = vi.fn(async () => ({ wait: async () => ({}) }));
const well = {
  address: WELL,
  tokens: [BEAN, USDC],
  lpToken: makeToken(WELL, "LP"),
  addLiquidityQuote: async () => TokenValue.fromHuman(1, 18),
  addLiquidityGasEstimate: async () => GAS,
  addLiquidity: send,
  removeLiquidity: send
} as any;

const sdk = {
  chainId: CHAIN_ID,
  pools: { getWells: () => [{ address: WELL }] },
  wells: {},
  tokens: { ETH, WETH },
  addresses: { DEPOT: { get: () => "0x00000000000000000000000000000000000000d0" } },
  getAccount: async () => SIGNER.toLowerCase(),
  toJSON: () => "sdk"
} as any;

const makeApp = (children: React.ReactNode) => {
  const store = createStore();
  store.set(sdkAtom, sdk);
  const client = new QueryClient();
  return () => (
    <QueryClientProvider client={client}>
      <Provider store={store}>
        <MemoryRouter>{children}</MemoryRouter>
      </Provider>
    </QueryClientProvider>
  );
};

const formProps = {
  well,
  loading: false,
  slippage: 0.1,
  slippageSettingsClickHandler: () => {},
  handleSlippageValueChange: () => {}
};

const clickWhenEnabled = async (label: string | RegExp) => {
  await waitFor(() => expect((screen.getByText(label) as HTMLButtonElement).disabled).toBe(false));
  await act(async () => fireEvent.click(screen.getByText(label)));
};

beforeEach(() => {
  vi.clearAllMocks();
  state.builder = [
    {
      buildQuote: () => ({
        fromToken: ETH,
        quoteForward: async (_amount: TokenValue, recipient: string) => ({
          amount: BEAN.amount(1),
          amountWithSlippage: BEAN.amount(1),
          gas: GAS,
          recipient,
          doSwap: send
        })
      }),
      router: { getRoute: () => [{}] }
    },
    [ETH, BEAN]
  ];
});
afterEach(cleanup);

const forms = [
  ["swap", <SwapRoot key="swap" />, "input-amount", "Swap"],
  ["add liquidity", <AddLiquidity key="add" {...formProps} />, "input0", /^Add Liquidity/],
  [
    "remove liquidity",
    <RemoveLiquidity key="remove" {...formProps} />,
    "inputLpToken",
    /^Remove Liquidity/
  ]
] as const;

describe.each(forms)("%s", (_name, form, input, button) => {
  const submit = async () => {
    const App = makeApp(form);
    render(<App />);
    await waitFor(() => expect(screen.getByText(input)).toBeTruthy());
    await act(async () => fireEvent.click(screen.getByText(input)));
    await clickWhenEnabled(button);
  };

  it("sends when the account is the signer", async () => {
    state.account = SIGNER;
    await submit();
    expect(send).toHaveBeenCalledTimes(1);
    expect(state.toastError).not.toHaveBeenCalled();
  });

  it("does not send when the account is not the signer", async () => {
    state.account = OTHER;
    await submit();
    expect(send).not.toHaveBeenCalled();
    expect(state.toastError.mock.calls[0][0].message).toContain("account does not match");
  });
});

describe("swap", () => {
  it("does not send a quote that was made for another account", async () => {
    state.account = OTHER;
    const App = makeApp(<SwapRoot />);
    const { rerender } = render(<App />);
    await act(async () => fireEvent.click(screen.getByText("input-amount")));
    // The account is the signer again, but the quote still pays OTHER.
    state.account = SIGNER;
    rerender(<App />);
    await clickWhenEnabled("Swap");
    expect(send).not.toHaveBeenCalled();
  });
});
