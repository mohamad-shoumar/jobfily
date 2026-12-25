import { describe, expect, it } from 'vitest';
import { freeCorner } from './place';

describe('where the bar stands', () => {
  const bar = { width: 320, height: 200 };
  const window = { width: 1280, height: 800 };
  const at = (left: number, top: number) => ({ left, top, right: left + 200, bottom: top + 40 });

  it('is the top right, away from a submit button at the end of the form', () => {
    expect(freeCorner(bar, window, 12, [at(400, 700)])).toBe('top-right');
  });
  it('is another corner while one of the form’s buttons is there', () => {
    expect(freeCorner(bar, window, 12, [at(1000, 60)])).toBe('top-left');
    expect(freeCorner(bar, window, 12, [at(1000, 60), at(100, 60)])).toBe('bottom-right');
  });
});
