import { useMemo } from 'react';
import { SupportedChainId } from '~/constants';
import useChainId from '~/hooks/chain/useChainId';
import useAccount from '~/hooks/ledger/useAccount';
import useSdk from '~/hooks/sdk';

export default function useFormMiddleware() {
  const chainId = useChainId();
  const account = useAccount();
  const sdk = useSdk();
  return useMemo(
    () => ({
      before: async () => {
        if (!SupportedChainId[chainId]) {
          throw new Error(`Chain ID ${chainId} is not supported`);
        }
        // The account and the signer reach us by separate wallet requests. Forms send
        // funds to the account, so stop if the signer is someone else.
        if (account && (await sdk.getAccount()) !== account.toLowerCase()) {
          throw new Error(
            'Your wallet account does not match. Reconnect your wallet and try again.'
          );
        }
      },
      // after: () => {}
    }),
    [chainId, account, sdk]
  );
}
