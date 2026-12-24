import { useEffect } from 'react';
import { BeanstalkSDK, Token } from '@beanstalk/sdk';
import { ConvertFarmStep, MaxConvert } from '~/lib/Txn';

/** How often the maximum of an Unripe Well convert is read again. */
export const UNRIPE_WELL_MAX_REFRESH_MS = 10_000;

/**
 * Reads the most `tokenIn` that can be Converted to `tokenOut` whenever the
 * pair changes, and passes it to `onRead`.
 *
 * For a convert between Unripe Beans and Unripe LP it is read again every
 * `UNRIPE_WELL_MAX_REFRESH_MS`. That maximum changes with every trade in the
 * Barn Raise Well and is 0 while the Well's price is too far from its recent
 * average, so a value read once is soon wrong, and a 0 would never lift.
 *
 * Nothing is read, and a read in flight is dropped, while `paused`. When the
 * pause ends the maximum is read at once.
 */
export default function useMaxConvert(
  sdk: BeanstalkSDK,
  tokenIn: Token,
  tokenOut: Token | undefined,
  paused: boolean,
  onRead: (max: MaxConvert) => void
) {
  useEffect(() => {
    if (!tokenOut || paused) return;

    let live = true;
    let lastRead = 0;
    const read = async () => {
      lastRead += 1;
      const thisRead = lastRead;
      const max = await ConvertFarmStep.getMaxConvertWithReason(
        sdk,
        tokenIn,
        tokenOut
      );
      // Drop a result for another pair, or one that an earlier read returned late.
      if (live && thisRead === lastRead) onRead(max);
    };

    read();
    const timer = ConvertFarmStep.isUnripeWellConvert(sdk, tokenIn, tokenOut)
      ? setInterval(read, UNRIPE_WELL_MAX_REFRESH_MS)
      : undefined;

    return () => {
      live = false;
      if (timer) clearInterval(timer);
    };
  }, [sdk, tokenIn, tokenOut, paused, onRead]);
}
