// @vitest-environment jsdom

import React from 'react';
import { ThemeProvider } from '@mui/material/styles';
import { fireEvent, render, screen } from '@testing-library/react';

import theme from '~/components/App/muiTheme';
import RffRequestInfo, { RffMinimumReceivedLabel } from './RffRequestInfo';

describe('RffRequestInfo', () => {
  it('describes the RFF intent and links to the EBIP', () => {
    render(
      <ThemeProvider theme={theme}>
        <RffRequestInfo
          announcementUrl="https://example.com/ebip"
          safeAddress="0x1111111111111111111111111111111111111111"
        />
      </ThemeProvider>
    );

    expect(screen.getByText(/submit an intent to swap bean/i)).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'See EBIP →' }).getAttribute('href')
    ).toBe('https://example.com/ebip');
    expect(
      screen.getByRole('link', { name: 'RFF Multisig' }).getAttribute('href')
    ).toBe(
      'https://app.safe.global/home?safe=arb1:0x1111111111111111111111111111111111111111'
    );
  });

  it('explains the minimum and partial fills', async () => {
    render(
      <ThemeProvider theme={theme}>
        <RffMinimumReceivedLabel />
      </ThemeProvider>
    );

    fireEvent.mouseOver(
      screen.getByRole('button', { name: 'How the minimum is calculated' })
    );

    expect(
      await screen.findByText(
        /99% of the estimated RFF output.*minimum scales with the amount filled/i
      )
    ).toBeTruthy();
  });
});
