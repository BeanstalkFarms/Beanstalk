const { expect } = require("chai");
const { deploy } = require("../../scripts/deploy.js");
const { EXTERNAL } = require("./utils/balances.js");
const {
  BEAN,
  UNRIPE_BEAN,
  UNRIPE_LP,
  WETH,
  BEANSTALK,
  BEANSTALK_PUMP,
  BEAN_ETH_WELL,
  ZERO_BYTES
} = require("./utils/constants");
const { ConvertEncoder } = require("./utils/encoder.js");
const { to18, to6, toStalk } = require("./utils/helpers.js");
const { takeSnapshot, revertToSnapshot } = require("./utils/snapshot");
const { setEthUsdChainlinkPrice } = require("../../utils/oracle.js");
const { deployBasin } = require("../../scripts/basin.js");
const { toBN } = require("../../utils/helpers.js");
const { getAllBeanstalkContracts } = require("../../utils/contracts");
const {
  setRecapitalizationParams,
  endGermination,
  syncPump,
  useMockPump,
  freezePump
} = require("./utils/testHelpers.js");
const { getBean } = require("../../utils/contracts.js");

let user, user2, owner;

describe("Unripe Convert", function () {
  before(async function () {
    [owner, user, user2] = await ethers.getSigners();

    const contracts = await deploy((verbose = false), (mock = true), (reset = true));
    ownerAddress = contracts.account;
    this.diamond = contracts.beanstalkDiamond;
    // `beanstalk` contains all functions that the regular beanstalk has.
    // `mockBeanstalk` has functions that are only available in the mockFacets.
    [beanstalk, mockBeanstalk] = await getAllBeanstalkContracts(this.diamond.address);

    mockBeanstalk.setBarnRaiseWell(BEAN_ETH_WELL);
    bean = await getBean();
    this.weth = await ethers.getContractAt("MockToken", WETH);

    await setEthUsdChainlinkPrice("1000");

    this.well = await ethers.getContractAt("IWell", BEAN_ETH_WELL);
    this.wellToken = await ethers.getContractAt("IERC20", BEAN_ETH_WELL);
    await this.wellToken.connect(owner).approve(BEANSTALK, ethers.constants.MaxUint256);
    await bean.connect(owner).approve(BEANSTALK, ethers.constants.MaxUint256);

    await mockBeanstalk.siloSunrise(0);
    await bean.mint(user.address, to6("10000000000"));
    await bean.mint(user2.address, to6("10000000000"));
    await this.weth.mint(user.address, to18("1000000000"));
    await this.weth.mint(user2.address, to18("1000000000"));

    await bean.connect(user).approve(this.well.address, ethers.constants.MaxUint256);
    await bean.connect(user2).approve(this.well.address, ethers.constants.MaxUint256);
    await bean.connect(owner).approve(this.well.address, ethers.constants.MaxUint256);
    await this.weth.connect(user).approve(this.well.address, ethers.constants.MaxUint256);
    await this.weth.connect(user2).approve(this.well.address, ethers.constants.MaxUint256);
    await this.weth.connect(owner).approve(this.well.address, ethers.constants.MaxUint256);
    await bean.connect(user).approve(beanstalk.address, ethers.constants.MaxUint256);
    await bean.connect(user2).approve(beanstalk.address, ethers.constants.MaxUint256);
    await this.wellToken.connect(user).approve(beanstalk.address, ethers.constants.MaxUint256);
    await this.wellToken.connect(user2).approve(beanstalk.address, ethers.constants.MaxUint256);

    await this.well
      .connect(user)
      .addLiquidity([to6("1000000"), to18("1000")], 0, owner.address, ethers.constants.MaxUint256);
    await useMockPump();

    this.unripeBean = await ethers.getContractAt("MockToken", UNRIPE_BEAN);
    this.unripeLP = await ethers.getContractAt("MockToken", UNRIPE_LP);

    await this.unripeBean.mint(user.address, to6("10000"));
    await this.unripeLP.mint(user.address, to6("3162.277660"));
    await this.unripeBean.connect(user).approve(this.diamond.address, to18("100000000"));
    await this.unripeLP.connect(user).approve(this.diamond.address, to18("100000000"));

    // Set recapitalization parameters (see function for default values).
    await setRecapitalizationParams(owner);
  });

  beforeEach(async function () {
    snapshotId = await takeSnapshot();
  });

  afterEach(async function () {
    await revertToSnapshot(snapshotId);
  });

  // Unripe Well converts need the Barn Raise Well's Pump to have caught up with its reserves,
  // so each test that moves the Well lets the MockPump catch up before reading the getters.
  describe("calculates beans to peg", async function () {
    it("p > 1", async function () {
      await this.well
        .connect(user)
        .addLiquidity([to6("0"), to18("0.2")], "0", user.address, ethers.constants.MaxUint256);
      await syncPump(this.well);
      expect(await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP)).to.be.equal(to6("2000"));
    });

    it("p > 1, before the Pump has seen the move", async function () {
      await this.well
        .connect(user)
        .addLiquidity([to6("0"), to18("0.2")], "0", user.address, ethers.constants.MaxUint256);
      expect(await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP)).to.be.equal("0");
    });

    it("p = 1", async function () {
      expect(await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP)).to.be.equal("0");
    });

    it("p < 1", async function () {
      await this.well
        .connect(user)
        .addLiquidity([to6("2000"), to18("0")], "0", user.address, ethers.constants.MaxUint256);
      await syncPump(this.well);
      expect(await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP)).to.be.equal("0");
    });
  });

  describe("calculates lp to peg", async function () {
    it("p > 1", async function () {
      await this.well
        .connect(user)
        .addLiquidity([to6("0"), to18("0.2")], "0", user.address, ethers.constants.MaxUint256);
      await syncPump(this.well);
      expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.be.equal("0");
    });

    it("p = 1", async function () {
      expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.be.equal("0");
    });

    it("p < 1", async function () {
      await this.well
        .connect(user)
        .addLiquidity([to6("2000"), to18("0")], "0", user.address, ethers.constants.MaxUint256);
      await syncPump(this.well);
      expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.be.equal(to6("31.606981"));
    });

    it("p < 1, before the Pump has seen the move", async function () {
      await this.well
        .connect(user)
        .addLiquidity([to6("2000"), to18("0")], "0", user.address, ethers.constants.MaxUint256);
      expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.be.equal("0");
    });
  });

  describe("convert beans to lp", async function () {
    describe("revert", async function () {
      beforeEach(async function () {
        await mockBeanstalk.teleportSunrise(10);
        mockBeanstalk.deployStemsUpgrade();
      });
      it("not enough LP", async function () {
        await beanstalk.connect(user).deposit(this.unripeBean.address, to6("200"), EXTERNAL);
        await this.well
          .connect(user)
          .addLiquidity([to6("0"), to18("0.02")], "0", user.address, ethers.constants.MaxUint256);
        await syncPump(this.well);
        const amountOut = await this.well.getAddLiquidityOut([to6("200"), "0"]);
        await expect(
          beanstalk
            .connect(user)
            .convert(
              ConvertEncoder.convertUnripeBeansToLP(to6("200"), amountOut.add(toBN("1"))),
              ["0"],
              [to6("200")]
            )
        ).to.be.revertedWith("");
      });

      it("p >= 1", async function () {
        await beanstalk.connect(user).deposit(this.unripeBean.address, to6("200"), EXTERNAL);
        await expect(
          beanstalk
            .connect(user)
            .convert(ConvertEncoder.convertUnripeBeansToLP(to6("200"), "0"), ["0"], ["1000"])
        ).to.be.revertedWith("Convert: P must be >= 1.");
      });
    });

    describe("basic", function () {
      beforeEach(async function () {
        await beanstalk.connect(user).deposit(this.unripeBean.address, to6("2000"), EXTERNAL);
        this.stem = await beanstalk.stemTipForToken(this.unripeBean.address);
        await this.well
          .connect(user)
          .addLiquidity([to6("0"), to18("0.2")], "0", user.address, ethers.constants.MaxUint256);
        await syncPump(this.well);
        // call sunrise twice to finish germination.
        await endGermination();
        this.quote = await beanstalk.getAmountOut(UNRIPE_BEAN, UNRIPE_LP, to6("1000"));
        this.stalkBefore = await beanstalk.totalStalk();
        this.result = await beanstalk
          .connect(user)
          .convert(
            ConvertEncoder.convertUnripeBeansToLP(to6("1000"), "0"),
            [this.stem],
            [to6("2000")]
          );
      });

      it("mints the quoted, pro rata amount of Unripe LP", async function () {
        // 1,000 urBEAN is 100 Beans of underlying. The urLP minted is backed by exactly the LP
        // those Beans added, at the current LP backing per urLP.
        expect(this.quote).to.eq("1581257");
      });

      // note: the new deposit's bdv is lower than the old one, but beanstalk takes the max of
      // the prev and new bdv when determining the bdv of the deposit.
      it("properly updates total values", async function () {
        expect(await beanstalk.bdv(this.unripeLP.address, this.quote)).to.be.lt(to6("100"));

        // updates unripeBean.
        expect(await beanstalk.getTotalDeposited(this.unripeBean.address)).to.eq(to6("1000"));
        expect(await beanstalk.getTotalDepositedBdv(this.unripeBean.address)).to.eq(to6("100"));

        // updates unripeLP. The Deposit keeps its stem and Grown Stalk, so it is not germinating.
        expect(await beanstalk.getTotalDeposited(this.unripeLP.address)).to.eq(this.quote);
        expect(await beanstalk.getTotalDepositedBdv(this.unripeLP.address)).to.eq(to6("100"));
        expect(await beanstalk.getGerminatingTotalDeposited(this.unripeLP.address)).to.eq("0");

        // Stalk is unchanged apart from Grown Stalk.
        expect(await beanstalk.totalStalk()).to.eq("2000000000400000000");
        expect(await beanstalk.getTotalGerminatingStalk()).to.eq("0");
      });

      it("properly updates user values", async function () {
        expect(await beanstalk.balanceOfStalk(user.address)).to.eq("2000000000400000000");
        expect(await beanstalk.balanceOfGerminatingStalk(user.address)).to.eq("0");
      });

      it("properly updates user deposits", async function () {
        expect(
          (await beanstalk.getDeposit(user.address, this.unripeBean.address, this.stem))[0]
        ).to.eq(to6("1000"));
        const deposit = await beanstalk.getDeposit(user.address, this.unripeLP.address, this.stem);
        expect(deposit[0]).to.eq(this.quote);
        expect(deposit[1]).to.eq(to6("100"));
      });

      it("emits events", async function () {
        await expect(this.result)
          .to.emit(beanstalk, "RemoveDeposits")
          .withArgs(user.address, this.unripeBean.address, ["1"], [to6("1000")], to6("1000"), [
            to6("100")
          ]);
        await expect(this.result)
          .to.emit(beanstalk, "AddDeposit")
          .withArgs(user.address, this.unripeLP.address, this.stem, this.quote, to6("100"));
      });
    });
  });

  describe("convert lp to beans", async function () {
    describe("revert", async function () {
      it("not enough Beans", async function () {
        await this.well
          .connect(user)
          .addLiquidity([to6("200"), "0"], "0", user.address, ethers.constants.MaxUint256);
        await syncPump(this.well);
        await beanstalk.connect(user).deposit(this.unripeLP.address, to6("1000"), EXTERNAL);
        await expect(
          beanstalk
            .connect(user)
            .convert(
              ConvertEncoder.convertUnripeLPToBeans(to6("2000"), to6("2500")),
              ["0"],
              [to6("2000")]
            )
        ).to.be.revertedWith("");
      });

      it("p >= 1", async function () {
        await this.well
          .connect(user)
          .addLiquidity(
            [to6("0"), to18("1")],
            to18("0.5"),
            user.address,
            ethers.constants.MaxUint256
          );
        await syncPump(this.well);
        await beanstalk.connect(user).deposit(this.unripeLP.address, to6("1000"), EXTERNAL);
        await expect(
          beanstalk
            .connect(user)
            .convert(
              ConvertEncoder.convertUnripeLPToBeans(to6("2000"), to6("2500")),
              ["0"],
              [to6("2000")]
            )
        ).to.be.revertedWith("Convert: P must be < 1.");
      });
    });

    describe("below max", function () {
      beforeEach(async function () {
        await this.well
          .connect(user)
          .addLiquidity([to6("200"), "0"], "0", user.address, ethers.constants.MaxUint256);
        await syncPump(this.well);
        await beanstalk.connect(user).deposit(this.unripeLP.address, to6("3"), EXTERNAL);
        this.stem = await beanstalk.stemTipForToken(this.unripeLP.address);
        // call sunrise twice to finish germination.
        await endGermination();
        this.quote = await beanstalk.getAmountOut(UNRIPE_LP, UNRIPE_BEAN, to6("3"));
        this.result = await beanstalk
          .connect(user)
          .convert(
            ConvertEncoder.convertUnripeLPToBeans(to6("3"), toBN("0")),
            [this.stem],
            [to6("1000")]
          );
      });

      it("properly updates total values", async function () {
        // 3 urLP is 3 LP of underlying, removed as 189.746632 Beans. The urBEAN minted is
        // backed by exactly those Beans, at the current Bean backing per urBEAN.
        expect(await beanstalk.getTotalDeposited(this.unripeBean.address)).to.eq("1897466320");
        // The new Deposit's BDV (189.746632) is below the old one, so the old one is kept.
        expect(await beanstalk.bdv(this.unripeBean.address, "1897466320")).to.eq("189746632");
        expect(await beanstalk.getGerminatingTotalDeposited(this.unripeBean.address)).to.eq("0");

        expect(await beanstalk.getTotalDepositedBdv(this.unripeBean.address)).to.eq("189755584");
        expect(await beanstalk.getGerminatingTotalDepositedBdv(this.unripeBean.address)).to.eq("0");
        expect(await beanstalk.getTotalDeposited(this.unripeLP.address)).to.eq(to6("0"));
        expect(await beanstalk.getGerminatingTotalDeposited(this.unripeLP.address)).to.eq(to6("0"));

        expect(await beanstalk.getTotalDepositedBdv(this.unripeLP.address)).to.eq(to6("0"));
        expect(await beanstalk.getGerminatingTotalDepositedBdv(this.unripeLP.address)).to.eq(
          to6("0")
        );

        // 379 comes from grown stalk. (189755584/1e6 * 2)
        expect(await beanstalk.totalStalk()).to.eq(toStalk("189.7555840379511168"));
        expect(await beanstalk.getTotalGerminatingStalk()).to.eq(0);
      });

      it("mints the quoted amount", async function () {
        expect(this.quote).to.eq("1897466320");
        await expect(this.result)
          .to.emit(beanstalk, "AddDeposit")
          .withArgs(user.address, this.unripeBean.address, this.stem, this.quote, "189755584");
      });

      it("properly updates user values", async function () {
        expect(await beanstalk.balanceOfStalk(user.address)).to.eq(toStalk("189.7555840379511168"));
        expect(await beanstalk.balanceOfGerminatingStalk(user.address)).to.eq(0);
      });
    });
  });

  // An Unripe Well convert must get at least 99% of the fair value of what it trades at three
  // prices: the Barn Raise Well's own, its Pump's capped reserves and its Pump's average of
  // them. The Pump's prices cannot be moved in the same block, so a price moved against the
  // convert first is refused, wherever the Well is left. Nothing closes converts for a time: a
  // trade in the convert's favour, or one that leaves the price alone, changes nothing. (The
  // Convert Capacity check still applies as well, and refuses a convert in a direction that
  // only the current reserves, and not the capped reserves, are off peg.)
  describe("Priced against the Pump", function () {
    const belowFairValue = "Convert: Unripe convert below fair value";
    const againstCapped = "Convert: Unripe convert against capped deltaB";
    const pump = () => ethers.getContractAt("MockPump", BEANSTALK_PUMP);
    // `reserves` with the Bean reserve scaled by `percent`.
    const withBeans = (reserves, percent) => [reserves[0].mul(percent).div(100), reserves[1]];

    describe("convert lp to beans", function () {
      beforeEach(async function () {
        await beanstalk.connect(user).deposit(this.unripeLP.address, to6("3"), EXTERNAL);
        this.stem = await beanstalk.stemTipForToken(this.unripeLP.address);
        await endGermination();
        this.convert = (amount = to6("1")) =>
          beanstalk
            .connect(user)
            .convert(ConvertEncoder.convertUnripeLPToBeans(amount, "0"), [this.stem], [amount]);
        // 6% more Beans in the Well puts it about 6% below peg. The Pump has seen it.
        this.belowPeg = async () => {
          await this.well
            .connect(user2)
            .addLiquidity([to6("60000"), "0"], "0", user2.address, ethers.constants.MaxUint256);
          await syncPump(this.well);
        };
      });

      it("reverts when only the current reserves are below peg", async function () {
        // The Pump has already been updated in this block and still reports reserves at peg.
        await freezePump();
        await this.well
          .connect(user)
          .addLiquidity([to6("200"), "0"], "0", user.address, ethers.constants.MaxUint256);
        expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.eq("0");
        await expect(this.convert()).to.be.revertedWith(againstCapped);
      });

      it("converts straight after a trade that makes Beans cheaper", async function () {
        await this.belowPeg();
        const before = await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN);
        expect(before).to.be.gt("0");
        // The Pump still reports the reserves from before this sale.
        await this.well
          .connect(user)
          .addLiquidity([to6("5000"), "0"], "0", user.address, ethers.constants.MaxUint256);
        expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.be.gte(before);
        await this.convert();
        expect((await beanstalk.getDeposit(user.address, UNRIPE_LP, this.stem))[0]).to.eq(to6("2"));
      });

      it("converts straight after a trade that leaves the price alone", async function () {
        await this.belowPeg();
        await this.well
          .connect(user)
          .addLiquidity([to6("1"), "0"], "0", user.address, ethers.constants.MaxUint256);
        await this.well.connect(user).sync(user.address, "0");
        expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.be.gt("0");
        await this.convert();
        // And again, straight after the first.
        await this.convert();
        expect((await beanstalk.getDeposit(user.address, UNRIPE_LP, this.stem))[0]).to.eq(to6("1"));
      });

      it("reverts after a trade that makes Beans dearer, until the Pump has seen it", async function () {
        await this.belowPeg();
        // Take 3% of the Beans out: about 3% dearer, and still below peg. A small convert
        // would then get about 1.5% less than fair value at the Pump's prices.
        await this.well
          .connect(user2)
          .removeLiquidityImbalanced(
            ethers.constants.MaxUint256,
            [to6("31800"), "0"],
            user2.address,
            ethers.constants.MaxUint256
          );
        expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.eq("0");
        await expect(this.convert()).to.be.revertedWith(belowFairValue);
        expect((await beanstalk.getDeposit(user.address, UNRIPE_LP, this.stem))[0]).to.eq(to6("3"));
        await syncPump(this.well);
        expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.be.gt("0");
        await this.convert();
      });

      it("reverts when the price is moved against it and back past the capped reserves", async function () {
        await this.belowPeg();
        await freezePump();
        // Dearer by about 3%, then a small sale that leaves it about 2.5% dearer.
        await this.well
          .connect(user2)
          .removeLiquidityImbalanced(
            ethers.constants.MaxUint256,
            [to6("31800"), "0"],
            user2.address,
            ethers.constants.MaxUint256
          );
        await this.well
          .connect(user)
          .addLiquidity([to6("5300"), "0"], "0", user.address, ethers.constants.MaxUint256);
        expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.eq("0");
        await expect(this.convert()).to.be.revertedWith(belowFairValue);
      });

      it("is held to each of the Pump's two prices", async function () {
        await this.belowPeg();
        const reserves = await this.well.getReserves();
        const mockPump = await pump();
        // Beans 3% cheaper at the capped reserves than in the Well.
        await mockPump.setCappedReserves(this.well.address, withBeans(reserves, 103));
        expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.eq("0");
        await expect(this.convert()).to.be.revertedWith(belowFairValue);
        // The same at the average only.
        await mockPump.setCappedReserves(this.well.address, reserves);
        await mockPump.setInstantaneousReserves(this.well.address, withBeans(reserves, 103));
        expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.eq("0");
        await expect(this.convert()).to.be.revertedWith(belowFairValue);
        // Beans dearer at both than in the Well: the convert buys below the Pump's prices.
        await mockPump.setCappedReserves(this.well.address, withBeans(reserves, 99));
        await mockPump.setInstantaneousReserves(this.well.address, withBeans(reserves, 98));
        expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.be.gt("0");
        await this.convert();
      });

      it("depends only on the ratio of the Pump's reserves", async function () {
        await this.belowPeg();
        const reserves = await this.well.getReserves();
        const mockPump = await pump();
        const before = await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN);
        // A Pump still following a change in LP supply reports reserves of another size.
        await mockPump.setInstantaneousReserves(this.well.address, [
          reserves[0].mul(7).div(10),
          reserves[1].mul(7).div(10)
        ]);
        expect(await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN)).to.be.closeTo(before, 10);
        await this.convert();
      });
    });

    describe("convert beans to lp", function () {
      beforeEach(async function () {
        await beanstalk.connect(user).deposit(this.unripeBean.address, to6("2000"), EXTERNAL);
        this.stem = await beanstalk.stemTipForToken(this.unripeBean.address);
        await endGermination();
        this.convert = () =>
          beanstalk
            .connect(user)
            .convert(
              ConvertEncoder.convertUnripeBeansToLP(to6("1000"), "0"),
              [this.stem],
              [to6("2000")]
            );
        // 6% more WETH in the Well puts it about 6% above peg. The Pump has seen it.
        this.abovePeg = async () => {
          await this.well
            .connect(user2)
            .addLiquidity(["0", to18("60")], "0", user2.address, ethers.constants.MaxUint256);
          await syncPump(this.well);
        };
      });

      it("reverts when only the current reserves are above peg", async function () {
        await freezePump();
        await this.well
          .connect(user)
          .addLiquidity([to6("0"), to18("0.2")], "0", user.address, ethers.constants.MaxUint256);
        expect(await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP)).to.eq("0");
        await expect(this.convert()).to.be.revertedWith(againstCapped);
      });

      it("converts straight after a trade that makes Beans dearer", async function () {
        await this.abovePeg();
        await this.well
          .connect(user)
          .addLiquidity(["0", to18("5")], "0", user.address, ethers.constants.MaxUint256);
        expect(await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP)).to.be.gt("0");
        await this.convert();
        expect((await beanstalk.getDeposit(user.address, UNRIPE_BEAN, this.stem))[0]).to.eq(
          to6("1000")
        );
      });

      it("reverts after a trade that makes Beans cheaper, until the Pump has seen it", async function () {
        await this.abovePeg();
        // Add 3% to the Beans: about 3% cheaper, and still above peg. A small convert would
        // then get about 1.5% less than fair value at the Pump's prices.
        await this.well
          .connect(user2)
          .addLiquidity([to6("30000"), "0"], "0", user2.address, ethers.constants.MaxUint256);
        expect(await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP)).to.eq("0");
        await expect(this.convert()).to.be.revertedWith(belowFairValue);
        expect((await beanstalk.getDeposit(user.address, UNRIPE_BEAN, this.stem))[0]).to.eq(
          to6("2000")
        );
        await syncPump(this.well);
        expect(await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP)).to.be.gt("0");
        await this.convert();
      });

      it("is held to each of the Pump's two prices", async function () {
        await this.abovePeg();
        const reserves = await this.well.getReserves();
        const mockPump = await pump();
        // Beans 3% dearer at the capped reserves than in the Well.
        await mockPump.setCappedReserves(this.well.address, withBeans(reserves, 97));
        expect(await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP)).to.eq("0");
        await expect(this.convert()).to.be.revertedWith(belowFairValue);
        // The same at the average only.
        await mockPump.setCappedReserves(this.well.address, reserves);
        await mockPump.setInstantaneousReserves(this.well.address, withBeans(reserves, 97));
        expect(await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP)).to.eq("0");
        await expect(this.convert()).to.be.revertedWith(belowFairValue);
        // Beans cheaper at both than in the Well: the convert sells above the Pump's prices.
        await mockPump.setCappedReserves(this.well.address, withBeans(reserves, 101));
        await mockPump.setInstantaneousReserves(this.well.address, withBeans(reserves, 102));
        expect(await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP)).to.be.gt("0");
        await this.convert();
      });
    });
  });

  // A convert trades the Unripe token's underlying through the Barn Raise Well, and what it
  // loses to slippage stays in the Well for whoever trades the price back, the converter
  // included. So each convert must get at least 99% of the fair value of what it puts in, at
  // the Well's marginal rate before the convert, and the getters return the most that does.
  describe("Fair value", function () {
    const belowFairValue = "Convert: Unripe convert below fair value";

    describe("convert lp to beans", function () {
      beforeEach(async function () {
        // Far below peg: converting to peg would remove about 9% of the Well's LP.
        await this.well
          .connect(user2)
          .addLiquidity([to6("200000"), "0"], "0", user2.address, ethers.constants.MaxUint256);
        await syncPump(this.well);
        await beanstalk.connect(user).deposit(UNRIPE_LP, to6("3000"), EXTERNAL);
        this.stem = await beanstalk.stemTipForToken(UNRIPE_LP);
        await endGermination();
        this.maxIn = await beanstalk.getMaxAmountIn(UNRIPE_LP, UNRIPE_BEAN);
        this.convert = (amount) =>
          beanstalk
            .connect(user)
            .convert(ConvertEncoder.convertUnripeLPToBeans(amount, "0"), [this.stem], [amount]);
      });

      it("stops the getter at about 2% of the Well's LP", async function () {
        // Removing a share x of the LP as Beans loses about x / 2 of its value.
        const lpIn = await beanstalk.getUnderlying(UNRIPE_LP, this.maxIn);
        const lpSupply = await this.wellToken.totalSupply();
        expect(lpIn.mul("10000").div(lpSupply)).to.be.within(195, 200);
      });

      it("converts the most the getter allows", async function () {
        await this.convert(this.maxIn);
        expect((await beanstalk.getDeposit(user.address, UNRIPE_LP, this.stem))[0]).to.eq(
          to6("3000").sub(this.maxIn)
        );
      });

      it("refuses 5% more", async function () {
        await expect(this.convert(this.maxIn.mul("105").div("100"))).to.be.revertedWith(
          belowFairValue
        );
      });
    });

    describe("convert beans to lp", function () {
      beforeEach(async function () {
        // More urBEAN, at the same 0.1 Beans of underlying each, so that the bound is reached
        // before the Deposit runs out.
        await this.unripeBean.mint(user.address, to6("1000000"));
        await mockBeanstalk.connect(user).addUnderlying(UNRIPE_BEAN, to6("100000"));
        // Far above peg: converting to peg would add 20% to the Well's Beans.
        await this.well
          .connect(user2)
          .addLiquidity([to6("0"), to18("200")], "0", user2.address, ethers.constants.MaxUint256);
        await syncPump(this.well);
        await beanstalk.connect(user).deposit(UNRIPE_BEAN, to6("600000"), EXTERNAL);
        this.stem = await beanstalk.stemTipForToken(UNRIPE_BEAN);
        await endGermination();
        this.maxIn = await beanstalk.getMaxAmountIn(UNRIPE_BEAN, UNRIPE_LP);
        this.convert = (amount) =>
          beanstalk
            .connect(user)
            .convert(ConvertEncoder.convertUnripeBeansToLP(amount, "0"), [this.stem], [amount]);
      });

      it("stops the getter at about 4% of the Well's Beans", async function () {
        // Adding a share x of the Bean reserve one-sided loses about x / 4 of its value
        // (exactly 1 - 2(sqrt(1 + x) - 1) / x, which is 1% at x = 4.08%).
        const beansIn = await beanstalk.getUnderlying(UNRIPE_BEAN, this.maxIn);
        const beanReserve = (await this.well.getReserves())[0];
        expect(beansIn.mul("10000").div(beanReserve)).to.be.within(400, 410);
      });

      it("converts the most the getter allows", async function () {
        await this.convert(this.maxIn);
        expect((await beanstalk.getDeposit(user.address, UNRIPE_BEAN, this.stem))[0]).to.eq(
          to6("600000").sub(this.maxIn)
        );
      });

      it("refuses 5% more", async function () {
        await expect(this.convert(this.maxIn.mul("105").div("100"))).to.be.revertedWith(
          belowFairValue
        );
      });
    });
  });

  // Unripe to Ripe test
  // An Unripe Well convert must not change the backing per token of either Unripe token, so
  // that holders who do not convert lose nothing to those who do. `percentBeansRecapped` and
  // `percentLPRecapped` are deliberately set both ways round: the earlier pricing scaled the
  // output by their ratio and diluted whichever token was minted.
  describe("Backing per token", function () {
    const backing = async () => {
      const out = {};
      for (const token of [UNRIPE_BEAN, UNRIPE_LP]) {
        const unripe = await ethers.getContractAt("MockToken", token);
        out[token] = {
          underlying: await beanstalk.getTotalUnderlying(token),
          supply: await unripe.totalSupply()
        };
      }
      return out;
    };

    // Backing per token after is at least before, and at most `converts` units of Unripe more
    // (each convert rounds its burn up and its mint down by under one unit).
    const expectBackingKept = (before, after, converts = 1) => {
      for (const token of [UNRIPE_BEAN, UNRIPE_LP]) {
        const b = before[token];
        const a = after[token];
        const lhs = a.underlying.mul(b.supply);
        const rhs = b.underlying.mul(a.supply);
        expect(lhs, `${token} backing per token fell`).to.be.gte(rhs);
        expect(lhs.sub(rhs), `${token} backing per token rose by more than rounding`).to.be.lte(
          b.underlying.mul(converts)
        );
      }
    };

    // Converts the whole of the user's `token` Deposit, or as much as the Well allows, and
    // returns the Deposit created.
    const convertAll = async function (ctx, from, to) {
      const deposit = ctx.deposits[from];
      const maxIn = await beanstalk.getMaxAmountIn(from, to);
      const amount = deposit.amount.lt(maxIn) ? deposit.amount : maxIn;
      expect(amount, "nothing to convert").to.be.gt(0);
      const quote = await beanstalk.getAmountOut(from, to, amount);
      const data =
        from == UNRIPE_LP
          ? ConvertEncoder.convertUnripeLPToBeans(amount, quote)
          : ConvertEncoder.convertUnripeBeansToLP(amount, quote);
      const receipt = await (
        await beanstalk.connect(user).convert(data, [deposit.stem], [amount])
      ).wait();
      const added = receipt.logs
        .map((log) => {
          try {
            return beanstalk.interface.parseLog(log);
          } catch (e) {
            return undefined;
          }
        })
        .find((e) => e && e.name == "AddDeposit");
      expect(added.args.amount).to.eq(quote);
      deposit.amount = deposit.amount.sub(amount);
      // Deposits with the same stem merge, so track the total in each stem.
      const into = ctx.deposits[to];
      if (into && into.stem.eq(added.args.stem)) into.amount = into.amount.add(added.args.amount);
      else ctx.deposits[to] = { stem: added.args.stem, amount: added.args.amount };
      // A Deposit whose BDV rose may be germinating, and germinating Deposits cannot be
      // converted.
      await endGermination();
    };

    for (const [name, recapitalized] of [
      ["Unripe LP recapitalized more than Unripe Beans", to6("500")],
      ["Unripe LP recapitalized less than Unripe Beans", to6("5")]
    ]) {
      describe(name, function () {
        beforeEach(async function () {
          await mockBeanstalk.setPenaltyParams(recapitalized, 0);
          const pctBean = await beanstalk.getRecapFundedPercent(UNRIPE_BEAN);
          const pctLP = await beanstalk.getRecapFundedPercent(UNRIPE_LP);
          if (recapitalized.eq(to6("500"))) expect(pctLP).to.be.gt(pctBean);
          else expect(pctLP).to.be.lt(pctBean);

          await beanstalk.connect(user).deposit(UNRIPE_LP, to6("3"), EXTERNAL);
          await beanstalk.connect(user).deposit(UNRIPE_BEAN, to6("2000"), EXTERNAL);
          this.deposits = {
            [UNRIPE_LP]: { stem: await beanstalk.stemTipForToken(UNRIPE_LP), amount: to6("3") },
            [UNRIPE_BEAN]: {
              stem: await beanstalk.stemTipForToken(UNRIPE_BEAN),
              amount: to6("2000")
            }
          };
          await endGermination();
        });

        it("Unripe LP to Unripe Beans keeps backing per token", async function () {
          await this.well
            .connect(user2)
            .addLiquidity([to6("200"), "0"], "0", user2.address, ethers.constants.MaxUint256);
          await syncPump(this.well);
          const before = await backing();
          await convertAll(this, UNRIPE_LP, UNRIPE_BEAN);
          expectBackingKept(before, await backing());
        });

        it("Unripe Beans to Unripe LP keeps backing per token", async function () {
          await this.well
            .connect(user2)
            .addLiquidity([to6("0"), to18("0.2")], "0", user2.address, ethers.constants.MaxUint256);
          await syncPump(this.well);
          const before = await backing();
          await convertAll(this, UNRIPE_BEAN, UNRIPE_LP);
          expectBackingKept(before, await backing());
        });

        it("repeated converts and sales over many blocks keep backing per token", async function () {
          const start = await backing();
          for (let i = 0; i < 4; i++) {
            // The capacity that the last converts used returns with time. Within 4 hours, as this Well
            // Function (Basin 1.0) has no price.
            await network.provider.send("evm_increaseTime", [4 * 3600]);
            await network.provider.send("evm_mine");
            await setEthUsdChainlinkPrice("1000");
            // Bean sold into the Well, below peg: convert Unripe LP to Unripe Beans.
            await this.well
              .connect(user2)
              .addLiquidity([to6("200"), "0"], "0", user2.address, ethers.constants.MaxUint256);
            await syncPump(this.well);
            let before = await backing();
            await convertAll(this, UNRIPE_LP, UNRIPE_BEAN);
            expectBackingKept(before, await backing());

            // Sell more Beans into the Well after the convert, as in the reported route.
            await this.well
              .connect(user2)
              .addLiquidity([to6("50"), "0"], "0", user2.address, ethers.constants.MaxUint256);

            // Then above peg: convert Unripe Beans back to Unripe LP.
            await this.well
              .connect(user2)
              .addLiquidity(
                [to6("0"), to18("0.3")],
                "0",
                user2.address,
                ethers.constants.MaxUint256
              );
            await syncPump(this.well);
            before = await backing();
            await convertAll(this, UNRIPE_BEAN, UNRIPE_LP);
            expectBackingKept(before, await backing());
          }
          // The per-convert checks above are exact; across all 8 the rounding adds up.
          expectBackingKept(start, await backing(), 8);
        });
      });
    }
  });

  describe("convert unripe beans to beans", async function () {
    beforeEach(async function () {
      // GO TO SEASON 10
      await mockBeanstalk.teleportSunrise(10);
      mockBeanstalk.deployStemsUpgrade();
    });

    describe("basic urBEAN-->BEAN convert", function () {
      // PERFORM A DEPOSIT AND A CONVERT BEFORE EVERY TEST
      beforeEach(async function () {
        // user deposits 200 UrBEAN to the silo from external account
        await beanstalk.connect(user).deposit(this.unripeBean.address, to6("200"), EXTERNAL);
        // GO FORWARD 3 SEASONs AND DONT DISTRIBUTE ANY REWARDS TO SILO
        // season 11
        await endGermination();
        await mockBeanstalk.siloSunrise(0);
        // SET FERT PARAMS
        await mockBeanstalk.connect(owner).setPenaltyParams(to6("100"), to6("100"));
        // INTERACTING WITH THE CONVERT FACET CONVERT(bytes calldata convertData, int96[] memory stems,uint256[] memory amounts) FUNCTION
        this.result = await beanstalk
          .connect(user)
          .convert(
            ConvertEncoder.convertUnripeToRipe(to6("100"), this.unripeBean.address),
            ["0"],
            [to6("100")]
          );
      });

      // CHECK TO SEE THAT RECAP AND PENALTY VALUES ARE UPDATED AFTER THE CONVERT
      it("getters", async function () {
        expect(await mockBeanstalk.getRecapPaidPercent()).to.be.equal(to6("0.01"));
        expect(await mockBeanstalk.getUnderlyingPerUnripeToken(UNRIPE_BEAN)).to.be.equal("100949");
        expect(await mockBeanstalk.getPenalty(UNRIPE_BEAN)).to.be.equal(to6("0.006019"));
        expect(await mockBeanstalk.getTotalUnderlying(UNRIPE_BEAN)).to.be.equal(to6("999.403698"));
        expect(await mockBeanstalk.isUnripe(UNRIPE_BEAN)).to.be.equal(true);
        // same fert , less supply --> penalty goes down
        expect(await mockBeanstalk.getPenalizedUnderlying(UNRIPE_BEAN, to6("1"))).to.be.equal(
          to6("0.006019")
        );
        expect(await mockBeanstalk.getUnderlying(UNRIPE_BEAN, to6("1"))).to.be.equal(
          to6("0.100949")
        );
      });

      // TOTALS
      it("properly updates total values", async function () {
        // UNRIPE BEAN DEPOSIT TEST
        expect(await beanstalk.getTotalDeposited(this.unripeBean.address)).to.eq(to6("100"));
        // RIPE BEAN CONVERTED TEST
        expect(await beanstalk.getTotalDeposited(bean.address)).to.eq(to6("0.596302"));
        // TOTAL STALK TEST
        // 0.004 * 3 seasons = 0.012
        expect(await beanstalk.totalStalk()).to.eq(toStalk("20.012"));
        // VERIFY urBEANS ARE BURNED
        expect(await this.unripeBean.totalSupply()).to.be.equal(to6("9900"));
      });

      // USER VALUES TEST
      it("properly updates user values", async function () {
        // USER STALK TEST
        // 1 urBEAN yields 2/10000 grown stalk every season witch is claimable with mow()
        // after every silo interaction(here --> convert).
        // Since we go forward 3 seasons after the deposit, the user should now have 1200/10000 grown stalk
        // not affected by the unripe --> ripe convert
        expect(await beanstalk.balanceOfStalk(user.address)).to.eq(toStalk("20.012"));
      });

      // USER DEPOSITS TEST
      it("properly updates user deposits", async function () {
        expect((await beanstalk.getDeposit(user.address, this.unripeBean.address, 0))[0]).to.eq(
          to6("100")
        );
        expect((await beanstalk.getDeposit(user.address, bean.address, 0))[0]).to.eq(
          to6("0.596302")
        );
      });

      // EVENTS TEST
      it("emits events", async function () {
        await expect(this.result)
          .to.emit(beanstalk, "RemoveDeposits")
          .withArgs(user.address, this.unripeBean.address, [0], [to6("100")], to6("100"), [
            to6("10")
          ]);
        await expect(this.result)
          .to.emit(beanstalk, "AddDeposit")
          .withArgs(user.address, bean.address, 0, to6("0.596302"), to6("10"));
        await expect(this.result)
          .to.emit(beanstalk, "Convert")
          .withArgs(
            user.address,
            this.unripeBean.address,
            bean.address,
            to6("100"),
            to6("0.596302")
          );
      });
    });
  });
});
