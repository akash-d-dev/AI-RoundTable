import { config } from "../config.js";
import { MemoryStore } from "./memory-store.js";
import { PrismaStore } from "./prisma-store.js";

export function createStore() {
  if (config.databaseUrl) {
    return new PrismaStore();
  }

  return new MemoryStore();
}
