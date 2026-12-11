import { EXTENSION_ID } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { isExtensionOrigin } from './extension-origin.js';

describe("the Origin of a request to the extension's routes", () => {
  it("is the extension's own, or missing, as on the GETs an extension makes", () => {
    expect(isExtensionOrigin(`chrome-extension://${EXTENSION_ID}`)).toBe(true);
    expect(isExtensionOrigin(undefined)).toBe(true);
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
  ])('is never anything else: %s', (origin) => {
    expect(isExtensionOrigin(origin)).toBe(false);
  });
});
