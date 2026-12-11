#!/usr/bin/perl
# Runs one command while holding a machine-wide lock: test runs from several worktrees that start
# their Postgres containers at the same moment slow each other down until some time out. Waits up to
# 20 min for the lock, gives the command at most 15 min, and always releases the lock.
# Usage: perl scripts/int-lock.pl pnpm test:integration > LOG 2>&1
use strict; use warnings;
my $lock = '/tmp/jobfily-integration.lock';
for (1 .. 240) {
  last if mkdir $lock;
  rmdir $lock if -d $lock && time - (stat $lock)[9] > 1200;   # stale: holder died
  sleep 5;
}
my $pid = fork // die "fork: $!";
if (!$pid) { exec @ARGV or die "exec: $!" }
local $SIG{ALRM} = sub { kill 'TERM', $pid; rmdir $lock; print STDERR "int-lock: timed out\n"; exit 124 };
alarm 900;
waitpid $pid, 0;
my $code = $? >> 8;
rmdir $lock;
exit $code;
