import { describe, expect, it } from 'vitest';
import { ROLES } from '../../catalog/domain/taxonomy.js';
import { ROLE_TITLE_WORDS, titleWords, wantedTitleWords } from './title-words.js';

describe('title words (the words jobs.title_words holds, computed the same way by migration 0008)', () => {
  it('lower-cases ASCII letters and splits on anything but letters, digits, + and #', () => {
    expect(titleWords('Senior Backend Engineer (Go) (Incogni)')).toEqual([
      'senior',
      'backend',
      'engineer',
      'go',
      'incogni',
    ]);
  });

  it('keeps C++ and C# whole; .NET and Node.js split at the dot', () => {
    expect(titleWords('C++ / C# Developer')).toEqual(['c++', 'c#', 'developer']);
    expect(titleWords('Software Engineer (.NET)')).toEqual(['software', 'engineer', 'net']);
    expect(titleWords('Junior Backend Developer (Node.js)')).toEqual([
      'junior',
      'backend',
      'developer',
      'node',
      'js',
    ]);
  });

  it('back end, front-end and full stack are one word, as the boards also write them', () => {
    expect(titleWords('Back End Engineer')).toEqual(['backend', 'engineer']);
    expect(titleWords('Front-End Developer')).toEqual(['frontend', 'developer']);
    expect(titleWords('Full Stack / Full-Stack / fullstack')).toEqual([
      'fullstack',
      'fullstack',
      'fullstack',
    ]);
    expect(titleWords('Front end and back end')).toEqual(['frontend', 'and', 'backend']);
  });

  it('only whole words join: playback, end and stacked stay apart', () => {
    expect(titleWords('Playback End-to-end Engineer')).toEqual([
      'playback',
      'end',
      'to',
      'end',
      'engineer',
    ]);
    expect(titleWords('Full Stacked')).toEqual(['full', 'stacked']);
  });

  it('a letter outside ASCII separates words, so the database and this code never disagree on case rules', () => {
    expect(titleWords('서버 개발자 (생산성) (Server Developer)')).toEqual(['server', 'developer']);
    expect(titleWords('Développeur Backend')).toEqual(['d', 'veloppeur', 'backend']);
  });

  it('a blank title has no words', () => {
    expect(titleWords('  - / ')).toEqual([]);
  });
});

describe('the title words a shortlist ranks by', () => {
  it('every role has words, each already a title word', () => {
    for (const role of ROLES) {
      const words = ROLE_TITLE_WORDS[role];
      expect(words.length, role).toBeGreaterThan(0);
      for (const word of words) expect(titleWords(word), `${role}: ${word}`).toEqual([word]);
    }
  });

  it("are the chosen roles' words and the words of your skills' names, each once", () => {
    expect(wantedTitleWords(['backend', 'full_stack'], ['go', 'node.js', 'c++'])).toEqual([
      'backend',
      'server',
      'fullstack',
      'go',
      'node',
      'js',
      'c++',
    ]);
  });

  it('a word two roles share is sent once', () => {
    const words = wantedTitleWords(['ai_engineer', 'ml_researcher'], ['ml']);
    expect(words.filter((w) => w === 'ml')).toEqual(['ml']);
    expect(new Set(words).size).toBe(words.length);
  });
});
