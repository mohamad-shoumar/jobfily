import type { ProfileAnswers } from '@jobfily/shared';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ContactFields } from './Steps';

afterEach(cleanup);

type Contact = NonNullable<ProfileAnswers['contact']>;
function Editing({ start }: { start: Contact }) {
  const [contact, set] = useState(start);
  return (
    <>
      <ContactFields contact={contact} set={set} />
      <output data-testid="contact">{JSON.stringify(contact)}</output>
    </>
  );
}

describe('contact details', () => {
  it('a first and last name are kept beside the full name, for forms that ask them apart', async () => {
    const user = userEvent.setup();
    render(<Editing start={{ fullName: 'Rami Fadi Example' }} />);
    await user.type(screen.getByLabelText('First name'), 'Rami Fadi');
    await user.type(screen.getByLabelText('Last name'), 'Example');
    expect(JSON.parse(screen.getByTestId('contact').textContent ?? '')).toEqual({
      fullName: 'Rami Fadi Example',
      firstName: 'Rami Fadi',
      lastName: 'Example',
    });
  });
});
