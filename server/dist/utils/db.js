"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.prisma = exports.isUsingEmbeddedStore = void 0;
const path_1 = __importDefault(require("path"));
const dotenv_1 = __importDefault(require("dotenv"));
const client_1 = require("@prisma/client");
const embeddedStore_1 = require("./embeddedStore");
dotenv_1.default.config();
dotenv_1.default.config({ path: path_1.default.resolve(__dirname, '../../.env') });
exports.isUsingEmbeddedStore = process.env.USE_EMBEDDED_DB === 'true' || !process.env.DATABASE_URL?.trim();
const globalForPrisma = global;
function instantiateClient() {
    if (exports.isUsingEmbeddedStore) {
        if (process.env.NODE_ENV !== 'test') {
            console.log('[Manufacturing ERP] DATABASE_URL not set — running with Embedded Showcase Store (/tmp persisted).');
        }
        return (0, embeddedStore_1.createEmbeddedPrismaClient)();
    }
    return new client_1.PrismaClient({
        log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
}
exports.prisma = globalForPrisma.prisma || instantiateClient();
if (process.env.NODE_ENV !== 'production' || exports.isUsingEmbeddedStore) {
    globalForPrisma.prisma = exports.prisma;
}
