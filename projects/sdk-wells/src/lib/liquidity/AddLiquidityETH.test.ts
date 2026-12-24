import { ERC20Token, TokenValue } from "@beanstalk/sdk-core";
import { providers } from "ethers";
import { addresses } from "src/constants/addresses";
import { Depot__factory, Well__factory } from "src/constants/generated";
import type { Well } from "../Well";
import type { WellsSDK } from "../WellsSDK";
import { AddLiquidityETH } from "./AddLiquidityETH";

const CHAIN_ID = 42161;
const ACCOUNT = "0x0000000000000000000000000000000000000001";
const WELL = "0x00000000000000000000000000000000000000f1";
const BEAN = "0x0000000000000000000000000000000000000b01";
const FAKE_WETH = "0x0000000000000000000000000000000000000e02";

const provider = new providers.StaticJsonRpcProvider("http://rpc.invalid", CHAIN_ID);
const sdk = { chainId: CHAIN_ID, providerOrSigner: provider } as unknown as WellsSDK;
const depot = Depot__factory.createInterface();

const getSteps = (wethAddress: string) => {
  const well = {
    address: WELL,
    contract: Well__factory.connect(WELL, provider),
    tokens: [new ERC20Token(CHAIN_ID, BEAN, 6, "BEAN"), new ERC20Token(CHAIN_ID, wethAddress, 18, "WETH")]
  } as unknown as Well;
  const amounts = [TokenValue.fromHuman(1, 6), TokenValue.fromHuman(2, 18)];
  const { steps, ethAmount } = new AddLiquidityETH(sdk).generateSteps(well, amounts, TokenValue.ONE, ACCOUNT);
  const transfers = steps
    .filter((step) => step.startsWith(depot.getSighash("transferToken")))
    .map((step) => depot.decodeFunctionData("transferToken", step).token.toLowerCase());
  return { transfers, ethAmount: ethAmount.toHuman() };
};

describe("AddLiquidityETH", () => {
  it("wraps ETH for the real WETH", () => {
    const weth = addresses.WETH9.get(CHAIN_ID);
    expect(getSteps(weth)).toEqual({ transfers: [BEAN], ethAmount: "2" });
  });

  it("does not spend ETH for another token with the symbol WETH", () => {
    expect(getSteps(FAKE_WETH)).toEqual({ transfers: [BEAN, FAKE_WETH], ethAmount: "0" });
  });
});
