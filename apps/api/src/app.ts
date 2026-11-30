import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Config } from './config.js';
import type { Database } from './db/database.js';
import { errorHandler } from './http/problems.js';
import { registerSession } from './http/session.js';
import { auditRoutes } from './modules/audit.routes.js';
import { authRoutes } from './modules/auth.routes.js';
import { invitationRoutes } from './modules/invitations.routes.js';
import { memberRoutes } from './modules/members.routes.js';
import { orgRoutes } from './modules/orgs.routes.js';
import { projectRoutes } from './modules/projects.routes.js';
import { taskRoutes } from './modules/tasks.routes.js';

export const buildApp = async (config: Config, db: Database): Promise<FastifyInstance> => {
  const app = Fastify({
    logger:
      config.LOG_LEVEL === 'silent'
        ? false
        : { level: config.LOG_LEVEL, redact: ['req.headers.cookie', 'res.headers["set-cookie"]'] },
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  // Zod schemas from @saas/shared validate requests, serialize responses (stripping anything not
  // in the contract) AND generate the OpenAPI document.
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);

  await app.register(helmet, { contentSecurityPolicy: false }); // JSON API; CSP is set by the web tier
  await app.register(cookie);
  await app.register(rateLimit, { max: config.NODE_ENV === 'test' ? 100_000 : 300, timeWindow: '1 minute' });
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'SaaS Platform API',
        version: '1.0.0',
        description:
          'Multi-tenant REST API. Tenant-scoped resources live under `/orgs/{slug}`. Errors use RFC 9457 `application/problem+json`. Auth is a session cookie (`POST /auth/login`).',
      },
      servers: [{ url: '/api' }],
    },
    transform: jsonSchemaTransform,
  });

  const session = registerSession(app, {
    secret: config.SESSION_SECRET,
    ttlDays: config.SESSION_TTL_DAYS,
    secure: config.COOKIE_SECURE,
  });

  await app.register(
    async (api) => {
      await api.register(swaggerUi, { routePrefix: '/docs' });
      api.get(
        '/health',
        { schema: { hide: true, response: { 200: z.object({ status: z.literal('ok') }) } } },
        async () => {
          await db.ping();
          return { status: 'ok' as const };
        },
      );
      const deps = { db, session, authRateLimit: config.NODE_ENV === 'test' ? 100_000 : 10 };
      for (const routes of [
        authRoutes,
        orgRoutes,
        memberRoutes,
        invitationRoutes,
        projectRoutes,
        taskRoutes,
        auditRoutes,
      ]) {
        await api.register(routes, deps);
      }
    },
    { prefix: '/api' },
  );

  return app;
};
