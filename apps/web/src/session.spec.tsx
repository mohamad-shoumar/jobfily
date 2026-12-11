import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failureOf } from './http';
import { useLeaveWarning } from './navigation';
import { type Session, SessionContext, useEndOn401 } from './session';

const ended = vi.fn();
const session: Session = {
  me: { email: 'sam@example.com' } as Session['me'],
  signedIn: () => undefined,
  signedOut: () => undefined,
  ended,
  retry: () => undefined,
};

function Page({ unsaved }: { unsaved: boolean }) {
  useLeaveWarning(unsaved);
  const endOn401 = useEndOn401();
  return <button onClick={() => endOn401(failureOf(401, null, null))}>Act</button>;
}

describe('a 401 while a page is in use', () => {
  afterEach(() => {
    cleanup();
    ended.mockReset();
  });
  const act = (unsaved: boolean) => {
    render(
      <SessionContext.Provider value={session}>
        <Page unsaved={unsaved} />
      </SessionContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button'));
  };

  it('ends the session, which leaves the page for the sign-in page', () => {
    act(false);
    expect(ended).toHaveBeenCalledOnce();
  });

  it('stays on a page with unsaved changes, so they are not lost', () => {
    act(true);
    expect(ended).not.toHaveBeenCalled();
  });
});
