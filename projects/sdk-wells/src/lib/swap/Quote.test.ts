import { ERC20Token, NativeToken, Token, TokenValue } from "@beanstalk/sdk-core";
import { providers } from "ethers";
import { addresses } from "src/constants/addresses";
import { Well__factory } from "src/constants/generated";
import { Route } from "../routing";
import type { WellsSDK } from "../WellsSDK";
import { Quote } from "./Quote";
import { SwapStep } from "./SwapStep";
import { UnWrapEthStep } from "./UnWrapStep";
import { WrapEthStep } from "./WrapStep";

const CHAIN_ID = 42161;
const ACCOUNT = "0x0000000000000000000000000000000000000001";
const WELL = "0x00000000000000000000000000000000000000f1";

const provider = new providers.StaticJsonRpcProvider("http://rpc.invalid", CHAIN_ID);
const sdk = { chainId: CHAIN_ID, providerOrSigner: provider } as unknown as WellsSDK;

const ETH = new NativeToken(CHAIN_ID, null, 18, "ETH");
const WETH = new ERC20Token(CHAIN_ID, addresses.WETH9.get(CHAIN_ID), 18, "WETH");
const FAKE_ETH = new ERC20Token(CHAIN_ID, "0x0000000000000000000000000000000000000e01", 18, "ETH");
const FAKE_WETH = new ERC20Token(CHAIN_ID, "0x0000000000000000000000000000000000000e02", 18, "WETH");

const well = {
  address: WELL,
  contract: Well__factory.connect(WELL, provider),
  swapFromQuote: async (_from: Token, _to: Token, amount: TokenValue) => amount
} as any;

const makeQuote = (from: Token, to: Token) => {
  const route = new Route();
  route.addStep({ from, to, well });
  return new Quote(sdk, from, to, route, ACCOUNT);
};

describe("Quote", () => {
  it("wraps and unwraps the real ETH and WETH", () => {
    expect(makeQuote(ETH, WETH).steps[0]).toBeInstanceOf(WrapEthStep);
    expect(makeQuote(WETH, ETH).steps[0]).toBeInstanceOf(UnWrapEthStep);
  });

  it("swaps other tokens that use the symbols ETH and WETH", () => {
    expect(makeQuote(FAKE_ETH, FAKE_WETH).steps[0]).toBeInstanceOf(SwapStep);
    expect(makeQuote(FAKE_WETH, FAKE_ETH).steps[0]).toBeInstanceOf(SwapStep);
    expect(makeQuote(ETH, FAKE_WETH).steps[0]).toBeInstanceOf(SwapStep);
    expect(makeQuote(FAKE_WETH, ETH).steps[0]).toBeInstanceOf(SwapStep);
  });

  it("asks for an approval for a token with the symbol ETH", async () => {
    jest.spyOn(FAKE_ETH, "getAllowance").mockResolvedValue(TokenValue.ZERO);
    const quote = makeQuote(FAKE_ETH, WETH);
    expect(await quote.getApproval(FAKE_ETH, FAKE_ETH.amount(1), WELL, ACCOUNT)).toBeDefined();
    expect(await quote.getApproval(ETH, ETH.amount(1), WELL, ACCOUNT)).toBeUndefined();
  });

  it("returns the recipient that the swap pays", async () => {
    jest.spyOn(FAKE_ETH, "getAllowance").mockResolvedValue(TokenValue.MAX_UINT256);
    jest.spyOn(provider, "estimateGas").mockRejectedValue(new Error("offline"));
    const quote = await makeQuote(FAKE_ETH, WETH).quoteForward(1, ACCOUNT, 0.1);
    expect(quote.recipient).toBe(ACCOUNT);
  });
});
