import { existsSync } from 'node:fs';
import path from 'node:path';
import fastifyHelmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { Server } from 'socket.io';
import { closeDatabase, databaseDriver } from './db/index.js';
import { migrate } from './db/migrate.js';
import { env, isProduction } from './env.js';
import { registerRoutes } from './http/routes.js';
import { logger } from './logger.js';
import { RoomManager } from './rooms/manager.js';
import type { GameServer } from './rooms/room.js';
import { registerSockets } from './sockets/index.js';

const app = Fastify({
  logger: false,
  trustProxy: true,
});

const start = async (): Promise<void> => {
  const secureOrigin = env.PUBLIC_URL.startsWith('https://');

  await app.register(fastifyHelmet, {
    strictTransportSecurity: secureOrigin ? undefined : false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        // Only force HTTPS when the deployment is actually served over HTTPS.
        // On plain HTTP (LAN IPs, Safari on localhost) this would rewrite
        // asset URLs to https:// and leave the page blank.
        upgradeInsecureRequests: secureOrigin ? [] : null,
      },
    },
  });

  registerRoutes(app);

  const clientDir = path.resolve(process.cwd(), 'dist/client');
  if (existsSync(path.join(clientDir, 'index.html'))) {
    await app.register(fastifyStatic, { root: clientDir });
    logger.info(`Serving client from ${clientDir}`);
  } else {
    logger.warn('No built client found (dist/client). Run "npm run build:client" for production.');
  }

  const io = new Server(app.server, {
    serveClient: false,
    maxHttpBufferSize: 1e5,
  }) as unknown as GameServer;

  const rooms = new RoomManager(io, {
    minPlayers: env.MIN_PLAYERS,
    maxPlayers: 10,
    startDelaySeconds: env.START_DELAY_SECONDS,
  });

  registerSockets(io, rooms);

  app.get('/api/rooms/status', async () => ({ rooms: rooms.roomCount }));

  try {
    await migrate();
  } catch (error) {
    logger.error(
      'Database migration failed. The server will start, but persistence is disabled.',
      error,
    );
  }

  await app.listen({ port: env.PORT, host: env.HOST });
  logger.info(
    `Secret Hitler Online listening on http://${env.HOST}:${env.PORT} (${isProduction ? 'production' : env.NODE_ENV}, database: ${databaseDriver})`,
  );

  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`Received ${signal}, shutting down`);
    io.close();
    await app.close();
    await closeDatabase();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
};

start().catch((error) => {
  logger.error('Fatal startup error', error);
  process.exit(1);
});
