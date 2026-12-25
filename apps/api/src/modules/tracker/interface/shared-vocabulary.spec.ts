import * as shared from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import {
  APPLIED_HOW,
  AUTOFILL_CHECK_SILENT_SECONDS,
  AUTOFILL_SILENT_SECONDS,
  CLOSED_REASONS,
  NO_REPLY_DAYS,
  STAGES,
} from '../domain/vocabulary.js';

describe('the tracker uses the words and limits the web app and the extension share', () => {
  it('stages, closed reasons and how applied was learned are equal, in order', () => {
    expect([...STAGES]).toEqual([...shared.APPLICATION_STAGES]);
    expect([...CLOSED_REASONS]).toEqual([...shared.CLOSED_REASONS]);
    expect([...APPLIED_HOW]).toEqual([...shared.APPLIED_HOW]);
  });

  it('the days with no reply and the seconds an Autofill may be silent are equal', () => {
    expect(NO_REPLY_DAYS).toBe(shared.NO_REPLY_DAYS);
    expect(AUTOFILL_SILENT_SECONDS).toBe(shared.AUTOFILL_SILENT_SECONDS);
    expect(AUTOFILL_CHECK_SILENT_SECONDS).toBe(shared.AUTOFILL_CHECK_SILENT_SECONDS);
  });
});
