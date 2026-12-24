// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import ProposalPage from './proposal';

const query = { result: {} as object };

vi.mock('~/generated/graphql', () => ({
  useProposalQuery: () => query.result,
}));
vi.mock('~/hooks/ledger/useAccount', () => ({ default: () => undefined }));
vi.mock('~/hooks/beanstalk/useProposalBlockData', () => ({
  default: () => undefined,
}));
vi.mock('~/components/Governance/Actions', () => ({ default: () => null }));
vi.mock('~/components/Common/PagePath', () => ({ default: () => null }));
vi.mock('~/components/Governance/Proposal', () => ({
  default: ({ proposal }: { proposal: { body: string } }) => (
    <p>{proposal.body}</p>
  ),
}));

const makeProposal = (id: string, space: string) => ({
  id,
  title: 'BIP-1: Title',
  body: 'proposal body',
  space: { id: space },
});

const open = (id: string) =>
  render(
    <MemoryRouter initialEntries={[`/governance/${id}`]}>
      <Routes>
        <Route path="/governance/:id" element={<ProposalPage />} />
      </Routes>
    </MemoryRouter>
  );

afterEach(cleanup);

describe('proposal page', () => {
  it('shows a proposal from one of our spaces', () => {
    query.result = {
      loading: false,
      data: { proposal: makeProposal('0x1', 'beanstalkdao.eth') },
    };
    open('0x1');
    expect(screen.getByText('proposal body')).toBeTruthy();
  });

  it('does not show a proposal from another space', () => {
    query.result = {
      loading: false,
      data: { proposal: makeProposal('0x2', 'evil.eth') },
    };
    open('0x2');
    expect(screen.queryByText('proposal body')).toBeNull();
    expect(screen.getByText('404 error')).toBeTruthy();
  });

  it.each(['bip-1', 'ebip-1'])('still shows the local page %s', async (id) => {
    query.result = { loading: false, data: undefined };
    vi.stubGlobal('fetch', async () => ({
      json: async () => makeProposal(id, ''),
    }));
    open(id);
    expect(await screen.findByText('proposal body')).toBeTruthy();
  });
});
