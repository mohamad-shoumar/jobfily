import { useState } from 'react';
import type { MeResponse } from '@jobfily/shared';
import { logOut } from './api';

/** The signed-in shell: who you are, and a way out. */
export function Account({ me, onSignedOut }: { me: MeResponse; onSignedOut: () => void }) {
  const [error, setError] = useState('');

  async function signOut() {
    try {
      await logOut();
      onSignedOut();
    } catch {
      setError('Could not log out. Please try again.');
    }
  }

  return (
    <section aria-label="Account">
      <p>Signed in as {me.email}</p>
      <button type="button" onClick={signOut}>
        Log out
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
