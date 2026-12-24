import { useEffect, useState } from 'react';
import { ethers } from 'ethers';

import useSdk from '~/hooks/sdk';
import useAccount from '~/hooks/ledger/useAccount';
import useSeason from '~/hooks/beanstalk/useSeason';
import { PlantAndDoX } from '~/lib/Txn';

/// A failed read is tried again a few times before the Plant option is withheld.
const ATTEMPTS = 3;
const RETRY_MS = 3000;

/**
 * The Stem at which `plant()` will Deposit the Farmer's Earned Beans, read
 * from `plant()` itself (see `PlantAndDoX.fetchPlantStem`).
 *
 * The Stem changes at every Sunrise, so it is read again whenever the Season
 * or the Stem Tip changes. Returns `undefined` while the read is pending, if it
 * fails, and for a Stem read for another account or Season: a Plant bundled
 * with a withdrawal, transfer or Convert is only offered with a current Stem.
 *
 * @param enabled whether the Farmer has Earned Beans to Plant
 * @param stemTip the Bean Stem Tip, used only to notice a new Season
 */
export default function usePlantStem(
  enabled: boolean,
  stemTip: ethers.BigNumber | null
): ethers.BigNumber | undefined {
  const sdk = useSdk();
  const account = useAccount();
  const season = useSeason();

  const [read, setRead] = useState<
    { key: string; stem: ethers.BigNumber } | undefined
  >(undefined);

  const key =
    enabled && account && stemTip
      ? [sdk.chainId, account, season.toString(), stemTip.toString()].join(':')
      : undefined;

  useEffect(() => {
    if (!key || !account) return;
    let stale = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const attempt = (left: number) => {
      PlantAndDoX.fetchPlantStem(sdk, account)
        .then((stem) => {
          if (!stale) setRead({ key, stem });
        })
        .catch((err) => {
          console.debug('[usePlantStem] could not read the Plant Stem: ', err);
          if (stale) return;
          if (left > 1) {
            timer = setTimeout(() => attempt(left - 1), RETRY_MS);
          } else {
            setRead(undefined);
          }
        });
    };
    attempt(ATTEMPTS);

    return () => {
      stale = true;
      if (timer) clearTimeout(timer);
    };
  }, [sdk, account, key]);

  return read && read.key === key ? read.stem : undefined;
}
