/**
 * Milliseconds of CPU one call takes: the least of `runs` runs, so a garbage-collection pause is not
 * counted. CPU time, not wall time: other processes can stall this one for 100+ ms between two
 * instructions, which is not the code's cost. Runaway code is slow on every run.
 */
export function cpuMs(work: () => unknown, runs = 3): number {
  let best = Infinity;
  for (let i = 0; i < runs; i++) {
    const before = process.cpuUsage();
    work();
    const spent = process.cpuUsage(before);
    best = Math.min(best, (spent.user + spent.system) / 1000);
  }
  return best;
}
