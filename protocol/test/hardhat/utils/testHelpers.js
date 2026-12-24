const {
  BEAN,
  BEANSTALK,
  MAX_UINT256,
  BEAN_ETH_WELL,
  UNRIPE_BEAN,
  UNRIPE_LP,
  ZERO_BYTES,
  BEANSTALK_PUMP
} = require("./constants");
const { getMockBeanstalk } = require("../../../utils/contracts");
const { to6, to18 } = require("./helpers");
const { deployMockPump } = require("../../../utils/well.js");
// general beanstalk test helpers to assist with testing.

/**
 * @notice initializes the array of users.
 * @dev
 * - approves beanstalk to use all beans.
 * - mints `amount` to `users`.
 */
async function initializeUsersForToken(tokenAddress, users, amount) {
  const token = await ethers.getContractAt("MockToken", tokenAddress);
  for (let i = 0; i < users.length; i++) {
    await token.connect(users[i]).approve(BEANSTALK, MAX_UINT256);
    await token.mint(users[i].address, amount);
  }
  return token;
}

/**
 * ends germination for the beanstalk, by elapsing 2 seasons.
 * @dev mockBeanstalk should be initialized prior to calling this function.
 */
async function endGermination() {
  await mockBeanstalk.siloSunrise(to6("0"));
  await mockBeanstalk.siloSunrise(to6("0"));
}

/**
 * ends germination for the beanstalk, by elapsing 2 seasons.
 * Also ends total germination for a specific token.
 * @dev mockBeanstalk should be initialized prior to calling this function.
 */
async function endGerminationWithMockToken(token) {
  await mockBeanstalk.siloSunrise(to6("0"));
  await mockBeanstalk.siloSunrise(to6("0"));
  await mockBeanstalk.mockEndTotalGerminationForToken(token);
}

/**
 * @notice Mints and adds the underlying token to the unripe.
 * @dev Used in `SiloToken.test.js`.
 */
async function addMockUnderlying(unripeToken, underlyingToken, amount, user) {
  token = await ethers.getContractAt("MockToken", underlyingToken);
  await token.mint(user.address, amount);
  if ((await beanstalk.getUnderlyingToken(unripeToken)) != underlyingToken) {
    await beanstalk.switchUnderlyingToken(unripeToken, underlyingToken);
  }
  await token.connect(user).approve(BEANSTALK, MAX_UINT256);
  await mockBeanstalk.connect(user).addUnderlying(unripeToken, amount);
}

/**
 * @notice sets various parameters regarding fertilizer and the barn raise.
 */
async function setRecapitalizationParams(
  user,
  isFertilizing = true,
  totalUnfertilizedbeans = to6("10000"),
  underlyingUnripeLP = BEAN_ETH_WELL,
  usdcRecapitalized = to6("500"),
  fertilizedIndex = 0,
  beansUnderlyingUnripeBean = to6("1000"),
  LpUnderlyingUnripeLP = to18("3162.277660")
) {
  await mockBeanstalk.setFertilizerE(isFertilizing, totalUnfertilizedbeans);
  await mockBeanstalk.addUnripeToken(UNRIPE_BEAN, BEAN, ZERO_BYTES);
  await mockBeanstalk.addUnripeToken(UNRIPE_LP, underlyingUnripeLP, ZERO_BYTES);
  await bean.mint(user.address, beansUnderlyingUnripeBean);
  await mockBeanstalk.setPenaltyParams(usdcRecapitalized, fertilizedIndex);
  await mockBeanstalk.connect(user).addUnderlying(UNRIPE_BEAN, beansUnderlyingUnripeBean);
  await mockBeanstalk.connect(user).addUnderlying(
    UNRIPE_LP,
    LpUnderlyingUnripeLP // 3162.2776601683793319
  );
}

/**
 * @notice Replaces the Pump with a MockPump that reports the current reserves of every
 * whitelisted Well.
 * @dev The Pump deployed for tests has no configuration, so it cannot report capped reserves
 * and Beanstalk reads a capped deltaB of 0. Converts are limited by the capped reserves, so a
 * test that converts through a Well needs a Pump that reports them.
 */
async function useMockPump() {
  const pump = await deployMockPump();
  const whitelist = await ethers.getContractAt("WhitelistFacet", BEANSTALK);
  // Every whitelisted Well is read when the overall capped deltaB is calculated.
  for (const address of await whitelist.getWhitelistedWellLpTokens()) {
    const well = await ethers.getContractAt("IWell", address);
    await pump.updateNoBytes(address, await well.getReserves());
  }
}

/**
 * @notice Lets the MockPump catch up with the current reserves of `well`.
 * @dev A Pump records the reserves from before the latest Well operation, so straight after
 * a trade its capped reserves lag the Well. On-chain they converge over the following blocks.
 * A test that moves the price and then converts must call this in between.
 */
async function syncPump(well) {
  const pump = await ethers.getContractAt("MockPump", BEANSTALK_PUMP);
  await pump.updateNoBytes(well.address, await well.getReserves());
}

/**
 * @notice Stops the MockPump following Well trades, as a Pump does for the rest of a block
 * once it has been updated in that block.
 */
async function freezePump() {
  const pump = await ethers.getContractAt("MockPump", BEANSTALK_PUMP);
  await pump.setFrozen(true);
}

exports.useMockPump = useMockPump;
exports.freezePump = freezePump;
exports.syncPump = syncPump;
exports.addMockUnderlying = addMockUnderlying;
exports.endGermination = endGermination;
exports.endGerminationWithMockToken = endGerminationWithMockToken;
exports.initializeUsersForToken = initializeUsersForToken;
exports.setRecapitalizationParams = setRecapitalizationParams;
