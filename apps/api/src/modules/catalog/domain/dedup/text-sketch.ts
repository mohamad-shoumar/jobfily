import { capped } from '../text.js';
import { words } from './words.js';

/** Words per shingle: a run of five words is rare enough that two texts share one only by copying. */
export const SHINGLE_WORDS = 5;

/**
 * Hashes kept per text: 512 numbers, 2 KB a posting. A bottom-k sketch's estimate of a similarity J
 * is off by about sqrt(J(1 - J) / k), 0.01 at J = 0.95, a third of the gap the one-board threshold
 * sits in (see same-opening.ts).
 */
export const SKETCH_SIZE = 512;

/**
 * The most text characters read; the rest is cut, so a huge description costs no more than this.
 * Ten times the longest posting in the eval 5 tune split (11,151 characters).
 */
export const MAX_SKETCH_CHARS = 120_000;

/** 32-bit FNV-1a of a string's UTF-16 units, as a signed integer (it fits a Postgres `integer`). */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

/** The hash of every run of SHINGLE_WORDS words in the text (capped), in text order, repeats kept. */
export function shingleHashes(text: string): number[] {
  const list = words(capped(text, MAX_SKETCH_CHARS));
  const hashes: number[] = [];
  for (let i = 0; i + SHINGLE_WORDS <= list.length; i++) {
    hashes.push(hash(list.slice(i, i + SHINGLE_WORDS).join(' ')));
  }
  return hashes;
}

/**
 * A text's fingerprint: the SKETCH_SIZE smallest distinct hashes of its shingles, ascending (a
 * bottom-k sketch). Two copies of one text have the same sketch. One pass over the text with a
 * max-heap of SKETCH_SIZE hashes, so the time grows linearly with the text.
 */
export function textSketch(text: string): number[] {
  const heap: number[] = []; // a max-heap: heap[0] is the largest hash kept
  const kept = new Set<number>();
  for (const h of shingleHashes(text)) {
    if (kept.has(h)) continue;
    if (heap.length < SKETCH_SIZE) {
      heap.push(h);
      siftUp(heap, heap.length - 1);
    } else if (h < heap[0]!) {
      kept.delete(heap[0]!);
      heap[0] = h;
      siftDown(heap, 0);
    } else continue;
    kept.add(h);
  }
  return heap.sort((a, b) => a - b);
}

function siftUp(heap: number[], i: number): void {
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent]! >= heap[i]!) return;
    [heap[parent], heap[i]] = [heap[i]!, heap[parent]!];
    i = parent;
  }
}

function siftDown(heap: number[], i: number): void {
  for (;;) {
    const left = 2 * i + 1;
    const right = left + 1;
    let largest = i;
    if (left < heap.length && heap[left]! > heap[largest]!) largest = left;
    if (right < heap.length && heap[right]! > heap[largest]!) largest = right;
    if (largest === i) return;
    [heap[largest], heap[i]] = [heap[i]!, heap[largest]!];
    i = largest;
  }
}

/**
 * How much text two postings share, 0 to 1: the share of the two texts' shingles both have
 * (Jaccard similarity), estimated from their sketches. Of the SKETCH_SIZE smallest hashes of the two
 * sketches together, it counts those in both. Exact when both texts have fewer than SKETCH_SIZE
 * shingles. A text with no shingle shares nothing, so two empty texts are 0, never copies.
 */
export function sketchSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  let i = 0;
  let j = 0;
  let taken = 0;
  let shared = 0;
  while (taken < SKETCH_SIZE && (i < a.length || j < b.length)) {
    const x = a[i] ?? Infinity;
    const y = b[j] ?? Infinity;
    if (x === y) {
      shared++;
      i++;
      j++;
    } else if (x < y) i++;
    else j++;
    taken++;
  }
  return shared / taken;
}
