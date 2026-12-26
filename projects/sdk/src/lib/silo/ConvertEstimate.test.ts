import { BigNumber, ethers } from "ethers";
import { TokenValue } from "@beanstalk/sdk-core";
import { Beanstalk__factory } from "src/constants/generated";
import { ERC20Token } from "src/classes/Token";
import { BeanstalkSDK } from "src/lib/BeanstalkSDK";
import { applyDeposit, makeTokenSiloBalance } from "./utils";

const ACCOUNT = "0x0000000000000000000000000000000000000001";
const STEM_TIP = BigNumber.from(10_000_000);
const GERMINATING_STEM = BigNumber.from(9_000_000);
const iface = Beanstalk__factory.createInterface();

const provider = new ethers.providers.StaticJsonRpcProvider("http://rpc.invalid", 42161);
const sdk = new BeanstalkSDK({ signer: new ethers.VoidSigner(ACCOUNT, provider), provider });
const { BEAN, BEAN_WSTETH_WELL_LP, UNRIPE_BEAN, UNRIPE_BEAN_WSTETH } = sdk.tokens;

type Live = {
  /** [stem, amount, bdv] */
  deposits: [number, string, string][];
  maxAmountIn: BigNumber;
  amountOut: BigNumber;
  missing: BigNumber;
  /** What a static call of `convert` returns, or the reason it reverts with. */
  convert: { toStem: number; toBdv: string } | string;
  /** The BDV of the Deposit at `toStem`, before and after the convert. */
  bdvAtStem: [string, string];
};

const setup = (from: ERC20Token, live: Partial<Live> = {}) => {
  const state: Live = {
    deposits: [
      [1_000_000, "100", "50"],
      [2_000_000, "100", "60"]
    ],
    maxAmountIn: ethers.constants.MaxUint256,
    amountOut: BigNumber.from(100_000_000),
    missing: BigNumber.from(0),
    convert: { toStem: 1_000_000, toBdv: "100" },
    bdvAtStem: ["0", "100"],
    ...live
  };
  const beans = (amount: string) => ethers.utils.parseUnits(amount, 6);

  const beanstalk = {
    interface: iface,
    getMaxAmountIn: jest.fn(async () => state.maxAmountIn),
    getAmountOut: jest.fn(async () => state.amountOut),
    getMissingConvertOutput: jest.fn(async () => state.missing),
    getGerminatingStem: jest.fn(async () => GERMINATING_STEM),
    getDeposit: jest.fn(async () => [BigNumber.from(1), beans(state.bdvAtStem[0])]),
    convert: jest.fn(async () => "sent"),
    callStatic: {
      advancedFarm: jest.fn(async (_calls: { callData: string }[], _overrides: object) => {
        if (typeof state.convert === "string") throw new Error(state.convert);
        const { toStem, toBdv } = state.convert;
        return [
          iface.encodeFunctionResult("convert", [toStem, 1, 1, 1, beans(toBdv)]),
          iface.encodeFunctionResult("getDeposit", [1, beans(state.bdvAtStem[1])])
        ];
      })
    }
  };
  Object.assign(sdk.contracts, { beanstalk });

  const balance = makeTokenSiloBalance();
  state.deposits.forEach(([stem, amount, bdv]) =>
    applyDeposit(balance, from, STEM_TIP, {
      id: BigNumber.from(stem),
      stem,
      amount: from.fromHuman(amount).toBlockchain(),
      bdv: beans(bdv),
      germinatingStem: GERMINATING_STEM
    })
  );
  jest.spyOn(sdk.silo, "getBalance").mockResolvedValue(balance);
  jest.spyOn(sdk.sun, "getSeason").mockResolvedValue(1);

  /** The arguments of the convert that was simulated. */
  const getSimulated = () => {
    const [calls, overrides] = beanstalk.callStatic.advancedFarm.mock.calls[0];
    const { stems, amounts, convertData } = iface.decodeFunctionData("convert", calls[0].callData);
    return { stems: stems.map(Number), amounts: amounts.map(String), convertData, overrides };
  };
  return { beanstalk, getSimulated };
};

const minAmountOutOf = (convertData: string) =>
  ethers.utils.defaultAbiCoder
    .decode(["uint256", "uint256", "uint256", "address"], convertData)[2]
    .toString();

