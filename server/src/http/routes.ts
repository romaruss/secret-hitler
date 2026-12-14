import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AuthError,
  emailSchema,
  loginGuest,
  nameSchema,
  passcodeSchema,
  registerEmail,
  startEmailLogin,
  verifyPasscode,
} from '../auth/service.js';
import { logger } from '../logger.js';

const startSchema = z.object({ email: emailSchema });
const registerSchema = z.object({ email: emailSchema, name: nameSchema });
const verifySchema = z.object({ email: emailSchema, code: passcodeSchema });

const firstError = (error: z.ZodError): string => {
  const issue = error.issues[0];
  return issue?.message ?? 'Invalid request';
};

export const registerRoutes = (app: FastifyInstance): void => {
  app.get('/api/health', async () => ({ ok: true }));

  app.post('/api/auth/guest', async (_request, reply) => {
    try {
      return await loginGuest();
    } catch (error) {
      if (error instanceof AuthError) {
        return reply.code(error.statusCode).send({ error: error.message });
      }
      logger.error('Guest login failed', error);
      return reply.code(500).send({ error: 'Unexpected server error' });
    }
  });

  app.post('/api/auth/start', async (request, reply) => {
    const parsed = startSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: firstError(parsed.error) });
    }
    try {
      return await startEmailLogin(parsed.data.email);
    } catch (error) {
      if (error instanceof AuthError) {
        return reply.code(error.statusCode).send({ error: error.message });
      }
      logger.error('Email login start failed', error);
      return reply.code(500).send({ error: 'Unexpected server error' });
    }
  });

  app.post('/api/auth/register', async (request, reply) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: firstError(parsed.error) });
    }
    try {
      return await registerEmail(parsed.data.email, parsed.data.name);
    } catch (error) {
      if (error instanceof AuthError) {
        return reply.code(error.statusCode).send({ error: error.message });
      }
      logger.error('Registration failed', error);
      return reply.code(500).send({ error: 'Unexpected server error' });
    }
  });

  app.post('/api/auth/verify', async (request, reply) => {
    const parsed = verifySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: firstError(parsed.error) });
    }
    try {
      return await verifyPasscode(parsed.data.email, parsed.data.code);
    } catch (error) {
      if (error instanceof AuthError) {
        return reply.code(error.statusCode).send({ error: error.message });
      }
      logger.error('Passcode verification failed', error);
      return reply.code(500).send({ error: 'Unexpected server error' });
    }
  });
};
