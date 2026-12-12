import { useEffect, useMemo, useState } from 'react';
import type { RffQuote, RffQuoteInput } from '~/lib/Rff/client';
import { minimumAmountOut, RFF_SLIPPAGE_BPS } from '~/lib/Rff/request';
import { rffApi } from '~/lib/Rff/runtime';

type Result = {
  input: RffQuoteInput;
  quote?: RffQuote;
  error?: Error;
};

const QUOTE_EXPIRED =
  'The RFF quote expired. Refresh it and review the new minimum.';

export function isQuoteFresh(quote?: RffQuote): quote is RffQuote {
  return !!quote && Date.now() < quote.expiresAt * 1_000;
}

export default function useRffQuote(
  { tokenIn, tokenOut, amountIn }: RffQuoteInput,
  enabled: boolean,
  getToken: (signal?: AbortSignal) => Promise<string>
) {
  const [result, setResult] = useState<Result>();
  const [revision, setRevision] = useState(0);
  // A result belongs only to the exact trade for which it was fetched.
  const input = useMemo(
    () => (enabled && amountIn > 0n ? { tokenIn, tokenOut, amountIn } : null),
    [enabled, tokenIn, tokenOut, amountIn]
  );

  useEffect(() => {
    if (!input) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    const fail = (error: Error) => setResult({ input, error });
    const expire = () => fail(new Error(QUOTE_EXPIRED));

    const load = async () => {
      try {
        const token = await getToken(signal);
        if (signal.aborted) return;
        timer = setTimeout(() => {
          controller.abort();
          fail(new Error('The RFF quote timed out. Please try again.'));
        }, 20_000);
        const quote = await rffApi.getQuote(input, token, signal);
        if (signal.aborted) return;
        clearTimeout(timer);
        if (!isQuoteFresh(quote)) {
          expire();
          return;
        }
        if (minimumAmountOut(quote.amountOut, RFF_SLIPPAGE_BPS) === 0n) {
          throw new Error('Increase the input to receive a positive minimum.');
        }
        setResult({ input, quote });
        timer = setTimeout(expire, quote.expiresAt * 1_000 - Date.now());
      } catch (error) {
        if (signal.aborted) return;
        clearTimeout(timer);
        fail(
          error instanceof Error
            ? error
            : new Error('Unable to load the RFF quote.')
        );
      }
    };

    // Wait for typing to stop before requesting a single-use verification token.
    timer = setTimeout(load, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [input, getToken, revision]);

  const current = input && result?.input === input ? result : undefined;
  return {
    quote: current?.quote,
    error:
      current?.quote && !isQuoteFresh(current.quote)
        ? new Error(QUOTE_EXPIRED)
        : current?.error,
    loading: !!input && !current,
    refresh: () => {
      setResult(undefined);
      setRevision((n) => n + 1);
    },
  };
}
