// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RefusedToPress, couldSubmit, holdSubmits, press } from './safety';

const button = (html: string) => {
  document.body.innerHTML = html;
  return document.body.firstElementChild as HTMLElement;
};

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('press never clicks a button that could submit', () => {
  it.each([
    '<button>Submit application</button>',
    '<button type="button">Apply now</button>',
    '<button>Send</button>',
    '<button>Finish</button>',
    '<button>Complete application</button>',
    '<input type="submit" value="Submit">',
    '<button aria-label="Submit application">→</button>',
    '<button data-qa="btn-submit"></button>',
    '<button id="hcaptchaSubmitBtn" type="submit"></button>',
    '<button>Envoyer ma candidature</button>',
    '<button>Jetzt bewerben</button>',
    '<button>Enviar solicitud</button>',
    '<button>Ansök nu</button>',
    '<button>Save and submit</button>',
    '<a href="#" id="resumator-submit-resume">Submit Application</a>',
    '<button type="submit">Send Application</button>',
    '<input type="button" value="Finish application">',
    // The next page may be the employer's copy of this one, or an account.
    '<button>Next</button>',
    '<button type="button">Continue</button>',
    '<button type="submit">Save and continue</button>',
    '<button>Continue with Google</button>',
    '<input type="button" value="Proceed">',
    '<button aria-label="Next page"></button>',
    '<button>Weiter</button>',
    '<button>Suivant</button>',
  ])('%s', (html) => {
    const element = button(html);
    const clicked = vi.fn();
    element.addEventListener('click', clicked);
    expect(() => press(element)).toThrow(RefusedToPress);
    expect(clicked).not.toHaveBeenCalled();
  });

  it.each([
    '<button>Weitere hinzufügen</button>',
    '<button data-ui="save-section">Update</button>',
    '<button type="submit" data-option="yes">Yes</button>',
    '<button>Add another</button>',
  ])('%s is clicked', (html) => {
    const element = button(html);
    const clicked = vi.fn((event: Event) => event.preventDefault());
    element.addEventListener('click', clicked);
    press(element);
    expect(clicked).toHaveBeenCalledOnce();
    expect(couldSubmit(element)).toBe(false);
  });
});

describe('holdSubmits', () => {
  it('stops a submit anywhere on the page until released', () => {
    const form = button('<form><button type="submit">Yes</button></form>') as HTMLFormElement;
    const seen = vi.fn((event: Event) => event.preventDefault());
    form.addEventListener('submit', seen);
    const release = holdSubmits(document);
    form.requestSubmit();
    expect(seen).not.toHaveBeenCalled();
    release();
    form.requestSubmit();
    expect(seen).toHaveBeenCalledOnce();
  });
});
