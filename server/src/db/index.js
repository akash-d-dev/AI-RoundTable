import { MemoryStore } from "./memory-store.js";

export function createStore() {
  return new MemoryStore();
}
