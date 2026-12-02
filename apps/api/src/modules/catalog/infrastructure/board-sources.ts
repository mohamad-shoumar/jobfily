import type { BoardSource } from '../application/ports/board-source.js';
import type { BoardSources } from '../application/ports/board-sources.js';
import { AshbySource } from './boards/ashby.js';
import { greenhouseSource } from './boards/greenhouse.js';
import { leverEuSource, leverSource } from './boards/lever.js';
import { WorkableSource } from './boards/workable.js';

const ashby = new AshbySource();
const workable = new WorkableSource();

/** One adapter per ATS; Lever has a second host for boards in the EU. */
export const boardSources: BoardSources = {
  for({ ats, region }): BoardSource {
    switch (ats) {
      case 'greenhouse':
        return greenhouseSource;
      case 'lever':
        return region === 'eu' ? leverEuSource : leverSource;
      case 'ashby':
        return ashby;
      case 'workable':
        return workable;
    }
  },
};
