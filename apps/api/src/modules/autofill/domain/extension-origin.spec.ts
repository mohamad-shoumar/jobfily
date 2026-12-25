import { EXTENSION_ID } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { isExtensionOrigin } from './extension-origin.js';

const STORE_ID = 'abcdefghijklmnopabcdefghijklmnop';

describe("the Origin of a request to the extension's routes", () => {
  it("is the extension's own, or missing, as on the GETs an extension makes", () => {
    expect(isExtensionOrigin(`chrome-extension://${EXTENSION_ID}`, null)).toBe(true);
    expect(isExtensionOrigin(undefined, null)).toBe(true);
  });

  it("is also the store copy's, when the deploy names its id", () => {
    expect(isExtensionOrigin(`chrome-extension://${STORE_ID}`, STORE_ID)).toBe(true);
    expect(isExtensionOrigin(`chrome-extension://${EXTENSION_ID}`, STORE_ID)).toBe(true);
    expect(isExtensionOrigin(`chrome-extension://${STORE_ID}`, null)).toBe(false);
  });

  it.each([
    'https://jobfily.example',
    'null',
    '',
    `https://${EXTENSION_ID}.chromiumapp.org`,
    `chrome-extension://${EXTENSION_ID}/`,
    `chrome-extension://${EXTENSION_ID}x`,
    `chrome-extension://${EXTENSION_ID.toUpperCase()}`,
    [`chrome-extension://${EXTENSION_ID}`],
    'chrome-extension://pppppppppppppppppppppppppppppppp',
    `chrome-extension://${STORE_ID}/`,
  ])('is never anything else: %s', (origin) => {
    expect(isExtensionOrigin(origin, STORE_ID)).toBe(false);
  });
});
