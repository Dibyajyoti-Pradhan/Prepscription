/**
 * MongoDB access via Mongoose.
 *
 * One shared connection per process. Mongoose buffers operations until the
 * connection is ready, so models can be imported eagerly. We disable command
 * buffering timeouts' surprises by connecting before the server starts
 * listening (see server.js).
 */
import mongoose from 'mongoose';
import { config } from '../config/index.js';
import { logger } from '../config/logger.js';

mongoose.set('strictQuery', true);

export async function connectDb() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  mongoose.connection.on('error', (err) => logger.error({ err }, 'mongodb connection error'));
  await mongoose.connect(config.mongo.uri, { dbName: config.mongo.db });
  logger.info({ uri: config.mongo.uri, db: config.mongo.db }, 'mongodb connected');
  return mongoose.connection;
}

export async function closeDb() {
  await mongoose.connection.close();
}

export { mongoose };
