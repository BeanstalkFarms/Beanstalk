import { ChainId, ChainResolver } from "@beanstalk/sdk-core";
import { getTestUtils } from "./TestUtils/provider";

it("uses Ethereum token and routing addresses on the Ethereum fork without changing SDK defaults", () => {
  const original = ChainResolver.defaultChainId;
  const { wellsSdk } = getTestUtils();

  expect(ChainResolver.defaultChainId).toBe(original);
  expect(wellsSdk.chainId).toBe(ChainId.ETH_MAINNET);
  for (const symbol of ["BEAN", "WETH", "USDC", "DAI", "WSTETH"] as const) {
    expect(wellsSdk.tokens[symbol].address.toLowerCase()).toBe(wellsSdk.addresses[symbol].get(ChainId.ETH_MAINNET));
  }
  for (const name of ["PIPELINE", "DEPOT", "WETH9"] as const) {
    expect(wellsSdk.addresses[name].get(wellsSdk.chainId)).toBe(wellsSdk.addresses[name].get(ChainId.ETH_MAINNET));
  }
});
