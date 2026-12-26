import { expect, it, vi } from "vitest";

import { BeanstalkSDK, TokenValue } from "@beanstalk/sdk";
import { Well } from "@beanstalk/sdk/Wells";

import { loadHistory } from "src/wells/historyLoader";
import { AddEvent } from "src/wells/useWellHistory";

const deposit = (hash: string, reserves: string[], liquidity: string) => ({
  hash,
  reserves,
  liquidity,
  timestamp: "1798326104"
});

vi.mock("src/utils/wagmi/urls", () => ({ getRpcUrl: () => "https://rpc.invalid" }));
vi.mock("src/settings", async (original) => ({
  ...(await original<object>()),
  Settings: { LOAD_HISTORY_FROM_GRAPH: true }
}));
vi.mock("src/generated/graph/graphql", () => ({ GetWellEventsDocument: {} }));
vi.mock("src/wells/subgraphFetch", () => ({
  fetchFromSubgraphRequest: async () => async () => ({
    well: {
      swaps: [],
      withdraws: [],
      deposits: [
        deposit("sync", ["0", "0"], "0"),
        // Donated tokens can give a sync some LP tokens, but it still adds none itself.
        deposit("syncWithLP", ["0", "0"], "4488394934287"),
        deposit("oneSided", ["0", "5000000"], "7000000"),
        deposit("both", ["1000000", "5000000"], "9000000")
      ]
    }
  })
}));

it("does not list the syncs of a Sunrise as added liquidity", async () => {
  const token = { fromBlockchain: (amount: string) => TokenValue.fromBlockchain(amount, 6) };
  const well = { address: "0x1", lpToken: token, tokens: [token, token] } as unknown as Well;

  const events = await loadHistory({ chainId: 42161 } as BeanstalkSDK, well);

  expect(events.map((e) => e.tx)).toEqual(["oneSided", "both"]);
  expect((events[0] as AddEvent).tokenAmounts.map((a) => a.toHuman())).toEqual(["0", "5"]);
});
