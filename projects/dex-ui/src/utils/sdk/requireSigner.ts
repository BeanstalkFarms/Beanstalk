import { BeanstalkSDK } from "@beanstalk/sdk";

/**
 * The connected account and the signer reach us by separate wallet requests. Throw if they
 * differ, because funds sent to `account` would then not go back to the signer.
 */
export const requireSigner = async (sdk: BeanstalkSDK, account: string) => {
  if ((await sdk.getAccount()) !== account.toLowerCase()) {
    throw new Error("Your wallet account does not match. Reconnect your wallet and try again.");
  }
};
