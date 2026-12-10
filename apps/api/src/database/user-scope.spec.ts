import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  sql,
} from 'kysely';
import { describe, expect, it } from 'vitest';
import type { DB } from './schema.js';
import { USER_SCOPED_TABLES, UserScopeError, userScoped } from './user-scope.js';

// A Kysely that only compiles: plugins run on compile, so no database is needed to see the guard bite.
const cold = new Kysely<DB>({
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (db) => new PostgresIntrospector(db),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
});
const db = userScoped(cold);
const USER = '6f1c1d2e-0000-4000-8000-000000000001';

const refused = (build: () => { compile(): unknown }) => {
  expect(() => build().compile()).toThrow(UserScopeError);
};
const allowed = (build: () => { compile(): unknown }) => {
  expect(() => build().compile()).not.toThrow();
};

describe('userScoped: every per-user query filters on its user (data rule 7)', () => {
  it('knows the per-user tables and the column that names their user', () => {
    expect(USER_SCOPED_TABLES).toEqual({
      users: 'id',
      user_identities: 'user_id',
      sessions: 'user_id',
      saved_filters: 'user_id',
      hidden_jobs: 'user_id',
      mcp_grants: 'user_id',
      mcp_authorization_codes: 'user_id',
      profiles: 'user_id',
      resumes: 'user_id',
      applications: 'user_id',
      work_histories: 'user_id',
      saved_answers: 'user_id',
      application_answers: 'user_id',
      autofill_runs: 'user_id',
    });
  });

  describe('select', () => {
    it('allows a select filtered on user_id = a value', () => {
      allowed(() => db.selectFrom('sessions').selectAll().where('user_id', '=', USER));
    });

    it('allows the filter among others, joined with and', () => {
      allowed(() =>
        db
          .selectFrom('sessions')
          .select('id')
          .where('revoked_at', 'is', null)
          .where('user_id', '=', USER)
          .where('id', '=', 'x'),
      );
    });

    it('allows the filter qualified by the table or its alias', () => {
      allowed(() => db.selectFrom('sessions').select('id').where('sessions.user_id', '=', USER));
      allowed(() => db.selectFrom('sessions as s').select('s.id').where('s.user_id', '=', USER));
    });

    it('refuses a select with no where', () => {
      refused(() => db.selectFrom('sessions').selectAll());
    });

    it('refuses a select filtered on another column only', () => {
      refused(() => db.selectFrom('sessions').selectAll().where('id', '=', 'x'));
    });

    it('refuses user_id compared with anything but "="', () => {
      refused(() => db.selectFrom('sessions').selectAll().where('user_id', '<>', USER));
      refused(() => db.selectFrom('sessions').selectAll().where('user_id', 'is not', null));
    });

    it('refuses user_id compared with a column instead of a value', () => {
      refused(() =>
        db
          .selectFrom('sessions')
          .selectAll()
          .where((eb) => eb('user_id', '=', eb.ref('user_id'))),
      );
    });

    it('refuses the filter inside an or: one branch would read every user', () => {
      refused(() =>
        db
          .selectFrom('sessions')
          .selectAll()
          .where((eb) => eb.or([eb('user_id', '=', USER), eb('id', '=', 'x')])),
      );
    });

    it('refuses a filter on another alias than the per-user table', () => {
      refused(() =>
        db
          .selectFrom('sessions as s')
          .innerJoin('users as u', 'u.id', 's.user_id')
          .select('s.id')
          .where('u.id', '=', USER),
      );
    });

    it('allows a join when each per-user table is filtered', () => {
      allowed(() =>
        db
          .selectFrom('sessions as s')
          .innerJoin('users as u', 'u.id', 's.user_id')
          .select(['s.id', 'u.email'])
          .where('u.id', '=', USER)
          .where('s.user_id', '=', USER),
      );
    });

    it('users is scoped by its id', () => {
      allowed(() => db.selectFrom('users').select('email').where('id', '=', USER));
      refused(() => db.selectFrom('users').select('email').where('email', '=', 'a@example.com'));
    });

    it('checks a subquery too', () => {
      refused(() =>
        db
          .selectFrom('users')
          .select((eb) => eb.selectFrom('sessions').select('id').limit(1).as('any_session'))
          .where('id', '=', USER),
      );
    });

    it('leaves tables that are not per-user alone (the shared catalog)', () => {
      allowed(() => db.selectFrom('jobs').select('id'));
    });
  });

  describe('update, delete, insert', () => {
    it('allows an update and a delete filtered on user_id', () => {
      allowed(() =>
        db
          .updateTable('sessions')
          .set({ revoked_at: new Date(0) })
          .where('user_id', '=', USER)
          .where('id', '=', 'x'),
      );
      allowed(() => db.deleteFrom('sessions').where('user_id', '=', USER));
    });

    it('refuses an update or a delete without it', () => {
      refused(() =>
        db
          .updateTable('sessions')
          .set({ revoked_at: new Date(0) })
          .where('id', '=', 'x'),
      );
      refused(() => db.deleteFrom('sessions').where('id', '=', 'x'));
      refused(() => db.deleteFrom('users'));
    });

    it('refuses an update that moves rows to another user, even when filtered', () => {
      refused(() =>
        db.updateTable('sessions').set({ user_id: 'someone-else' }).where('user_id', '=', USER),
      );
    });

    it('allows an insert that names its user and refuses one that does not', () => {
      allowed(() =>
        db
          .insertInto('user_identities')
          .values({ user_id: USER, provider: 'email', subject: 'a@example.com' }),
      );
      refused(() => db.insertInto('users').values({ email: 'a@example.com' }));
    });
  });

  it('refuses a raw query, which it cannot read', () => {
    expect(() => sql`select * from sessions`.compile(db)).toThrow(UserScopeError);
  });

  it('names the table and the missing filter in its error', () => {
    expect(() => db.selectFrom('sessions').selectAll().compile()).toThrow(
      /sessions.*user_id = <value>/,
    );
  });
});
