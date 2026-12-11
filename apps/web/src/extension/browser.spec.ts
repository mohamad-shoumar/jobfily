import { describe, expect, it } from 'vitest';
import readme from '../../../../README.md?raw';
import { buildCommand, installIn } from './browser';

const at = (userAgent: string, maxTouchPoints = 0) => installIn({ userAgent, maxTouchPoints });
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
const CHROME = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0';

describe('where the extension can be loaded', () => {
  it('Chrome on a computer, and the browsers built on it: Edge, Brave, Arc', () => {
    expect(at(`${MAC} ${CHROME} Safari/537.36`)).toBe('yes');
    expect(at(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${CHROME} Safari/537.36 Edg/146.0`)).toBe(
      'yes',
    );
    // A laptop with a touch screen is still a computer.
    expect(at(`Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${CHROME} Safari/537.36`, 10)).toBe('yes');
  });

  it('not Firefox or Safari', () => {
    expect(
      at('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:147.0) Gecko/20100101 Firefox/147.0'),
    ).toBe('other_browser');
    expect(at(`${MAC} AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15`)).toBe(
      'other_browser',
    );
  });

  it('not a phone or a tablet, whatever its browser', () => {
    expect(at(`Mozilla/5.0 (Linux; Android 10; K) ${CHROME} Mobile Safari/537.36`, 5)).toBe(
      'phone',
    );
    expect(at(`Mozilla/5.0 (Linux; Android 10; K) ${CHROME} Safari/537.36`, 5)).toBe('phone');
    expect(
      at('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 CriOS/146.0'),
    ).toBe('phone');
    // An iPad says it is a Mac; a Mac has no touch screen.
    expect(
      at(`${MAC} AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15`, 5),
    ).toBe('phone');
  });
});

describe('the command that builds the extension', () => {
  it('names this Jobfily, as the computer’s own shell writes it', () => {
    expect(buildCommand('https://jobfily.example', MAC)).toBe(
      'JOBFILY_ORIGIN=https://jobfily.example pnpm --filter @jobfily/extension build',
    );
    expect(buildCommand('https://jobfily.example', 'Mozilla/5.0 (Windows NT 10.0)')).toBe(
      "$env:JOBFILY_ORIGIN='https://jobfily.example'; pnpm --filter @jobfily/extension build",
    );
  });

  it('is the one the README gives', () => {
    expect(readme).toContain(`\n${buildCommand('https://jobfily.example', MAC)}\n`);
  });
});
