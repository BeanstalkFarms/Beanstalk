import { BeanstalkSDK, Token } from '@beanstalk/sdk';
import { QueryClient, useQuery } from '@tanstack/react-query';
import { ConvertFarmStep } from '~/lib/Txn';

/// The loss may grow by this much between the form and the transaction.
const TOLERANCE = 0.005;

const queryKey = (tokenIn: Token, tokenOut: Token) => [
  'silo',
  'convert',
  'movedWellLoss',
  tokenIn.address,
  tokenOut.address,
];

/**
 * The share of its Grown Stalk and recorded BDV that a direct Convert would lose
 * now, from 0 to 1. See `ConvertFarmStep.getMovedWellLoss`. It does not depend on
 * the amount, and changes with every trade in the Well and every second after it.
 * If it cannot be read, this is the last value that was.
 */
export const useMovedWellLoss = (
  sdk: BeanstalkSDK,
  tokenIn: Token,
  tokenOut: Token
): number => {
  const { data } = useQuery({
    queryKey: queryKey(tokenIn, tokenOut),
    queryFn: () => ConvertFarmStep.getMovedWellLoss(sdk, tokenIn, tokenOut),
    staleTime: 5_000,
    refetchInterval: 15_000,
  });
  return data ?? 0;
};

/**
 * Reads the loss again right before a Convert is sent, and stops it if the form
 * showed less. The form then shows the new loss, so that the Farmer can decide.
 */
export const checkMovedWellLoss = async (
  sdk: BeanstalkSDK,
  queryClient: QueryClient,
  tokenIn: Token,
  tokenOut: Token
) => {
  const key = queryKey(tokenIn, tokenOut);
  const shown = queryClient.getQueryData<number>(key) ?? 0;
  let loss: number;
  try {
    loss = await ConvertFarmStep.getMovedWellLoss(sdk, tokenIn, tokenOut);
  } catch (e) {
    // Keep what the form shows. The Farmer has seen it.
    console.debug('[Convert][movedWellLoss]: not read', e);
    return;
  }
  queryClient.setQueryData(key, loss);
  if (loss <= shown + TOLERANCE) return;

  throw new Error(
    `The price in the ${
      tokenIn.isLP ? tokenIn.symbol : tokenOut.symbol
    } Well just moved. This Convert would now lose about ${(loss * 100).toFixed(
      2
    )}% of the Grown Stalk of your Deposit. Wait a few minutes, or submit again to Convert anyway.`
  );
};
