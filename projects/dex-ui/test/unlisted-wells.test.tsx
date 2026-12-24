import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ethers } from "ethers";
import { createStore, Provider } from "jotai";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ERC20Token, NativeToken, TokenValue } from "@beanstalk/sdk";

import { AddLiquidity } from "src/components/Liquidity/AddLiquidity";
import { ensureAllowance } from "src/components/Liquidity/allowance";
import { Wells } from "src/pages/Wells";
import { aquiferAtom, sdkAtom, underlyingTokenMapAtom, wellsAtom } from "src/state/atoms";
import { useWell } from "src/wells/useWell";

const CHAIN_ID = 42161;
const ACCOUNT = "0x0000000000000000000000000000000000000001";
const LISTED = "0xBEA00865405A02215B44eaADB853d0d2192Fc29D";
const UNLISTED = "0x00000000000000000000000000000000000000f1";

vi.mock("src/utils/wagmi/urls", () => ({ getRpcUrl: () => "https://rpc.invalid" }));
vi.mock("connectkit", () => ({ useModal: () => ({}), ConnectKitButton: { Custom: () => null } }));
vi.mock("wagmi", async (original) => ({
  ...(await original<object>()),
  useAccount: () => ({ address: ACCOUNT }),
  useChainId: () => CHAIN_ID
}));
vi.mock("src/state/atoms/chain.atoms", () => ({ useChainErrExists: () => false }));
vi.mock("src/utils/chain", async (original) => ({
  ...(await original<object>()),
  useSdkChainId: () => CHAIN_ID,
  useResolvedChainId: () => CHAIN_ID
}));
vi.mock("src/utils/ui/useIsMobile", () => ({ useIsMobile: () => false }));
vi.mock("src/utils/ui/useLagLoading", () => ({ useLagLoading: (loading: boolean) => loading }));

// Wells page data
vi.mock("src/wells/useBasinStats", () => ({ default: () => ({ data: [] }) }));
vi.mock("src/wells/useBeanstalkSiloAPYs", () => ({
  useBeanstalkSiloAPYs: () => ({ isLoading: false, getSiloAPYWithWell: () => undefined })
}));
vi.mock("src/wells/useBeanstalkSiloWhitelist", () => ({
  useBeanstalkSiloWhitelist: () => ({ getIsWhitelisted: () => false })
}));
vi.mock("src/wells/wellFunction/useWellFunctionNames", () => ({
  useWellFunctionNames: () => ({ data: {}, isLoading: false })
}));
vi.mock("src/components/Well/WellYieldWithTooltip", () => ({ WellYieldWithTooltip: () => null }));
vi.mock("src/components/TokenLogo", () => ({ TokenLogo: () => null }));
vi.mock("src/wells/useWellLPTokenPrice", () => ({
  useWellLPTokenPrice: (wells: any[]) => ({
    data: Object.fromEntries(wells.map((w) => [w.lpToken.address, w.lpToken.amount(2)]))
  })
}));
vi.mock("src/tokens/useLPPositionSummary", () => ({
  useLPPositionSummary: () => ({
    hasPositions: true,
    getPositionWithWell: (well: any) => {
      const amount = well.lpToken.amount(5);
      return { total: amount, external: amount, silo: amount, internal: amount };
    }
  })
}));
// The app looks up prices by token symbol.
vi.mock("src/utils/price/useTokenPrices", () => ({
  useTokenPrices: (_wells: unknown, options?: { select?: (data: object) => unknown }) => {
    const prices = { BEAN: TokenValue.ONE, WETH: TokenValue.ONE };
    return { data: options?.select ? options.select(prices) : prices, isLoading: false };
  }
}));

