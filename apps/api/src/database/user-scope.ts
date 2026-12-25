import type {
  KyselyPlugin,
  OperationNode,
  PluginTransformQueryArgs,
  PluginTransformResultArgs,
  QueryResult,
  RootOperationNode,
  UnknownRow,
} from 'kysely';
import type { Database } from './database.js';

/**
 * Per-user tables and the column that names their user (data rule 7). A table with a user_id column
 * must be listed here; an integration test compares this list with the schema.
 */
export const USER_SCOPED_TABLES: Readonly<Record<string, string>> = {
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
};

/** A per-user query that does not filter on its user. It is never sent to the database. */
export class UserScopeError extends Error {
  override name = 'UserScopeError';
}

const QUERY_KINDS = new Set([
  'SelectQueryNode',
  'UpdateQueryNode',
  'DeleteQueryNode',
  'InsertQueryNode',
]);
/** Nodes whose children are values, never queries: not walked (a value may be a large Buffer). */
const LEAF_KINDS = new Set(['ValueNode', 'PrimitiveValueListNode']);

type Node = OperationNode & Record<string, unknown>;

interface TableRef {
  table: string;
  /** The name a qualified column uses: the alias, or the table's own name. */
  name: string;
}

const isNode = (value: unknown): value is Node =>
  value !== null && typeof value === 'object' && typeof (value as Node).kind === 'string';

const identifier = (node: unknown): string | undefined =>
  isNode(node) && node.kind === 'IdentifierNode' ? (node.name as string) : undefined;

function tableName(node: unknown): string | undefined {
  if (!isNode(node) || node.kind !== 'TableNode') return undefined;
  return identifier((node.table as Node).identifier);
}

function tableRef(node: unknown): TableRef | undefined {
  if (!isNode(node)) return undefined;
  if (node.kind === 'AliasNode') {
    const table = tableName(node.node);
    const alias = identifier(node.alias);
    return table && alias ? { table, name: alias } : undefined;
  }
  const table = tableName(node);
  return table ? { table, name: table } : undefined;
}

/** The tables a query reads or writes at its own level: from, joins, using, update target, into. */
function tablesOf(query: Node): TableRef[] {
  const nodes: unknown[] = [];
  for (const key of ['from', 'using']) {
    const list = query[key] as Node | undefined;
    if (list) nodes.push(...((list.froms ?? list.tables ?? []) as unknown[]));
  }
  for (const key of ['table', 'into']) if (query[key]) nodes.push(query[key]);
  for (const join of (query.joins ?? []) as Node[]) nodes.push(join.table);
  return nodes.map(tableRef).filter((ref): ref is TableRef => ref !== undefined);
}

/** The terms of a where joined by AND, parentheses removed; an OR stays one term. */
function conjuncts(node: unknown): Node[] {
  if (!isNode(node)) return [];
  if (node.kind === 'AndNode') return [...conjuncts(node.left), ...conjuncts(node.right)];
  if (node.kind === 'ParensNode') return conjuncts(node.node);
  return [node];
}

/** The column a term's side names, with its table qualifier when it has one. */
function columnOf(node: unknown): { column: string; qualifier?: string } | undefined {
  if (!isNode(node)) return undefined;
  if (node.kind === 'ColumnNode') {
    const column = identifier(node.column);
    return column ? { column } : undefined;
  }
  if (node.kind === 'ReferenceNode') {
    const column = isNode(node.column) ? identifier(node.column.column) : undefined;
    if (!column) return undefined;
    const qualifier = tableName(node.table);
    return qualifier ? { column, qualifier } : { column };
  }
  return undefined;
}

/** Whether a term is `<ref's scope column> = <value>`, the column bare or qualified by the ref's name. */
function filters(term: Node, ref: TableRef, column: string): boolean {
  if (term.kind !== 'BinaryOperationNode') return false;
  const operator = term.operator as Node;
  if (operator.kind !== 'OperatorNode' || operator.operator !== '=') return false;
  const sides: [unknown, unknown][] = [
    [term.leftOperand, term.rightOperand],
    [term.rightOperand, term.leftOperand],
  ];
  return sides.some(([side, other]) => {
    const named = columnOf(side);
    return (
      named !== undefined &&
      named.column === column &&
      (named.qualifier === undefined || named.qualifier === ref.name) &&
      isNode(other) &&
      other.kind === 'ValueNode'
    );
  });
}

function checkQuery(query: Node, scoped: Readonly<Record<string, string>>): void {
  for (const ref of tablesOf(query)) {
    const column = scoped[ref.table];
    if (column === undefined) continue;

    if (query.kind === 'InsertQueryNode') {
      const columns = ((query.columns ?? []) as Node[]).map((c) => identifier(c.column));
      if (!columns.includes(column))
        throw new UserScopeError(`insert into ${ref.table} must set ${column}`);
      continue;
    }
    if (query.kind === 'UpdateQueryNode') {
      for (const update of (query.updates ?? []) as Node[]) {
        if (columnOf(update.column)?.column === column)
          throw new UserScopeError(`update of ${ref.table} may not change ${column}`);
      }
    }
    const where = (query.where as Node | undefined)?.where;
    if (!conjuncts(where).some((term) => filters(term, ref, column)))
      throw new UserScopeError(
        `query on ${ref.table} (as ${ref.name}) must filter on ${column} = <value>, joined by and`,
      );
  }
}

/** Every query node in the tree, the root and its subqueries alike. */
function* queries(node: unknown): Generator<Node> {
  if (Array.isArray(node)) {
    for (const item of node) yield* queries(item);
    return;
  }
  if (!isNode(node) || LEAF_KINDS.has(node.kind)) return;
  if (QUERY_KINDS.has(node.kind)) yield node;
  for (const value of Object.values(node)) {
    if (value !== null && typeof value === 'object') yield* queries(value);
  }
}

/**
 * A Kysely plugin that refuses, before it is sent, any query on a per-user table that does not
 * filter on that table's user column with `=` and a value, joined to the rest of the where by AND.
 * A raw `sql` query is refused: its text cannot be checked. Per-user repositories run every query
 * through it (`userScoped`), so a forgotten filter fails in tests and in production alike, instead
 * of reading another user's rows.
 */
export class UserScopeGuard implements KyselyPlugin {
  constructor(private readonly scoped: Readonly<Record<string, string>> = USER_SCOPED_TABLES) {}

  transformQuery({ node }: PluginTransformQueryArgs): RootOperationNode {
    if (node.kind === 'RawNode')
      throw new UserScopeError('per-user repositories use the query builder, never a raw query');
    for (const query of queries(node)) checkQuery(query, this.scoped);
    return node;
  }

  async transformResult({ result }: PluginTransformResultArgs): Promise<QueryResult<UnknownRow>> {
    return result;
  }
}

/** The database handle every per-user repository uses (data rule 7). */
export function userScoped(db: Database): Database {
  return db.withPlugin(new UserScopeGuard());
}

/**
 * The plain handle, named for the one use rule 7 allows it here: the site owner's counts
 * (`modules/stats`), which read every user's rows to count them and return no row of anyone's. A
 * test (`across-all-users.spec.ts`) fails when any other file uses it; a new use is a change to
 * data rule 7, reviewed as one.
 */
export function acrossAllUsers(db: Database): Database {
  return db;
}
