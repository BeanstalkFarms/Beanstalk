// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import MarkdownWrapper from './MarkdownWrapper';

afterEach(cleanup);

describe('MarkdownWrapper', () => {
  it('shows raw HTML as text', () => {
    const { container } = render(
      <MarkdownWrapper>
        {
          'Claim now\n\n<form action="https://evil.example"><input name="seed" /><button>Claim</button></form>\n\n<iframe src="https://evil.example"></iframe>\n\nLine <a style="position:fixed" href="/">link</a>'
        }
      </MarkdownWrapper>
    );
    expect(
      container.querySelector('form, input, button, iframe, [style*=fixed]')
    ).toBeNull();
    expect(container.textContent).toContain('<form action=');
  });

  it('still renders Markdown with our styles', () => {
    const { container } = render(
      <MarkdownWrapper>
        {
          '## Title\n\n[link](https://bean.money)\n\n![alt](https://arweave.net/x)'
        }
      </MarkdownWrapper>
    );
    expect(container.querySelector('h2')?.style.marginTop).toBe('24px');
    expect(container.querySelector('a')?.getAttribute('href')).toBe(
      'https://bean.money'
    );
    expect(container.querySelector('img')?.style.maxWidth).toBe('100%');
  });
});