// Add Liquidity form data
vi.mock("src/wells/useWellReserves", () => ({
  useWellReserves: (well: any) => ({ reserves: well.reserves, refetch: vi.fn() })
}));
vi.mock("src/components/Liquidity/allowance", () => ({
  ensureAllowance: vi.fn(async () => {}),
  hasMinimumAllowance: vi.fn(async () => false)
}));
vi.mock("src/components/Liquidity/QuoteDetails", () => ({ default: () => null }));
vi.mock("src/components/Swap/TokenInput", () => ({
  TokenInput: ({ id, token, onAmountChange }: any) => (
    <button onClick={() => onAmountChange(token.amount(1))}>{`${id} ${token.symbol}`}</button>
  )
}));

const makeToken = (address: string, symbol: string, isLP = false) => {
  const token = new ERC20Token(CHAIN_ID, address, 6, symbol, { isLP }, {} as any);
  vi.spyOn(token, "getBalance").mockImplementation(async () => token.amount(1000));
  return token;
};

const BEAN = makeToken("0x0000000000000000000000000000000000000b01", "BEAN");
const WETH = makeToken("0x0000000000000000000000000000000000000e01", "WETH");
const FAKE_BEAN = makeToken("0x0000000000000000000000000000000000000b02", "BEAN");
const FAKE_WETH = makeToken("0x0000000000000000000000000000000000000e02", "WETH");
const FAKE_ETH = makeToken("0x0000000000000000000000000000000000000e03", "ETH");

const makeWell = (address: string, tokens: ERC20Token[], reserve: number) =>
  ({
    address: address.toLowerCase(),
    name: address,
    tokens,
    reserves: tokens.map((token) => token.amount(reserve)),
    lpToken: makeToken(address, "LP", true),
    addLiquidityQuote: async () => TokenValue.ONE
  }) as any;

const listedWell = makeWell(LISTED, [BEAN, WETH], 10);
// Claims far more liquidity than the real Well.
const unlistedWell = makeWell(UNLISTED, [FAKE_BEAN, FAKE_WETH], 1_000_000_000);

const getWell = vi.fn(async (address: string) => makeWell(address, [BEAN, WETH], 10));
const wellImplementation = vi.fn(async (_address: string) => ethers.constants.AddressZero);

const provider = { getBalance: async () => ethers.utils.parseEther("1000") } as any;

const sdk = {
  chainId: CHAIN_ID,
  pools: { getWells: () => [{ address: LISTED }] },
  wells: { getWell },
  tokens: {
    ETH: new NativeToken(CHAIN_ID, null, 18, "ETH", {}, provider),
    WETH,
    getIsWhitelistedWellLPToken: () => false
  },
  addresses: { DEPOT: { get: () => "0x00000000000000000000000000000000000000d0" } },
  toJSON: () => "sdk"
} as any;

const makeStore = (wells: any[]) => {
  const store = createStore();
  store.set(sdkAtom, sdk);
  store.set(aquiferAtom, { contract: { wellImplementation } } as any);
  store.set(wellsAtom, { data: wells, error: null, isLoading: false });
  return store;
};

const renderApp = (children: React.ReactNode, wells = [unlistedWell, listedWell]) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Provider store={makeStore(wells)}>
        <MemoryRouter>{children}</MemoryRouter>
      </Provider>
    </QueryClientProvider>
  );

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("opening a Well by its address", () => {
  const ShowWell = ({ address }: { address: string }) => {
    const { well, error } = useWell(address);
    return <output>{error?.message || well?.address || "loading"}</output>;
  };

  const open = async (address: string) => {
    renderApp(<ShowWell address={address} />);
    const output = screen.getByRole("status");
    await waitFor(() => expect(output.textContent).not.toBe("loading"));
    return output.textContent;
  };

  it("refuses an address that the Aquifer did not create", async () => {
    expect(await open(UNLISTED)).toBe("There is no Well at this address.");
    expect(getWell).not.toHaveBeenCalled();
  });

  it("refuses a bad address without repeating it", async () => {
    expect(await open("Visit evil.example")).toBe("There is no Well at this address.");
    expect(getWell).not.toHaveBeenCalled();
  });

  it("opens an unlisted Well that the Aquifer created", async () => {
    wellImplementation.mockResolvedValueOnce(ACCOUNT);
    expect(await open(UNLISTED)).toBe(UNLISTED);
  });

  it("opens a listed Well that the Aquifer has no record of", async () => {
    expect(await open(LISTED)).toBe(LISTED.toLowerCase());
    cleanup();
    expect(await open(LISTED.toLowerCase())).toBe(LISTED.toLowerCase());
  });
});

