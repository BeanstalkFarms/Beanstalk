import { providers } from "ethers";
import { addresses } from "./addresses";
import { Well__factory } from "./generated";

const CHAIN_ID = 42161;
const RPC_URL = process.env.ARBITRUM_RPC_URL;

const PUMP_V1_1 = addresses.MULTI_FLOW_PUMP_V1_1;
const PUMP_V1_2 = addresses.MULTI_FLOW_PUMP_V1_2;
const CP2 = addresses.CONSTANT_PRODUCT_2_V2;
const STABLE2 = addresses.STABLE2;

const WELLS = [
  ["BEAN:WETH", "0xBeA00Aa8130aCaD047E137ec68693C005f8736Ce", CP2, PUMP_V1_1],
  ["BEAN:wstETH", "0xBEa00BbE8b5da39a3F57824a1a13Ec2a8848D74F", CP2, PUMP_V1_1],
  ["BEAN:weETH", "0xBeA00Cc9F93E9a8aC0DFdfF2D64Ba38eb9C2e48c", CP2, PUMP_V1_1],
  ["BEAN:WBTC", "0xBea00DDe4b34ACDcB1a30442bD2B39CA8Be1b09c", CP2, PUMP_V1_2],
  ["BEAN:USDC", "0xBea00ee04D8289aEd04f92EA122a96dC76A91bd7", STABLE2, PUMP_V1_2],
  ["BEAN:USDT", "0xbEA00fF437ca7E8354B174339643B4d1814bED33", STABLE2, PUMP_V1_2]
] as const;

// Reads the live Wells. Run with ARBITRUM_RPC_URL set, for example after a Well was upgraded.
(RPC_URL ? describe : describe.skip)("Arbitrum addresses", () => {
  const provider = new providers.StaticJsonRpcProvider(RPC_URL, CHAIN_ID);

  it.each(WELLS)("are those that %s uses", async (_, address, wellFunction, pump) => {
    const well = await Well__factory.connect(address, provider).well();
    expect(well._wellFunction.target.toLowerCase()).toBe(wellFunction.get(CHAIN_ID));
    expect(well._pumps.map((p) => p.target.toLowerCase())).toEqual([pump.get(CHAIN_ID)]);
  });
});
