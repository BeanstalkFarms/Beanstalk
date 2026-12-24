import { multicall } from '@wagmi/core';
import { getAddress, parseAbi, type Address } from 'viem';
import { BEAN_WSTETH_ADDRESSS } from '~/constants/addresses';
import { config } from '~/util/wagmi/config';
import type { RffQuote, RffQuoteInput } from './client';
import { ARBITRUM_CHAIN_ID, BEAN_ADDRESS, WSTETH_ADDRESS } from './request';

const well = {
  address: getAddress(BEAN_WSTETH_ADDRESSS[ARBITRUM_CHAIN_ID]),
  abi: parseAbi([
    'function tokens() view returns (address[])',
    'function getReserves() view returns (uint256[])',
  ]),
};
const balanceAbi = parseAbi([
  'function balanceOf(address) view returns (uint256)',
]);

// Match the RFF service's combined-reserve calculation. All four reads run
// in one Arbitrum call, independent of the network selected in the wallet.
export async function readReserveQuote(
  { tokenIn, tokenOut, amountIn }: RffQuoteInput,
  safeAddress: Address
): Promise<RffQuote> {
  const fromBean = getAddress(tokenIn) === BEAN_ADDRESS;
  if (
    (!fromBean && getAddress(tokenIn) !== WSTETH_ADDRESS) ||
    getAddress(tokenOut) !== (fromBean ? WSTETH_ADDRESS : BEAN_ADDRESS) ||
    amountIn <= 0n
  )
    throw new Error('Invalid RFF swap input.');

  const expiresAt = Math.floor(Date.now() / 1000) + 30;
  const balance = {
    abi: balanceAbi,
    functionName: 'balanceOf',
    args: [safeAddress],
  } as const;
  const [tokens, reserves, safeBean, safeWsteth] = await multicall(config, {
    chainId: ARBITRUM_CHAIN_ID,
    allowFailure: false,
    batchSize: 0,
    contracts: [
      { ...well, functionName: 'tokens' },
      { ...well, functionName: 'getReserves' },
      { ...balance, address: BEAN_ADDRESS },
      { ...balance, address: WSTETH_ADDRESS },
    ],
  }).catch(() => {
    throw new Error(
      'Unable to read the RFF reserves. Please refresh the quote.'
    );
  });

  const addresses = tokens.map((address) => getAddress(address));
  const beanIndex = addresses.indexOf(BEAN_ADDRESS);
  const wstethIndex = addresses.indexOf(WSTETH_ADDRESS);
  if (
    tokens.length !== 2 ||
    reserves.length !== 2 ||
    beanIndex < 0 ||
    wstethIndex < 0
  ) {
    throw new Error('Unexpected BEAN/wstETH Well reserves.');
  }
  const bean = reserves[beanIndex] + safeBean;
  const wsteth = reserves[wstethIndex] + safeWsteth;
  if (bean <= 0n || wsteth <= 0n)
    throw new Error('RFF liquidity is unavailable.');
  const [reserveIn, reserveOut] = fromBean ? [bean, wsteth] : [wsteth, bean];
  return {
    amountOut: (reserveOut * amountIn) / (reserveIn + amountIn),
    expiresAt,
  };
}
