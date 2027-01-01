import BigNumber from 'bignumber.js';
import { FarmFromMode, ERC20Token } from '@beanstalk/sdk';
import {
  getListingFill,
  getMaxListingBeans,
  getPodPayment,
} from './podListing';

const bn = (value: BigNumber.Value) => new BigNumber(value);
const listing = (pods: string, price = '0.0001', min = '1') => ({
  remainingAmount: bn(pods),
  pricePerPod: bn(price),
  minFillAmount: bn(min),
});

describe('Pod listing payments', () => {
  it.each([
    ['123456.99', '12.345699'],
    ['161.47893', '0.016147'],
    ['540.530901', '0.054053'],
    ['232.130075', '0.023213'],
  ])(
    'fills %s Pods for %s BEAN, including the rounded remainder',
    (pods, beans) => {
      const item = listing(pods);
      const max = getMaxListingBeans(item);
      expect(max.eq(beans)).toBe(true);
      expect(getListingFill(item, max)).toEqual({ pods: bn(pods) });
      expect(getListingFill(item, max.plus('0.000001')).error).toBeTruthy();
    }
  );

  it('checks the minimum in Pods after rounding, with a strict dust boundary', () => {
    expect(
      getListingFill(listing('1.009999', '0.0001', '1.009999'), bn('0.0001'))
    ).toEqual({ pods: bn('1.009999') });
    expect(getListingFill(listing('1.01'), bn('0.0001'))).toEqual({
      pods: bn(1),
    });
    expect(getListingFill(listing('10'), bn('0.000099')).error).toMatch(
      /minimum/i
    );
  });

  it('handles prices that do not divide the base unit evenly', () => {
    const exact = listing('1.000001', '0.6');
    const partial = listing('1.000002', '0.6');
    expect(getMaxListingBeans(exact).eq('0.600001')).toBe(true);
    expect(getMaxListingBeans(partial).eq('0.600001')).toBe(true);
    expect(getListingFill(partial, getMaxListingBeans(partial))).toEqual({
      pods: bn('1.000001'),
    });
    expect(getMaxListingBeans(listing('2', '2')).eq(4)).toBe(true);
  });

  it('rejects unrepresentable payments and unfillable listings', () => {
    expect(getListingFill(listing('10'), bn('0.0001001')).error).toBeTruthy();
    expect(getListingFill(listing('10'), bn(0)).error).toBeTruthy();
    expect(getMaxListingBeans(listing('0.009999')).isZero()).toBe(true);
    expect(getMaxListingBeans(listing('10', '0')).isZero()).toBe(true);
  });
});

describe('Pod market payment source', () => {
  const bean = { address: '0x01', symbol: 'BEAN', decimals: 6 } as ERC20Token;
  const balance = { internal: bn(2), external: bn(3), total: bn(5) };
  // Formik deep clones the initial token before the first render.
  const payment = (n: number) =>
    getPodPayment(
      { token: { ...bean } as ERC20Token, amount: bn(n) },
      bean,
      balance
    );

  it('uses the initial BEAN amount without a quote or a Farm allowance', () => {
    const pay = payment(2);
    expect(pay?.beans.eq(2)).toBe(true);
    expect(pay?.fromMode).toBe(FarmFromMode.INTERNAL);
    expect(pay?.approvalTokens).toEqual([]);
  });

  it('checks the actual wallet debit for external and mixed payments', () => {
    expect(payment(3)?.fromMode).toBe(FarmFromMode.EXTERNAL);
    expect(payment(3)?.approvalTokens[0].amount?.eq(3)).toBe(true);
    expect(payment(4)?.fromMode).toBe(FarmFromMode.INTERNAL_EXTERNAL);
    expect(payment(4)?.approvalTokens[0].amount?.eq(2)).toBe(true);
    expect(payment(6)).toBeUndefined();
  });

  it('requires the swap output when paying with a different token', () => {
    const token = {
      ...bean,
      address: '0x02',
      symbol: 'WETH',
      decimals: 18,
    } as ERC20Token;
    const input = { token, amount: bn(1) };
    expect(getPodPayment(input, bean, balance)).toBeUndefined();
    const quote = { ...input, amountOut: bn(20) };
    expect(getPodPayment(quote, bean, balance)?.beans.eq(20)).toBe(true);
    expect(
      getPodPayment({ ...quote, quoting: true }, bean, balance)
    ).toBeUndefined();
  });
});
