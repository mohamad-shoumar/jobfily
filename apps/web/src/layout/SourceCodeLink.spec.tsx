import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SourceCodeLink } from './SourceCodeLink';

describe('the source code link', () => {
  afterEach(cleanup);

  it('links the source code when the deploy names it', () => {
    render(<SourceCodeLink url="https://code.jobfily.example/jobfily">Source code</SourceCodeLink>);
    expect(screen.getByRole('link', { name: 'Source code' })).toHaveAttribute(
      'href',
      'https://code.jobfily.example/jobfily',
    );
  });

  it('is left out when the deploy does not name it, rather than linking a placeholder', () => {
    const { container } = render(<SourceCodeLink url={null}>Source code</SourceCodeLink>);
    expect(screen.queryByRole('link')).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });
});
