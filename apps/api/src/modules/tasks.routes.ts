import {
  canDeleteTask,
  createTaskSchema,
  listTasksQuerySchema,
  pageOf,
  taskSchema,
  updateTaskSchema,
} from '@saas/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { decodeCursor, pageFrom } from '../http/pagination.js';
import { forbidden, notFound } from '../http/problems.js';
import { withTenant } from '../http/tenant.js';
import type { Deps } from './deps.js';
import { toTask, type TaskRow } from './mappers.js';

const params = z.object({ slug: z.string() });
const projectParams = params.extend({ projectId: z.uuid() });
const taskParams = params.extend({ taskId: z.uuid() });
const COLUMNS = 'id, project_id, title, description, status, priority, assignee_id, created_by, created_at, updated_at';

export const taskRoutes: FastifyPluginAsyncZod<Deps> = async (app, { db }) => {
  app.get(
    '/orgs/:slug/projects/:projectId/tasks',
    {
      schema: {
        tags: ['tasks'],
        summary: 'List tasks with filtering and cursor pagination',
        params: projectParams,
        querystring: listTasksQuerySchema,
        response: { 200: pageOf(taskSchema) },
      },
    },
    (req) =>
      withTenant(db, req, 'task:read', async ({ tx, org }) => {
        const project = await tx.one('SELECT 1 FROM projects WHERE org_id = $1 AND id = $2', [
          org.id,
          req.params.projectId,
        ]);
        if (!project) throw notFound('Project not found');

        const q = req.query;
        const where = ['org_id = $1', 'project_id = $2'];
        const values: unknown[] = [org.id, req.params.projectId];
        const add = (sql: string, value: unknown) => {
          values.push(value);
          where.push(sql.replace('?', `$${values.length}`));
        };
        if (q.status) add('status = ?', q.status);
        if (q.assigneeId) add('assignee_id = ?', q.assigneeId);
        if (q.q) add('title ILIKE ?', `%${q.q.replace(/[%_\\]/g, '\\$&')}%`);

        const desc = q.sort === '-createdAt';
        const cursor = decodeCursor(q.cursor);
        if (cursor) {
          values.push(cursor.createdAt, cursor.id);
          where.push(
            `(created_at, id) ${desc ? '<' : '>'} ($${values.length - 1}::timestamptz, $${values.length}::uuid)`,
          );
        }
        values.push(q.limit + 1);
        const rows = await tx.query<TaskRow>(
          `SELECT ${COLUMNS} FROM tasks WHERE ${where.join(' AND ')}
            ORDER BY created_at ${desc ? 'DESC' : 'ASC'}, id ${desc ? 'DESC' : 'ASC'}
            LIMIT $${values.length}`,
          values,
        );
        return pageFrom(rows, q.limit, toTask);
      }),
  );

  app.post(
    '/orgs/:slug/projects/:projectId/tasks',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Create a task',
        params: projectParams,
        body: createTaskSchema,
        response: { 201: taskSchema },
      },
    },
    async (req, reply) => {
      const task = await withTenant(db, req, 'task:create', async ({ tx, org, userId }) => {
        // Composite FKs reject a project or assignee from another tenant (-> 422).
        const row = await tx.one<TaskRow>(
          `INSERT INTO tasks (org_id, project_id, title, description, status, priority, assignee_id, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLUMNS}`,
          [
            org.id,
            req.params.projectId,
            req.body.title,
            req.body.description,
            req.body.status,
            req.body.priority,
            req.body.assigneeId,
            userId,
          ],
        );
        return toTask(row!);
      });
      return reply.code(201).send(task);
    },
  );

  app.patch(
    '/orgs/:slug/tasks/:taskId',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Update a task',
        params: taskParams,
        body: updateTaskSchema,
        response: { 200: taskSchema },
      },
    },
    (req) =>
      withTenant(db, req, 'task:update', async ({ tx, org }) => {
        const fields = {
          title: 'title',
          description: 'description',
          status: 'status',
          priority: 'priority',
          assigneeId: 'assignee_id',
        } as const;
        const sets: string[] = [];
        const values: unknown[] = [org.id, req.params.taskId];
        for (const [key, column] of Object.entries(fields) as [keyof typeof fields, string][]) {
          if (req.body[key] !== undefined) {
            values.push(req.body[key]);
            sets.push(`${column} = $${values.length}`);
          }
        }
        const row = await tx.one<TaskRow>(
          `UPDATE tasks SET ${[...sets, 'updated_at = now()'].join(', ')}
            WHERE org_id = $1 AND id = $2 RETURNING ${COLUMNS}`,
          values,
        );
        if (!row) throw notFound('Task not found');
        return toTask(row);
      }),
  );

  app.delete(
    '/orgs/:slug/tasks/:taskId',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Delete a task (members: own tasks only)',
        params: taskParams,
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      await withTenant(db, req, 'task:read', async (ctx) => {
        const task = await ctx.tx.one<{ created_by: string; title: string }>(
          'SELECT created_by, title FROM tasks WHERE org_id = $1 AND id = $2',
          [ctx.org.id, req.params.taskId],
        );
        if (!task) throw notFound('Task not found');
        if (!canDeleteTask(ctx.role, ctx.userId, { createdBy: task.created_by })) {
          throw forbidden('You can only delete tasks you created');
        }
        await ctx.tx.query('DELETE FROM tasks WHERE org_id = $1 AND id = $2', [ctx.org.id, req.params.taskId]);
        await ctx.audit('task.deleted', 'task', req.params.taskId, { title: task.title });
      });
      return reply.code(204).send(null);
    },
  );
};
