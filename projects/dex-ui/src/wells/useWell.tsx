import { Well } from "@beanstalk/sdk/Wells";

import { getIsValidEthereumAddress } from "src/utils/addresses";
import {
  useChainScopedQuery,
  useGetChainScopedQueryData
} from "src/utils/query/useChainScopedQuery";
import useSdk from "src/utils/sdk/useSdk";

import { useAquifer } from "./aquifer/aquifer";
import { getIsAquiferWell, getIsListedWell } from "./wellAllowlist";

// The address comes from the URL, so do not repeat it in the message.
const NOT_A_WELL = "There is no Well at this address.";

export const useWell = (address: string) => {
  const sdk = useSdk();
  const aquifer = useAquifer();
  const getQueryData = useGetChainScopedQueryData();

  const { data, isLoading, error } = useChainScopedQuery({
    queryKey: ["well", sdk, address],

    queryFn: async () => {
      if (!getIsValidEthereumAddress(address)) throw new Error(NOT_A_WELL);
      if (!getIsListedWell(sdk, address) && !(await getIsAquiferWell(aquifer, address))) {
        throw new Error(NOT_A_WELL);
      }
      return sdk.wells.getWell(address);
    },

    retry: (failureCount, err) => err.message !== NOT_A_WELL && failureCount < 3,

    placeholderData: () => {
      const cachedWell = getQueryData<Well[]>(["wells", !!sdk.signer])?.find(
        (well) => well.address === address
      );
      return cachedWell;
    },

    staleTime: Infinity,
    refetchOnWindowFocus: false
  });

  return { well: data, loading: isLoading, error };
};
