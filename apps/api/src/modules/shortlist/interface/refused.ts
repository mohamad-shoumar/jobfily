import { BadRequestException } from '@nestjs/common';

/** A refused request: 400, with one line per problem, each naming its field. */
export function refused(problems: string[]): BadRequestException {
  return new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message: problems.join('; '),
    problems,
  });
}

/** A zod error's issues as problem lines, each naming its field ("levels.0: ..."). */
export function problemsOf(issues: { path: PropertyKey[]; message: string }[]): string[] {
  return issues.map((i) => `${i.path.map(String).join('.')}: ${i.message}`);
}
