// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { general } from '../general';
import { ask, openPage } from '../open-page';

it('a box the page lets nobody type in is no question', () => {
  openPage('general', 'breezy');
  const questions = () => general.fields().map((field) => field.question);
  const before = questions();
  (ask(general, 'Full Name').element as HTMLInputElement).readOnly = true;
  expect(questions()).toEqual(before.filter((question) => question !== 'Full Name'));
});