describe("Wells page", () => {
  // Rows of the listed table, then rows of the unlisted table
  const getRows = () =>
    screen
      .getAllByRole("table")
      .map((table) =>
        [...table.querySelectorAll("tbody tr")].map((row) => row.textContent as string)
      );

  it("shows unlisted Wells in their own section without dollar values", () => {
    renderApp(<Wells />);
    const [listed, unlisted] = getRows();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toContain("$20");
    expect(unlisted).toHaveLength(1);
    expect(unlisted[0]).toContain("BEAN/WETH");
    expect(unlisted[0]).not.toMatch(/\$\d/);
    expect(screen.getByText("Unverified Wells.")).toBeTruthy();
  });

  it("does the same for liquidity positions", () => {
    renderApp(<Wells />);
    fireEvent.click(screen.getByText("My Liquidity Positions"));
    const [listed, unlisted] = getRows();
    expect(listed[0]).toContain("$10");
    expect(unlisted[0]).toContain("5");
    expect(unlisted[0]).not.toMatch(/\$\d/);
  });

  it("has no unverified section when all Wells are listed", () => {
    renderApp(<Wells />, [listedWell]);
    expect(getRows()).toHaveLength(1);
    expect(screen.queryByText("Unverified Wells.")).toBeNull();
  });
});

describe("adding liquidity", () => {
  const CONFIRM = "I checked this address and want to add liquidity to it";

  const renderForm = async (well: any) => {
    renderApp(
      <AddLiquidity
        well={well}
        loading={false}
        slippage={0.1}
        slippageSettingsClickHandler={() => {}}
        handleSlippageValueChange={() => {}}
      />
    );
    await act(async () => fireEvent.click(screen.getByText(/^input0/)));
    return (await screen.findByText("Approve BEAN")) as HTMLButtonElement;
  };

  it("asks to confirm the address of an unlisted Well before an approval", async () => {
    const approve = await renderForm(unlistedWell);
    expect(screen.getByText(UNLISTED)).toBeTruthy();
    expect(approve.disabled).toBe(true);
    fireEvent.click(approve);
    expect(ensureAllowance).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText(CONFIRM));
    expect(approve.disabled).toBe(false);
    await act(async () => fireEvent.click(approve));
    expect(ensureAllowance).toHaveBeenCalledTimes(1);
  });

  it("does not ask for a listed Well", async () => {
    const approve = await renderForm(listedWell);
    expect(screen.queryByText(CONFIRM)).toBeNull();
    expect(approve.disabled).toBe(false);
  });

  it("offers native ETH for the real WETH only", async () => {
    await renderForm(listedWell);
    expect(screen.getByText("input1 ETH")).toBeTruthy();
    expect(screen.getByText("Use Wrapped ETH")).toBeTruthy();
    cleanup();
    await renderForm(unlistedWell);
    expect(screen.getByText("input1 WETH")).toBeTruthy();
    expect(screen.queryByText("Use Wrapped ETH")).toBeNull();
  });
});

describe("token map", () => {
  it("does not let a token in an unlisted Well replace a real one", () => {
    const fakeWell = makeWell(UNLISTED, [FAKE_BEAN, FAKE_ETH], 10);
    const tokens = makeStore([listedWell, fakeWell]).get(underlyingTokenMapAtom);
    expect(tokens).toEqual({ BEAN, WETH, ETH: sdk.tokens.ETH });
    expect(tokens.BEAN.address).toBe(BEAN.address);
    expect(tokens.ETH.address).toBe("");
  });
});
