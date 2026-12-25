import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Link, navigate, useLeaveWarning, usePath } from './navigation';

function Page({ unsaved }: { unsaved: boolean }) {
  useLeaveWarning(unsaved);
  return (
    <>
      <p>{usePath()}</p>
      <Link to="/account">Account</Link>
    </>
  );
}

describe('leaving a page with unsaved changes', () => {
  const confirm = vi.fn<(question?: string) => boolean>();
  beforeEach(() => {
    window.history.replaceState(null, '', '/profile');
    confirm.mockReset();
    vi.stubGlobal('confirm', confirm);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  const closing = () => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('a link asks first, and stays when the answer is no', () => {
    render(<Page unsaved />);
    confirm.mockReturnValue(false);
    fireEvent.click(screen.getByRole('link', { name: 'Account' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(window.location.pathname).toBe('/profile');
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('link', { name: 'Account' }));
    expect(window.location.pathname).toBe('/account');
  });

  it('Back asks first, and the page and its address stay when the answer is no', () => {
    render(<Page unsaved />);
    confirm.mockReturnValue(false);
    // What the browser does on Back: the address changes, then the page hears of it.
    window.history.replaceState(null, '', '/shortlist');
    fireEvent.popState(window);
    expect(window.location.pathname).toBe('/profile');
    expect(screen.getByText('/profile')).toBeVisible();
  });

  it('Back between the steps of one page never asks, and a refused one goes back to the step shown', () => {
    render(<Page unsaved />);
    navigate('/profile?step=two');
    window.history.replaceState(null, '', '/profile?step=one');
    fireEvent.popState(window);
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockReturnValue(false);
    window.history.replaceState(null, '', '/shortlist');
    fireEvent.popState(window);
    expect(window.location.pathname + window.location.search).toBe('/profile?step=one');
  });

  it('closing or reloading the tab makes the browser ask', () => {
    render(<Page unsaved />);
    expect(closing()).toBe(true);
  });

  it('with everything saved nothing asks, and the app’s own redirects never do', () => {
    const { rerender } = render(<Page unsaved />);
    navigate('/profile?x=1', { replace: true });
    expect(confirm).not.toHaveBeenCalled();
    rerender(<Page unsaved={false} />);
    expect(closing()).toBe(false);
    fireEvent.click(screen.getByRole('link', { name: 'Account' }));
    expect(window.location.pathname).toBe('/account');
    expect(confirm).not.toHaveBeenCalled();
  });
});
