import { createProjectSchema, projectSchema, updateProjectSchema } from '@saas/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { notFound, planLimit } from '../http/problems.js';
import { withTenant } from '../http/tenant.js';
import type { Deps } from './deps.js';
import { toProject } from './mappers.js';

const params = z.object({ slug: z.string() });
const projectParams = params.extend({ projectId: z.uuid() });

// Note the explicit `org_id = $1` on every query: application-level filtering AND row-level
// security. Either one alone would isolate tenants; together, a bug in one is caught by the other.
const SELECT_PROJECTS = `
  SELECT p.id, p.name, p.description, p.created_by, p.created_at,
         count(t.id) FILTER (WHERE t.status = 'todo')::int        AS todo,
         count(t.id) FILTER (WHERE t.status = 'in_progress')::int AS in_progress,
         count(t.id) FILTER (WHERE t.status = 'done')::int        AS done
    FROM projects p LEFT JOIN tasks t ON t.project_id = p.id
   WHERE p.org_id = $1`;

export const projectRoutes: FastifyPluginAsyncZod<Deps> = async (app, { db }) => {
  app.get(
    '/orgs/:slug/projects',
    {
      schema: {
        tags: ['projects'],
        summary: 'List projects with task counts',
        params,
        response: { 200: z.array(projectSchema) },
      },
    },
    (req) =>
      withTenant(db, req, 'project:read', async ({ tx, org }) =>
        (
          await tx.query<Parameters<typeof toProject>[0]>(
            `${SELECT_PROJECTS} GROUP BY p.id ORDER BY p.created_at DESC`,
            [org.id],
          )
        ).map(toProject),
      ),
  );

  app.post(
    '/orgs/:slug/projects',
    {
      schema: {
        tags: ['projects'],
        summary: 'Create a project (subject to plan limits)',
        params,
        body: createProjectSchema,
        response: { 201: projectSchema },
      },
    },
    async (req, reply) => {
      const project = await withTenant(db, req, 'project:create', async (ctx) => {
        const count = await ctx.tx.one<{ n: number }>('SELECT count(*)::int AS n FROM projects WHERE org_id = $1', [
          ctx.org.id,
        ]);
        if (count!.n >= ctx.limits.maxProjects) {
          throw planLimit(
            `The ${ctx.limits.label} plan allows ${ctx.limits.maxProjects} projects. Upgrade to add more.`,
          );
        }
        const row = await ctx.tx.one<Parameters<typeof toProject>[0]>(
          `INSERT INTO projects (org_id, name, description, created_by) VALUES ($1, $2, $3, $4)
           RETURNING id, name, description, created_by, created_at`,
          [ctx.org.id, req.body.name, req.body.description, ctx.userId],
        );
        await ctx.audit('project.created', 'project', row!.id, { name: req.body.name });
        return toProject(row!);
      });
      return reply.code(201).send(project);
    },
  );

  app.get(
    '/orgs/:slug/projects/:projectId',
    {
      schema: { tags: ['projects'], summary: 'Get a project', params: projectParams, response: { 200: projectSchema } },
    },
    (req) =>
      withTenant(db, req, 'project:read', async ({ tx, org }) => {
        const row = await tx.one<Parameters<typeof toProject>[0]>(`${SELECT_PROJECTS} AND p.id = $2 GROUP BY p.id`, [
          org.id,
          req.params.projectId,
        ]);
        if (!row) throw notFound('Project not found');
        return toProject(row);
      }),
  );

  app.patch(
    '/orgs/:slug/projects/:projectId',
    {
      schema: {
        tags: ['projects'],
        summary: 'Update a project',
        params: projectParams,
        body: updateProjectSchema,
        response: { 200: projectSchema },
      },
    },
    (req) =>
      withTenant(db, req, 'project:update', async (ctx) => {
        const rows = await ctx.tx.query(
          `UPDATE projects SET name = coalesce($3, name), description = coalesce($4, description)
            WHERE org_id = $1 AND id = $2 RETURNING id`,
          [ctx.org.id, req.params.projectId, req.body.name ?? null, req.body.description ?? null],
        );
        if (!rows.length) throw notFound('Project not found');
        await ctx.audit('project.updated', 'project', req.params.projectId, req.body);
        const row = await ctx.tx.one<Parameters<typeof toProject>[0]>(
          `${SELECT_PROJECTS} AND p.id = $2 GROUP BY p.id`,
          [ctx.org.id, req.params.projectId],
        );
        return toProject(row!);
      }),
  );

  app.delete(
    '/orgs/:slug/projects/:projectId',
    {
      schema: {
        tags: ['projects'],
        summary: 'Delete a project and its tasks',
        params: projectParams,
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      await withTenant(db, req, 'project:delete', async (ctx) => {
        const rows = await ctx.tx.query<{ name: string }>(
          'DELETE FROM projects WHERE org_id = $1 AND id = $2 RETURNING name',
          [ctx.org.id, req.params.projectId],
        );
        if (!rows.length) throw notFound('Project not found');
        await ctx.audit('project.deleted', 'project', req.params.projectId, { name: rows[0]!.name });
      });
      return reply.code(204).send(null);
    },
  );
};
