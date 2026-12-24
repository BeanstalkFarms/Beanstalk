// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { vi } from 'vitest';
import useFormMiddleware from './useFormMiddleware';

const SIGNER = '0x00000000000000000000000000000000000000Aa';
const OTHER = '0x00000000000000000000000000000000000000bB';

const state = { chainId: 42161, account: undefined as string | undefined };

vi.mock('~/hooks/chain/useChainId', () => ({ default: () => state.chainId }));
vi.mock('~/hooks/ledger/useAccount', () => ({ default: () => state.account }));
vi.mock('~/hooks/sdk', () => ({
  default: () => ({ getAccount: async () => SIGNER.toLowerCase() }),
}));

const before = async () => {
  let middleware: ReturnType<typeof useFormMiddleware>;
  const Probe = () => {
    middleware = useFormMiddleware();
    return null;
  };
  render(<Probe />);
  return middleware!.before();
};

beforeEach(() => {
  state.chainId = 42161;
  state.account = SIGNER;
});
afterEach(cleanup);

describe('useFormMiddleware', () => {
  it('passes when the account is the signer', async () => {
    await before();
    state.account = SIGNER.toLowerCase();
    await before();
  });

  it('stops when the account is not the signer', async () => {
    state.account = OTHER;
    await expect(before()).rejects.toThrow('account does not match');
  });

  it('leaves a missing account to the form', async () => {
    state.account = undefined;
    await before();
  });

  it('stops on an unsupported chain', async () => {
    state.chainId = 5;
    await expect(before()).rejects.toThrow('not supported');
  });
});
