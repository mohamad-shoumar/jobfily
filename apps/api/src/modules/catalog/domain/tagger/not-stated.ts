import { NOT_STATED, type Tagged } from '../taxonomy.js';

/** The answer when the posting doesn't say. */
export const notStated = <T>(): Tagged<T> => ({ value: NOT_STATED, evidence: null });
