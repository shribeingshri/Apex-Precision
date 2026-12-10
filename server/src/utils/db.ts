import path from 'path';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { createEmbeddedPrismaClient } from './embeddedStore';

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const isUsingEmbeddedStore =
  process.env.USE_EMBEDDED_DB === 'true' || !process.env.DATABASE_URL?.trim();

const globalForPrisma = global as unknown as { prisma: PrismaClient };

function instantiateClient(): PrismaClient {
  if (isUsingEmbeddedStore) {
    if (process.env.NODE_ENV !== 'test') {
      console.log(
        '[Manufacturing ERP] DATABASE_URL not set — running with Embedded Showcase Store (/tmp persisted).'
      );
    }
    return createEmbeddedPrismaClient() as unknown as PrismaClient;
  }

  return new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

export const prisma: PrismaClient = globalForPrisma.prisma || instantiateClient();

if (process.env.NODE_ENV !== 'production' || isUsingEmbeddedStore) {
  globalForPrisma.prisma = prisma;
}
