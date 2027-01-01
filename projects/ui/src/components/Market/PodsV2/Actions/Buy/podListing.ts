import { ERC20Token, FarmFromMode } from '@beanstalk/sdk';
import BigNumber from 'bignumber.js';
import type { FormTokenStateNew } from '~/components/Common/Form';
import type { Balance } from '~/state/farmer/balances';
import type { PodListing } from '~/state/farmer/market';
import { optimizeFromMode } from '~/util/Farm';
import { tokenIshEqual } from '~/util/Tokens';

type Listing = Pick<
  PodListing,
  'pricePerPod' | 'remainingAmount' | 'minFillAmount'
>;

// Listing.sol computes the receipt in whole microPods, before rounding dust.
const microPods = (beans: BigNumber, price: BigNumber) =>
  beans.shiftedBy(6).dividedToIntegerBy(price);

export function getMaxListingBeans({ remainingAmount, pricePerPod }: Listing) {
  if (!remainingAmount.gt(0) || !pricePerPod.gt(0)) return new BigNumber(0);

  // The next microBean can either finish the listing or exceed it. In the
  // latter case the contract reverts before applying its rounding rule.
  const cost = remainingAmount.times(pricePerPod);
  const roundedUp = cost.dp(6, BigNumber.ROUND_UP);
  return microPods(roundedUp, pricePerPod).gt(remainingAmount.shiftedBy(6))
    ? cost.dp(6, BigNumber.ROUND_DOWN)
    : roundedUp;
}

export function getListingFill(
  listing: Listing,
  beans: BigNumber
):
  | { pods: BigNumber; error?: undefined }
  | { error: string; pods?: undefined } {
  const { remainingAmount, pricePerPod, minFillAmount } = listing;
  if (!beans.isFinite() || !beans.gt(0) || !beans.shiftedBy(6).isInteger()) {
    return { error: 'Enter a positive BEAN amount with up to 6 decimals.' };
  }
  if (!pricePerPod.gt(0) || beans.gt(getMaxListingBeans(listing))) {
    return { error: 'Payment exceeds the available Pods.' };
  }

  const received = microPods(beans, pricePerPod);
  const remainder = remainingAmount.shiftedBy(6).minus(received);
  const dust = new BigNumber(1).dividedToIntegerBy(pricePerPod);
  const pods = remainder.lt(dust) ? remainingAmount : received.shiftedBy(-6);
  if (pods.isZero()) return { error: 'Payment is too small to buy any Pods.' };
  if (pods.lt(minFillAmount)) {
    return { error: `Minimum fill is ${minFillAmount.toFixed()} Pods.` };
  }
  return { pods };
}

// Formik clones initial values, so compare token identities by chain and
// address. Use the same source for the allowance check and the transaction.
export function getPodPayment(
  input: FormTokenStateNew,
  bean: ERC20Token,
  balance: Balance | undefined
) {
  const { token, amount } = input;
  const direct = tokenIshEqual(token, bean);
  const beans = direct ? amount : input.amountOut;
  if (
    !amount?.gt(0) ||
    !balance ||
    amount.gt(balance.total) ||
    !beans?.gt(0) ||
    (!direct && input.quoting)
  )
    return undefined;

  const fromMode = optimizeFromMode(amount, balance);
  const external =
    fromMode === FarmFromMode.INTERNAL_EXTERNAL
      ? amount.minus(balance.internal)
      : amount;
  const approvalTokens =
    fromMode === FarmFromMode.INTERNAL ? [] : [{ token, amount: external }];
  return { direct, beans, fromMode, approvalTokens };
}
