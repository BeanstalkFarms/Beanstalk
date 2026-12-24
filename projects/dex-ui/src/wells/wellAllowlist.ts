import { ethers } from "ethers";

import { BeanstalkSDK } from "@beanstalk/sdk";
import { Aquifer } from "@beanstalk/sdk-wells";

/**
 * Lowercase addresses of the Wells that we list. Anyone can create a Well, and its
 * tokens can copy the name of a real one, so every other Well is unverified.
 */
export const getWellAllowlist = (sdk: BeanstalkSDK) =>
  new Set(sdk.pools.getWells().map((well) => well.address.toLowerCase()));

export const getIsListedWell = (sdk: BeanstalkSDK, address: string) =>
  getWellAllowlist(sdk).has(address.toLowerCase());

/**
 * Listed Wells can be upgradeable proxies, which the Aquifer has no record of.
 * Only use this for Wells that are not listed.
 */
export const getIsAquiferWell = async (aquifer: Aquifer, address: string) => {
  const implementation = await aquifer.contract.wellImplementation(address);
  return implementation !== ethers.constants.AddressZero;
};
