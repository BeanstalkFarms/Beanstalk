const { expect } = require("chai");
const { deploy } = require("../../scripts/deploy.js");
const { readPrune, toBN } = require("../../utils");
const { EXTERNAL } = require("./utils/balances.js");
const {
  BEAN,
  UNRIPE_LP,
  UNRIPE_BEAN,
  BEAN_WSTETH_WELL,
  ZERO_BYTES,
  WSTETH
} = require("./utils/constants");
const { to18, to6, toStalk } = require("./utils/helpers.js");
const { takeSnapshot, revertToSnapshot } = require("./utils/snapshot");
const {
  impersonateMockWell,
  impersonateBeanWstethWell,
  deployMockWell,
  deployMockWellWithMockPump
} = require("../../utils/well.js");
const { getAllBeanstalkContracts } = require("../../utils/contracts");

let user, user2, owner;

const ENROOT_FIX_SEASON = 12793;

let pru;

function pruneToSeeds(value, seeds = 2) {
  return prune(value).mul(seeds);
}

function pruneToStalk(value) {
  return prune(value).mul(toBN("10000"));
}

function prune(value) {
  return toBN(value).mul(toBN(pru)).div(to18("1"));
}

describe("Silo Enroot", function () {
  before(async function () {
    pru = await readPrune();
    [owner, user, user2] = await ethers.getSigners();

    // Setup mock facets for manipulating Beanstalk's state during tests
    const contracts = await deploy((verbose = false), (mock = true), (reset = true));
    ownerAddress = contracts.account;
    this.diamond = contracts.beanstalkDiamond;
    // `beanstalk` contains all functions that the regular beanstalk has.
    // `mockBeanstalk` has functions that are only available in the mockFacets.
    [beanstalk, mockBeanstalk] = await getAllBeanstalkContracts(this.diamond.address);

    await mockBeanstalk.teleportSunrise(ENROOT_FIX_SEASON);

    const SiloToken = await ethers.getContractFactory("MockToken");
    this.siloToken = await SiloToken.deploy("Silo", "SILO");
    await this.siloToken.deployed();
    await this.siloToken.connect(user).approve(beanstalk.address, "100000000000");
    await this.siloToken.connect(user2).approve(beanstalk.address, "100000000000");
    await this.siloToken.mint(user.address, "10000");
    await this.siloToken.mint(user2.address, "10000");
    await mockBeanstalk.mockWhitelistToken(
      this.siloToken.address,
      mockBeanstalk.interface.getSighash("mockBDV(uint256 amount)"),
      "10000000000",
      "1"
    );

    this.beanWstethWell = await ethers.getContractAt("MockToken", BEAN_WSTETH_WELL);

    // Needed to appease invariants when underlying asset of urBean != Bean.
    await mockBeanstalk.removeWhitelistStatus(BEAN);

    await mockBeanstalk.teleportSunrise(ENROOT_FIX_SEASON);
    [this.well, this.wellfunction, this.pump] = await deployMockWellWithMockPump(
      BEAN_WSTETH_WELL,
      WSTETH
    );

    await this.siloToken.connect(owner).approve(beanstalk.address, to18("10000"));
    await this.siloToken.mint(ownerAddress, to18("10000"));

    this.unripeBeans = await ethers.getContractAt("MockToken", UNRIPE_BEAN);
    await this.unripeBeans.connect(user).mint(user.address, to6("10000"));
    await this.unripeBeans.connect(user).approve(beanstalk.address, to18("10000"));
    await mockBeanstalk.addUnripeToken(UNRIPE_BEAN, this.siloToken.address, ZERO_BYTES);
    await mockBeanstalk
      .connect(owner)
      .addUnderlying(UNRIPE_BEAN, to6("10000").mul(toBN(pru)).div(to18("1")));

    this.unripeLP = await ethers.getContractAt("MockToken", UNRIPE_LP);
    await this.unripeLP.connect(user).mint(user.address, to6("10000"));
    await this.unripeLP.connect(user).approve(beanstalk.address, to18("10000"));
    await mockBeanstalk.addUnripeToken(UNRIPE_LP, this.siloToken.address, ZERO_BYTES);
    await mockBeanstalk.connect(owner).addUnderlying(UNRIPE_LP, toBN(pru).mul(toBN("10000")));
  });

  beforeEach(async function () {
    snapshotId = await takeSnapshot();
  });

  afterEach(async function () {
    await revertToSnapshot(snapshotId);
  });

  describe("Update Unripe Deposit", async function () {
    it("enrootDeposit fails if not unripe token", async function () {
      await expect(beanstalk.connect(user).enrootDeposit(BEAN, "1", "1")).to.be.revertedWith(
        "Silo: token not unripe"
      );
    });

    it("enrootDeposits fails if not unripe token", async function () {
      await expect(beanstalk.connect(user).enrootDeposits(BEAN, ["1"], ["1"])).to.be.revertedWith(
        "Silo: token not unripe"
      );
    });

    describe("batch validation", async function () {
      beforeEach(async function () {
        await mockBeanstalk.deployStemsUpgrade();
        await mockBeanstalk
          .connect(owner)
          .addUnderlying(UNRIPE_BEAN, to6("5000").sub(to6("10000").mul(toBN(pru)).div(to18("1"))));

        // Two Seasons of grown Stalk below the germinating stem, so neither Deposit is germinating.
        this.stem0 = "-6000000";
        this.stem1 = "-4000000";
        await mockBeanstalk
          .connect(user)
          .depositAtStemAndBdv(UNRIPE_BEAN, to6("5"), this.stem0, "927823", 0);
        await mockBeanstalk
          .connect(user)
          .depositAtStemAndBdv(UNRIPE_BEAN, to6("5"), this.stem1, "927823", 0);

        await mockBeanstalk.setStalkAndRoots(
          user.address,
          "18558315646000000",
          "18558315646000000000000000000"
        );
      });

      it("rejects mismatched stems and amounts", async function () {
        await expect(
          beanstalk
            .connect(user)
            .enrootDeposits(UNRIPE_BEAN, [this.stem0, this.stem1], [to6("5")])
        ).to.be.revertedWith("Silo: Crates, amounts are diff lengths.");
      });

      it("rejects a zero-amount row", async function () {
        await expect(
          beanstalk
            .connect(user)
            .enrootDeposits(UNRIPE_BEAN, [this.stem0, this.stem1], [to6("5"), 0])
        ).to.be.revertedWith("Silo: Enroot amount is zero.");
      });

      it("rejects a zero-amount row before later row validation", async function () {
        await expect(
          beanstalk
            .connect(user)
            .enrootDeposits(
              UNRIPE_BEAN,
              [this.stem0, this.stem0, "-1000000"],
              [1, to6("5").sub(1), 0]
            )
        ).to.be.revertedWith("Silo: Enroot amount is zero.");
      });

      it("rejects a phantom row without a positive deposit", async function () {
        const phantomStem = "-1000000";
        await mockBeanstalk
          .connect(user)
          .depositAtStemAndBdv(UNRIPE_BEAN, 0, phantomStem, 1, 0);

        await expect(
          beanstalk.connect(user).enrootDeposits(UNRIPE_BEAN, [phantomStem], [1])
        ).to.be.revertedWith("Silo: Enroot deposit does not exist.");
      });

      it("rejects duplicate stems", async function () {
        await expect(
          beanstalk
            .connect(user)
            .enrootDeposits(UNRIPE_BEAN, [this.stem0, this.stem0], [to6("2"), to6("2")])
        ).to.be.revertedWith("Silo: Enroot duplicate stem.");
      });

      it("rejects a stem above the stem tip", async function () {
        const stemTip = await beanstalk.stemTipForToken(UNRIPE_BEAN);
        const futureStem = stemTip.add(1);
        await mockBeanstalk
          .connect(user)
          .depositAtStemAndBdv(UNRIPE_BEAN, to6("1"), futureStem, "185564", 0);

        await expect(
          beanstalk.connect(user).enrootDeposits(UNRIPE_BEAN, [futureStem], [to6("1")])
        ).to.be.revertedWith("Silo: Enroot stem exceeds tip.");
      });

      it("enroots valid unique positive rows", async function () {
        await expect(
          beanstalk
            .connect(user)
            .enrootDeposits(
              UNRIPE_BEAN,
              [this.stem0, this.stem1],
              [to6("5"), to6("5")]
            )
        ).to.not.be.reverted;

        expect((await beanstalk.getDeposit(user.address, UNRIPE_BEAN, this.stem0))[0]).to.eq(
          to6("5")
        );
        expect((await beanstalk.getDeposit(user.address, UNRIPE_BEAN, this.stem1))[0]).to.eq(
          to6("5")
        );
      });
    });

    describe("1 deposit, some", async function () {
      beforeEach(async function () {
        await mockBeanstalk.deployStemsUpgrade();
        await mockBeanstalk.connect(owner).addUnderlying(UNRIPE_BEAN, to6("1000"));

        // deposit amount at a non-germinating stem, at bdv of "1855646". This is the bdv from previous mock tests.
        const stem = "-4000000";
        await mockBeanstalk
          .connect(user)
          .depositAtStemAndBdv(UNRIPE_BEAN, to6("10"), stem, "1855646", 0);
        this.result = await beanstalk.connect(user).enrootDeposit(UNRIPE_BEAN, stem, to6("5"));
      });

      it("properly updates the total balances", async function () {
        expect(await beanstalk.getTotalDeposited(UNRIPE_BEAN)).to.eq(to6("10"));
        expect(await beanstalk.getTotalDepositedBdv(UNRIPE_BEAN)).to.eq(
          pruneToStalk(to6("10")).add(toStalk("0.0000005")).div("10000")
        );
        expect(await beanstalk.totalStalk()).to.eq(toStalk("2.355846"));
      });

      it("properly updates the user balance", async function () {
        expect(await beanstalk.totalStalk()).to.eq(toStalk("2.355846"));
        expect(await beanstalk.balanceOfGerminatingStalk(user.address)).to.eq("0");
      });

      it("properly removes the crate", async function () {
        let dep = await beanstalk.getDeposit(user.address, UNRIPE_BEAN, "-4000000");

        expect(dep[0]).to.equal(to6("10"));
        expect(dep[1]).to.equal(prune(to6("10")).add(to6("0.5")));
      });

      it("emits Remove and Add Deposit event", async function () {
        await expect(this.result)
          .to.emit(beanstalk, "RemoveDeposit")
          .withArgs(user.address, UNRIPE_BEAN, "-4000000", to6("5"), "927823");
        await expect(this.result)
          .to.emit(beanstalk, "AddDeposit")
          .withArgs(
            user.address,
            UNRIPE_BEAN,
            "-4000000",
            to6("5"),
            prune(to6("5")).add(to6("0.5"))
          );
      });
    });

    describe("1 deposit after 1 season, all", async function () {
      beforeEach(async function () {
        await mockBeanstalk.deployStemsUpgrade();
        await mockBeanstalk.siloSunrise(0);
        await mockBeanstalk
          .connect(owner)
          .addUnderlying(UNRIPE_BEAN, to6("5000").sub(to6("10000").mul(toBN(pru)).div(to18("1"))));

        // deposit amount at a non-germinating stem, at bdv of "1855646". This is the bdv from previous mock tests.
        const stem = "-4000000";
        await mockBeanstalk
          .connect(user)
          .depositAtStemAndBdv(UNRIPE_BEAN, to6("10"), stem, "1855646", 0);

        this.result = await beanstalk.connect(user).enrootDeposit(UNRIPE_BEAN, stem, to6("10"));
      });

      it("properly updates the total balances", async function () {
        expect(await beanstalk.getTotalDeposited(UNRIPE_BEAN)).to.eq(to6("10"));
        expect(await beanstalk.getGerminatingTotalDeposited(UNRIPE_BEAN)).to.eq("0");

        expect(await beanstalk.getTotalDepositedBdv(UNRIPE_BEAN)).to.eq(to6("5"));
        expect(await beanstalk.getGerminatingTotalDepositedBdv(UNRIPE_BEAN)).to.eq("0");

        expect(await beanstalk.totalStalk()).to.eq(toStalk("5.0022577416"));
      });

      it("properly updates the user balance", async function () {
        expect(await beanstalk.balanceOfStalk(user.address)).to.eq(toStalk("5.0022577416"));
      });

      it("properly removes the crate", async function () {
        let dep = await beanstalk.getDeposit(user.address, UNRIPE_BEAN, "-4000000");
        expect(dep[0]).to.equal(to6("10"));
        expect(dep[1]).to.equal(to6("5"));
      });

      it("emits Remove and Add Deposit event", async function () {
        await expect(this.result)
          .to.emit(beanstalk, "RemoveDeposit")
          .withArgs(user.address, UNRIPE_BEAN, "-4000000", to6("10"), "1855646");
        await expect(this.result)
          .to.emit(beanstalk, "AddDeposit")
          .withArgs(user.address, UNRIPE_BEAN, "-4000000", to6("10"), to6("5"));
      });
    });

    describe("2 deposit, all", async function () {
      beforeEach(async function () {
        await mockBeanstalk.deployStemsUpgrade();

        await mockBeanstalk
          .connect(owner)
          .addUnderlying(UNRIPE_BEAN, to6("5000").sub(to6("10000").mul(toBN(pru)).div(to18("1"))));

        stem0 = "-6000000";
        await mockBeanstalk
          .connect(user)
          .depositAtStemAndBdv(UNRIPE_BEAN, to6("5"), stem0, "927823", 0);

        stem1 = "-4000000";
        await mockBeanstalk
          .connect(user)
          .depositAtStemAndBdv(UNRIPE_BEAN, to6("5"), stem1, "927823", 0);

        await mockBeanstalk.setStalkAndRoots(
          user.address,
          "18558315646000000",
          "18558315646000000000000000000"
        );

        this.result = await beanstalk
          .connect(user)
          .enrootDeposits(UNRIPE_BEAN, [stem0, stem1], [to6("5"), to6("5")]);
      });

      it("properly updates the total balances", async function () {
        expect(await beanstalk.getTotalDeposited(UNRIPE_BEAN)).to.eq(to6("10"));
        expect(await beanstalk.getTotalDepositedBdv(UNRIPE_BEAN)).to.eq(to6("5"));
        expect(await beanstalk.totalStalk()).to.eq(toStalk("5.0017577416"));
      });

      it("properly updates the user balance", async function () {
        expect(await beanstalk.balanceOfStalk(user.address)).to.eq(toStalk("5.0017577416"));
      });

      it("properly removes the crate", async function () {
        const stem10 = "-6000000";
        let dep = await beanstalk.getDeposit(user.address, UNRIPE_BEAN, stem10);
        expect(dep[0]).to.equal(to6("5"));
        expect(dep[1]).to.equal(to6("2.5"));
      });

      it("emits Remove and Add Deposits event", async function () {
        const stem10 = "-6000000";
        const stem11 = "-4000000";
        await expect(this.result)
          .to.emit(beanstalk, "RemoveDeposits")
          .withArgs(user.address, UNRIPE_BEAN, [stem10, stem11], [to6("5"), to6("5")], to6("10"), [
            "927823",
            "927823"
          ]);
        await expect(this.result)
          .to.emit(beanstalk, "AddDeposit")
          .withArgs(user.address, UNRIPE_BEAN, stem10, to6("5"), to6("2.5"));
        await expect(this.result)
          .to.emit(beanstalk, "AddDeposit")
          .withArgs(user.address, UNRIPE_BEAN, stem11, to6("5"), to6("2.5"));
      });

      it("omits TransferBatch event", async function () {
        await expect(this.result).to.not.emit(beanstalk, "TransferBatch");
      });
    });

    describe("2 deposit, round", async function () {
      beforeEach(async function () {
        // Bypass fundsSafu invariant because this test handling of underlying tokens violates operating conditions.
        await this.beanWstethWell.mint(mockBeanstalk.address, to18("10000"));
        await mockBeanstalk.connect(owner).addUnderlying(UNRIPE_LP, "147796000000000");
        await mockBeanstalk.connect(owner).addUnripeToken(UNRIPE_LP, BEAN_WSTETH_WELL, ZERO_BYTES);
        await mockBeanstalk.lightSunrise();
        await mockBeanstalk.deployStemsUpgrade();
        stem0 = "-8000000";
        await mockBeanstalk
          .connect(user)
          .depositAtStemAndBdv(UNRIPE_LP, to6("10"), stem0, "1855646", 0);

        stem1 = "-4000000";
        await mockBeanstalk
          .connect(user)
          .depositAtStemAndBdv(UNRIPE_LP, to6("10"), stem1, "1855646", 0);
        await mockBeanstalk.setStalkAndRoots(
          user.address,
          "37120342584000000",
          "37120342584000000000000000000"
        );
        this.result = await beanstalk
          .connect(user)
          .enrootDeposits(UNRIPE_LP, [stem0, stem1], [to6("10"), to6("10")]);
      });

      it("properly updates the total balances", async function () {
        expect(await beanstalk.getTotalDeposited(UNRIPE_LP)).to.eq(to6("20"));
        expect(await beanstalk.totalStalk()).to.eq(toStalk("234.8621321528"));
      });

      it("properly updates the user balance", async function () {
        expect(await beanstalk.balanceOfStalk(user.address)).to.eq(toStalk("234.8621321528"));
      });

      it("properly updates the crate", async function () {
        const bdv = await beanstalk.bdv(UNRIPE_LP, to6("20"));
        const stem10 = "-8000000";
        let dep = await beanstalk.getDeposit(user.address, UNRIPE_LP, stem10);
        expect(dep[0]).to.equal(to6("10"));
        expect(dep[1]).to.equal(bdv.div("2"));
        const stem11 = "-4000000";
        dep = await beanstalk.getDeposit(user.address, UNRIPE_LP, stem11);
        expect(dep[0]).to.equal(to6("10"));
        expect(dep[1]).to.equal(bdv.sub("1").div("2").add("1"));
      });

      it("omits TransferBatch event", async function () {
        await expect(this.result).to.not.emit(beanstalk, "TransferBatch");
      });
    });

    describe("germinating Deposits", async function () {
      beforeEach(async function () {
        await mockBeanstalk.deployStemsUpgrade();
        await this.unripeBeans.connect(user2).mint(user2.address, to6("10"));
        await this.unripeBeans.connect(user2).approve(beanstalk.address, to18("10000"));

        // Real Deposits in the same Season, so both are tracked in the germinating totals.
        this.stem = await beanstalk.stemTipForToken(UNRIPE_BEAN);
        await beanstalk.connect(user).deposit(UNRIPE_BEAN, to6("10"), EXTERNAL);
        await beanstalk.connect(user2).deposit(UNRIPE_BEAN, to6("10"), EXTERNAL);
        this.ogBdv = (await beanstalk.getDeposit(user.address, UNRIPE_BEAN, this.stem))[1];

        // Raise the BDV of Unripe Bean while the Deposits are germinating.
        await mockBeanstalk.connect(owner).addUnderlying(UNRIPE_BEAN, to6("1000"));
        expect(await beanstalk.bdv(UNRIPE_BEAN, to6("10"))).to.be.gt(this.ogBdv);
      });

      it("enrootDeposit reverts while the Deposit is germinating", async function () {
        await expect(
          beanstalk.connect(user).enrootDeposit(UNRIPE_BEAN, this.stem, to6("10"))
        ).to.be.revertedWith("Silo: Enroot deposit is germinating.");
      });

      it("enrootDeposit still reverts after one Season", async function () {
        await mockBeanstalk.siloSunrise(0);
        await expect(
          beanstalk.connect(user).enrootDeposit(UNRIPE_BEAN, this.stem, to6("10"))
        ).to.be.revertedWith("Silo: Enroot deposit is germinating.");
      });

      it("enrootDeposits reverts if any Deposit is germinating", async function () {
        const oldStem = "-4000000";
        await mockBeanstalk
          .connect(user)
          .depositAtStemAndBdv(UNRIPE_BEAN, to6("5"), oldStem, "927823", 0);

        await expect(
          beanstalk
            .connect(user)
            .enrootDeposits(UNRIPE_BEAN, [oldStem, this.stem], [to6("5"), to6("10")])
        ).to.be.revertedWith("Silo: Enroot deposit is germinating.");

        // The non-germinating Deposit alone can still be enrooted.
        await expect(beanstalk.connect(user).enrootDeposits(UNRIPE_BEAN, [oldStem], [to6("5")])).to
          .not.be.reverted;
      });

      it("enrootDeposit succeeds once germination ends", async function () {
        await mockBeanstalk.siloSunrise(0);
        await mockBeanstalk.siloSunrise(0);

        const newBdv = await beanstalk.bdv(UNRIPE_BEAN, to6("10"));
        await beanstalk.connect(user).enrootDeposit(UNRIPE_BEAN, this.stem, to6("10"));
        expect((await beanstalk.getDeposit(user.address, UNRIPE_BEAN, this.stem))[1]).to.eq(newBdv);
        expect(await beanstalk.balanceOfGerminatingStalk(user.address)).to.eq("0");

        // Both Deposits can be fully withdrawn after the Enroot.
        await beanstalk.connect(user).withdrawDeposit(UNRIPE_BEAN, this.stem, to6("10"), EXTERNAL);
        await beanstalk.connect(user2).withdrawDeposit(UNRIPE_BEAN, this.stem, to6("10"), EXTERNAL);
        expect(await beanstalk.getTotalDeposited(UNRIPE_BEAN)).to.eq("0");
        expect(await beanstalk.getTotalDepositedBdv(UNRIPE_BEAN)).to.eq("0");
      });

      it("another depositor can withdraw a germinating Deposit in full", async function () {
        // An Enroot of a germinating Deposit followed by
        // its withdrawal used to leave the germinating totals short, so the last
        // depositor in that Season could not withdraw until germination ended.
        await expect(
          beanstalk.connect(user).enrootDeposit(UNRIPE_BEAN, this.stem, to6("10"))
        ).to.be.revertedWith("Silo: Enroot deposit is germinating.");
        await beanstalk.connect(user).withdrawDeposit(UNRIPE_BEAN, this.stem, to6("10"), EXTERNAL);

        await beanstalk.connect(user2).withdrawDeposit(UNRIPE_BEAN, this.stem, to6("10"), EXTERNAL);
        expect(await beanstalk.getGerminatingTotalDeposited(UNRIPE_BEAN)).to.eq("0");
        expect(await beanstalk.getGerminatingTotalDepositedBdv(UNRIPE_BEAN)).to.eq("0");
      });
    });
  });
});