describe("Convert estimate", () => {
  afterEach(() => jest.restoreAllMocks());

  it("reads the output, the BDV and the loss from Beanstalk", async () => {
    const { beanstalk, getSimulated } = setup(BEAN_WSTETH_WELL_LP, {
      missing: ethers.utils.parseEther("0.05"),
      convert: { toStem: 1_000_000, toBdv: "80" },
      bdvAtStem: ["0", "80"]
    });
    const estimate = await sdk.silo.convertEstimate(
      BEAN_WSTETH_WELL_LP,
      BEAN,
      BEAN_WSTETH_WELL_LP.amount(100),
      1
    );

    expect(estimate.amountOut.toHuman()).toBe("100");
    expect(estimate.minAmountOut.toHuman()).toBe("99");
    expect(estimate.toBdv.toHuman()).toBe("80");
    expect(estimate.germinatingBdv.toHuman()).toBe("0");
    expect(estimate.loss.toHuman()).toBe("0.05");
    // The Deposit has 50 BDV and is 9,000,000 Stem behind the Stem Tip.
    const [{ stalk }] = estimate.conversion.crates;
    expect(stalk.grown.toNumber()).toBeCloseTo(0.045, 10);
    expect(estimate.grownStalkLost.toNumber()).toBeCloseTo(0.00225, 10);

    expect(beanstalk.getMissingConvertOutput).toHaveBeenCalledWith(
      BEAN_WSTETH_WELL_LP.address,
      false
    );
    const { stems, convertData, overrides } = getSimulated();
    expect(stems).toEqual([1_000_000]);
    expect(minAmountOutOf(convertData)).toBe("99000000");
    expect(overrides).toEqual({ from: ACCOUNT });
  });

  it("reports the BDV that germinates", async () => {
    // 10 of the BDV at that Stem was there before.
    setup(BEAN_WSTETH_WELL_LP, {
      convert: { toStem: 1_000_000, toBdv: "80" },
      bdvAtStem: ["10", "75"]
    });
    const amount = BEAN_WSTETH_WELL_LP.amount(100);
    const split = await sdk.silo.convertEstimate(BEAN_WSTETH_WELL_LP, BEAN, amount);
    expect(split.toBdv.toHuman()).toBe("80");
    expect(split.germinatingBdv.toHuman()).toBe("15");

    setup(BEAN_WSTETH_WELL_LP, {
      convert: { toStem: GERMINATING_STEM.toNumber(), toBdv: "80" },
      bdvAtStem: ["0", "80"]
    });
    const all = await sdk.silo.convertEstimate(BEAN_WSTETH_WELL_LP, BEAN, amount);
    expect(all.germinatingBdv.toHuman()).toBe("80");
  });

  it("leaves out Deposits that germinate", async () => {
    const deposits: Live["deposits"] = [
      [1_000_000, "100", "60"],
      // Its BDV is the lowest, so it would be used first.
      [GERMINATING_STEM.toNumber(), "100", "10"]
    ];
    const { getSimulated } = setup(BEAN_WSTETH_WELL_LP, { deposits });
    await sdk.silo.convertEstimate(BEAN_WSTETH_WELL_LP, BEAN, BEAN_WSTETH_WELL_LP.amount(100));
    expect(getSimulated().stems).toEqual([1_000_000]);

    await expect(
      sdk.silo.convertEstimate(BEAN_WSTETH_WELL_LP, BEAN, BEAN_WSTETH_WELL_LP.amount(150))
    ).rejects.toThrow("still germinating");
    await expect(
      sdk.silo.convertEstimate(BEAN_WSTETH_WELL_LP, BEAN, BEAN_WSTETH_WELL_LP.amount(201))
    ).rejects.toThrow("Insufficient balance");
  });

  it("refuses more than the maximum", async () => {
    const { beanstalk } = setup(UNRIPE_BEAN_WSTETH, { maxAmountIn: BigNumber.from(99_000_000) });
    await expect(
      sdk.silo.convertEstimate(UNRIPE_BEAN_WSTETH, UNRIPE_BEAN, UNRIPE_BEAN_WSTETH.amount(100))
    ).rejects.toThrow("At most 99 urBEANwstETH can be converted to urBEAN now");
    expect(beanstalk.callStatic.advancedFarm).not.toHaveBeenCalled();
  });

  it("throws the reason for which Beanstalk refuses the convert", async () => {
    setup(BEAN_WSTETH_WELL_LP, { convert: "Convert: Non-zero Stalk Penalty" });
    await expect(
      sdk.silo.convertEstimate(BEAN_WSTETH_WELL_LP, BEAN, BEAN_WSTETH_WELL_LP.amount(100))
    ).rejects.toThrow("Convert: Non-zero Stalk Penalty");
  });

  it.each([
    ["Beans to LP", BEAN, BEAN_WSTETH_WELL_LP, true],
    ["LP to Beans", BEAN_WSTETH_WELL_LP, BEAN, false]
  ])("asks for the loss of %s in the right direction", async (_, from, to, fromBeans) => {
    const { beanstalk } = setup(from);
    await sdk.silo.siloConvert.getConvertLoss(from, to);
    expect(beanstalk.getMissingConvertOutput).toHaveBeenCalledWith(
      BEAN_WSTETH_WELL_LP.address,
      fromBeans
    );
  });

  it.each([
    ["Unripe Beans to Unripe LP", UNRIPE_BEAN, UNRIPE_BEAN_WSTETH],
    ["Unripe Beans to Beans", UNRIPE_BEAN, BEAN],
    ["Unripe LP to LP", UNRIPE_BEAN_WSTETH, BEAN_WSTETH_WELL_LP],
    ["LP to the same LP", BEAN_WSTETH_WELL_LP, BEAN_WSTETH_WELL_LP]
  ])("has no loss for %s", async (_, from, to) => {
    const { beanstalk } = setup(from);
    const { loss, grownStalkLost } = await sdk.silo.convertEstimate(from, to, from.amount(100));
    expect(loss.toHuman()).toBe("0");
    expect(grownStalkLost.toHuman()).toBe("0");
    expect(beanstalk.getMissingConvertOutput).not.toHaveBeenCalled();
  });

  it("does not send a convert that loses more than `maxLoss`", async () => {
    const { beanstalk } = setup(BEAN_WSTETH_WELL_LP, { missing: ethers.utils.parseEther("0.05") });
    const amount: TokenValue = BEAN_WSTETH_WELL_LP.amount(100);
    const convert = (maxLoss?: number) =>
      sdk.silo.convert(BEAN_WSTETH_WELL_LP, BEAN, amount, 0.1, {}, maxLoss);

    await expect(convert()).rejects.toThrow("would lose 5.00% of its Grown Stalk");
    await expect(convert(4.9)).rejects.toThrow("would lose 5.00% of its Grown Stalk");
    expect(beanstalk.convert).not.toHaveBeenCalled();

    await convert(5);
    expect(beanstalk.convert).toHaveBeenCalledTimes(1);
  });
});
