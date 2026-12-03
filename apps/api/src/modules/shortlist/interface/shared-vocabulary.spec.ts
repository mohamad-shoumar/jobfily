import { SHORTLIST_ARRANGEMENTS, SHORTLIST_LEVELS, SHORTLIST_ROLES } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { ARRANGEMENTS, LEVELS, ROLES } from '../../catalog/domain/taxonomy.js';

describe("the shortlist's shared filters use the catalog's vocabulary", () => {
  it('roles, levels and arrangements equal the catalog taxonomy, in order', () => {
    expect([...SHORTLIST_ROLES]).toEqual([...ROLES]);
    expect([...SHORTLIST_LEVELS]).toEqual([...LEVELS]);
    expect([...SHORTLIST_ARRANGEMENTS]).toEqual([...ARRANGEMENTS]);
  });
});
