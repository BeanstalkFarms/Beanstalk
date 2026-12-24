import { useEffect, useState } from 'react';
import { TokenValue } from '@beanstalk/sdk';
import BigNumber from 'bignumber.js';
import { useQuery } from '@tanstack/react-query';
import useSdk from '~/hooks/sdk';
import { BuyFertilizerFarmStep } from '~/lib/Txn';
import { tokenValueToBN } from '~/util';

const WAIT = 300; // ms after the last change of the amount

/**
 * The Fertilizer that Beanstalk issues for `wstETH`. Undefined until it is known.
 */
export default function useFertilizerOut(
  wstETH: BigNumber,
  wstETHPrice: TokenValue
): BigNumber | undefined {
  const sdk = useSdk();
  const amount = wstETH.toFixed(18, BigNumber.ROUND_DOWN);
  const price = wstETHPrice.toHuman();

  const [settled, setSettled] = useState(amount);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(amount), WAIT);
    return () => clearTimeout(timer);
  }, [amount]);

  const { data } = useQuery({
    queryKey: ['barn', 'fertilizerOut', settled, price],
    queryFn: async () =>
      tokenValueToBN(
        await BuyFertilizerFarmStep.getFertilizerOut(
          sdk,
          sdk.tokens.WSTETH.fromHuman(settled),
          wstETHPrice
        )
      ),
    enabled: wstETHPrice.gt(0) && new BigNumber(settled).gt(0),
    staleTime: 10_000,
    refetchInterval: 30_000,
  });

  return settled === amount ? data : undefined;
}
