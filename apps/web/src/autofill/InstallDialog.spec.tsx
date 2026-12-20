import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstallDialog } from './InstallDialog';

const STORE_URL = 'https://store.jobfily.example/detail/abcdefghijklmnopabcdefghijklmnop';
const CHROME_ON_A_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CHROME_ON_A_PHONE =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

function inBrowser(userAgent: string) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
}

describe('the install dialog', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('once the extension is in the Chrome Web Store, offers one "Add to Chrome" button to its page, and the build steps below it', () => {
    inBrowser(CHROME_ON_A_MAC);
    render(<InstallDialog open onClose={() => {}} storeUrl={STORE_URL} />);
    const add = screen.getByRole('link', { name: 'Add to Chrome' });
    expect(add).toHaveAttribute('href', STORE_URL);
    expect(add).toHaveAttribute('target', '_blank');
    expect(add).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getAllByRole('link', { name: /Add to Chrome/ })).toHaveLength(1);
    const yourself = screen.getByRole('group', { name: 'Or build it yourself' });
    expect(within(yourself).getByText(/Load unpacked/)).toBeInTheDocument();
    expect(screen.queryByText(/not in the Chrome Web Store yet/)).toBeNull();
  });

  it('before that, has the build steps only', () => {
    inBrowser(CHROME_ON_A_MAC);
    render(<InstallDialog open onClose={() => {}} storeUrl={null} />);
    expect(screen.queryByRole('link', { name: /Add to Chrome/ })).toBeNull();
    expect(screen.getByText(/not in the Chrome Web Store yet/)).toBeInTheDocument();
    expect(screen.getByText(/Load unpacked/)).toBeInTheDocument();
  });

  it('on a phone, says it needs a computer, with no store button', () => {
    inBrowser(CHROME_ON_A_PHONE);
    render(<InstallDialog open onClose={() => {}} storeUrl={STORE_URL} />);
    expect(screen.getByRole('heading', { name: 'Autofill needs a computer' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Add to Chrome/ })).toBeNull();
    expect(screen.queryByText(/Load unpacked/)).toBeNull();
  });
});
