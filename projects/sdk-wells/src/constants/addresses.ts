import { Address, ChainId } from "@beanstalk/sdk-core";

export const addresses = {
  // Tokens
  BEAN: Address.make({
    [ChainId.ETH_MAINNET]: "0xBEA0000029AD1c77D3d5D23Ba2D8893dB9d1Efab",
    [ChainId.ARBITRUM_MAINNET]: "0xBEA0005B8599265D41256905A9B3073D397812E4"
  }),
  WETH: Address.make({
    [ChainId.ETH_MAINNET]: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
    [ChainId.ARBITRUM_MAINNET]: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1"
  }),
  WSTETH: Address.make({
    [ChainId.ETH_MAINNET]: "0x7f39C581F595B53c5cb19bD0b3f8dA6c935E2Ca0",
    [ChainId.ARBITRUM_MAINNET]: "0x5979D7b546E38E414F7E9822514be443A4800529"
  }),
  WEETH: Address.make({
    [ChainId.ETH_MAINNET]: "0xCd5fE23C85820F7B72D0926FC9b05b43E359b7ee",
    [ChainId.ARBITRUM_MAINNET]: "0x35751007a407ca6FEFfE80b3cB397736D2cf4dbe"
  }),
  WBTC: Address.make({
    [ChainId.ETH_MAINNET]: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599",
    [ChainId.ARBITRUM_MAINNET]: "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f"
  }),
  USDC: Address.make({
    [ChainId.ETH_MAINNET]: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    [ChainId.ARBITRUM_MAINNET]: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831"
  }),
  USDT: Address.make({
    [ChainId.ETH_MAINNET]: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
    [ChainId.ARBITRUM_MAINNET]: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9"
  }),
  DAI: Address.make({
    [ChainId.ETH_MAINNET]: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
    [ChainId.ARBITRUM_MAINNET]: "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1"
  }),
  STETH: Address.make({
    [ChainId.ETH_MAINNET]: "0xae7ab96520DE3A18E5e111B5EaAb095312D7fE84"
  }),
  ARB: Address.make({
    [ChainId.ETH_MAINNET]: "0xB50721BCf8d664c30412Cfbc6cf7a15145234ad1",
    [ChainId.ARBITRUM_MAINNET]: "0x912CE59144191C1204E64559FE8253a0e49E6548"
  }),

  // Contracts
  DEPOT: Address.make({
    [ChainId.ETH_MAINNET]: "0xDEb0f00071497a5cc9b4A6B96068277e57A82Ae2",
    [ChainId.ARBITRUM_MAINNET]: "0xdeb0f082ed3b0efe9257aea9f2e6e974aa4120c3"
  }),
  PIPELINE: Address.make({
    [ChainId.ETH_MAINNET]: "0xb1bE0000C6B3C62749b5F0c92480146452D15423",
    [ChainId.ARBITRUM_MAINNET]: "0xb1bE000644bD25996b0d9C2F7a6D6BA3954c91B0"
  }),
  WETH9: Address.make({
    [ChainId.ETH_MAINNET]: "0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2",
    [ChainId.ARBITRUM_MAINNET]: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1"
  }),
  UNWRAP_AND_SEND_JUNCTION: Address.make({
    [ChainId.ETH_MAINNET]: "0x737Cad465B75CDc4c11B3E312Eb3fe5bEF793d96",
    [ChainId.ARBITRUM_MAINNET]: "0xD6Fc4a63d7E93267c3007eA176081052369A4749"
  }),

  // ---- Well Components ----
  // On Arbitrum, these are the contracts that the whitelisted BEAN Wells use. A Well can change its
  // Pump and Well Function: `Well.loadWell` reads those of a Well from the Well itself.

  // Pumps
  /**
   * On Arbitrum, the Pump of BEAN:WBTC, BEAN:USDC and BEAN:USDT since December 24, 2026.
   * Use it for new Wells. The contract itself has no version number.
   */
  MULTI_FLOW_PUMP_V1_2: Address.make({
    [ChainId.ARBITRUM_MAINNET]: "0x8F83F259a9F28F1e6253475b961D6aAA76CbC146"
  }),
  /**
   * On Arbitrum, the Pump of BEAN:WETH, BEAN:wstETH and BEAN:weETH.
   */
  MULTI_FLOW_PUMP_V1_1: Address.make({
    [ChainId.ETH_MAINNET]: "0xBA51AaaAa95bA1d5efB3cB1A3f50a09165315A17",
    [ChainId.ARBITRUM_MAINNET]: "0xBA150002660BbCA20675D1C1535Cd76C98A95b13"
  }),

  // Well Functions
  CONSTANT_PRODUCT_2_V2: Address.make({
    [ChainId.ETH_MAINNET]: "0xBA150C2ae0f8450D4B832beeFa3338d4b5982d26",
    [ChainId.ARBITRUM_MAINNET]: "0xBA15000450Bf6d48ec50BD6327A9403E401b72b4"
  }),
  /** Stable2 1.2.0, used by BEAN:USDC and BEAN:USDT since December 24, 2026. */
  STABLE2: Address.make({
    [ChainId.ARBITRUM_MAINNET]: "0x9a87E68a7F761bFef20da3e4d8E16C6811E59976"
  }),

  // Well Implementations
  WELL_DOT_SOL: Address.make({
    [ChainId.ETH_MAINNET]: "0xba510e11eeb387fad877812108a3406ca3f43a4b",
    [ChainId.ARBITRUM_MAINNET]: "0xBA5106bd62b342afAcB93f1078fe60177A62d1a9"
  }),
  /** The implementation of the whitelisted BEAN Wells, which are upgradeable. */
  WELL_UPGRADEABLE: Address.make({
    [ChainId.ARBITRUM_MAINNET]: "0xBA510995783111be5301d93CCfD5dE4e3B28e50B"
  }),

  STABLE2_LOOKUP: Address.make({
    [ChainId.ARBITRUM_MAINNET]: "0xBA51055dAD14d3920e1798D2e8A152d91CaDb461"
  }),

  /**
   * @deprecated
   * @note Use `MULTI_FLOW_PUMP_V1_1` for new wells instead
   */
  MULTI_FLOW_PUMP_V1: Address.make({
    [ChainId.ETH_MAINNET]: "0xBA510f10E3095B83a0F33aa9ad2544E22570a87C"
  }),
  /**
   * @deprecated
   * @note Use `CONSTANT_PRODUCT_2_V2` for new wells instead
   */
  CONSTANT_PRODUCT_2_V1: Address.make({
    [ChainId.ETH_MAINNET]: "0xba510c20fd2c52e4cb0d23cfc3ccd092f9165a6e"
  })
};
