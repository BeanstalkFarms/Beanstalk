import React from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { multicall } from "@wagmi/core";
import { ethers } from "ethers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ERC20Token } from "@beanstalk/sdk";
import { WellsSDK } from "@beanstalk/sdk-wells";

import { useIsMultiFlowPump } from "src/wells/pump/utils";
import { useMultiFlowPumpTWAReserves } from "src/wells/useMultiFlowPumpTWAReserves";

const { CHAIN_ID, state } = vi.hoisted(() => ({
  CHAIN_ID: 42161,
  state: { wells: [] as any[], sdk: {} as any }
}));

vi.mock("@wagmi/core", async (original) => ({ ...(await original<object>()), multicall: vi.fn() }));
vi.mock("src/utils/wagmi/config", () => ({ config: {} }));
vi.mock("src/utils/chain", async (original) => ({
  ...(await original<object>()),
  useSdkChainId: () => CHAIN_ID,
  useResolvedChainId: () => CHAIN_ID
}));
vi.mock("src/utils/sdk/useSdk", () => ({ default: () => state.sdk }));
vi.mock("src/wells/useWells", () => ({ useWells: () => ({ data: state.wells }) }));
vi.mock("src/wells/useBeanstalkSiloWhitelist", () => ({
  useBeanstalkSiloWhitelist: () => ({ getIsWhitelisted: () => true })
}));

const PUMP_WETH = "0xBA150002660BbCA20675D1C1535Cd76C98A95b13";
const PUMP_USDC = "0x8F83F259a9F28F1e6253475b961D6aAA76CbC146";

const makeWell = (address: string, symbol: string, pump: string, data: string): any => ({
  address,
  pumps: [{ address: pump, data }],
  tokens: [
    new ERC20Token(CHAIN_ID, "0x0000000000000000000000000000000000000b01", 6, "BEAN"),
    new ERC20Token(CHAIN_ID, "0x0000000000000000000000000000000000000b02", 6, symbol)
  ]
});

const wethWell = makeWell("0x00000000000000000000000000000000000000F1", "WETH", PUMP_WETH, "0x01");
const usdcWell = makeWell("0x00000000000000000000000000000000000000F2", "USDC", PUMP_USDC, "0x02");
const otherWell = makeWell(
  "0x00000000000000000000000000000000000000F3",
  "USDC",
  "0x0000000000000000000000000000000000000c01",
  "0x03"
);

const provider = new ethers.providers.StaticJsonRpcProvider("http://rpc.invalid", CHAIN_ID);

state.sdk = {
  chainId: CHAIN_ID,
  wells: { addresses: new WellsSDK({ provider }).addresses },
  contracts: {
    beanstalk: {
      time: async () => ({ timestamp: 1_800_000_000 }),
      wellOracleSnapshot: async (well: string) => `snapshot of ${well}`
    }
  }
};

const wrapper = ({ children }: { children?: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe("Multi Flow Pump", () => {
  afterEach(cleanup);

  it("recognizes both Pumps of the Beanstalk Wells on Arbitrum", () => {
    const { result } = renderHook(() => useIsMultiFlowPump(), { wrapper });
    const { getIsMultiFlow } = result.current;
    expect(getIsMultiFlow(wethWell)).toMatchObject({ isMultiFlow: true, isV1_1: true });
    expect(getIsMultiFlow(usdcWell)).toMatchObject({ isMultiFlow: true, isV1_1: false });
    expect(getIsMultiFlow(otherWell)).toMatchObject({ isMultiFlow: false });
  });

  it("shows each Well its own time-weighted average reserves", async () => {
    state.wells = [wethWell, usdcWell, otherWell];
    vi.mocked(multicall).mockResolvedValue([
      { result: [[1_000_000n, 2_000_000n], "0x"] },
      { result: [[3_000_000n, 4_000_000n], "0x"] }
    ] as any);

    const { result } = renderHook(() => useMultiFlowPumpTWAReserves(), { wrapper });
    await waitFor(() => expect(result.current.getTWAReservesWithWell(wethWell)).toBeDefined());

    const reservesOf = (well: any) =>
      result.current.getTWAReservesWithWell(well)?.map((reserve) => reserve.toHuman());
    expect(reservesOf(wethWell)).toEqual(["1", "2"]);
    expect(reservesOf(usdcWell)).toEqual(["3", "4"]);
    expect(reservesOf(otherWell)).toBeUndefined();

    // The Pump reads its settings from the data that the Well keeps for it.
    const { contracts } = vi.mocked(multicall).mock.calls[0][1] as any;
    expect(contracts.map((call: any) => [call.address, call.args[3]])).toEqual([
      [PUMP_WETH, "0x01"],
      [PUMP_USDC, "0x02"]
    ]);
  });
});
