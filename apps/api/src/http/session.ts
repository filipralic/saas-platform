import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import jwt from 'jsonwebtoken';
import { unauthorized } from './problems.js';

export const SESSION_COOKIE = 'sid';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string | null;
  }
}

export interface SessionOptions {
  secret: string;
  ttlDays: number;
  secure: boolean;
}

/**
 * Sessions are a signed JWT in an httpOnly cookie: JavaScript (and therefore XSS) can't read it.
 *
 * CSRF: the cookie is SameSite=Lax, and every state-changing request must carry a JSON body
 * (enforced below). Browsers can't send cross-site JSON without a CORS preflight, which this API
 * never approves, so a malicious page cannot forge requests with the user's cookie.
 */
export const registerSession = (app: FastifyInstance, opts: SessionOptions) => {
  app.decorateRequest('userId', null);

  app.addHook('onRequest', async (req) => {
    const method = req.method.toUpperCase();
    if (['POST', 'PUT', 'PATCH'].includes(method) && !req.headers['content-type']?.startsWith('application/json')) {
      throw Object.assign(new Error('State-changing requests must use application/json'), { statusCode: 415 });
    }
    const token = req.cookies[SESSION_COOKIE];
    if (!token) return;
    try {
      const payload = jwt.verify(token, opts.secret, { algorithms: ['HS256'] });
      if (typeof payload !== 'string' && payload.sub) req.userId = payload.sub;
    } catch {
      // expired/invalid cookie: treat as anonymous
    }
  });

  return {
    signIn(reply: FastifyReply, userId: string) {
      const token = jwt.sign({}, opts.secret, { subject: userId, expiresIn: `${opts.ttlDays}d`, algorithm: 'HS256' });
      reply.setCookie(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: opts.secure,
        path: '/',
        maxAge: opts.ttlDays * 86_400,
      });
    },
    signOut(reply: FastifyReply) {
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
    },
  };
};

export const requireUser = (req: FastifyRequest): string => {
  if (!req.userId) throw unauthorized();
  return req.userId;
};
