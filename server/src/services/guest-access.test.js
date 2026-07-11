import { describe, expect, it } from "vitest";
import {
  GuestAccessError,
  GuestAccessService,
  calculateMeshHits,
  hashClientIp,
  normalizeClientIp,
  resolveClientIp,
} from "./guest-access.js";

class AtomicFakeRepository {
  constructor() {
    this.usage = new Map();
    this.queue = Promise.resolve();
  }

  async getGuestMeshUsage(ipHash) {
    await this.queue;
    return this.usage.get(ipHash) ?? 0;
  }

  reserveGuestMeshHits(ipHash, cost, limit) {
    return this.#atomic(() => {
      const used = this.usage.get(ipHash) ?? 0;
      if (cost > limit || used + cost > limit) return null;
      this.usage.set(ipHash, used + cost);
      return used + cost;
    });
  }

  releaseGuestMeshHits(ipHash, cost) {
    return this.#atomic(() => {
      const used = Math.max(0, (this.usage.get(ipHash) ?? 0) - cost);
      this.usage.set(ipHash, used);
      return used;
    });
  }

  #atomic(operation) {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

function socketRequest(ip = "203.0.113.9", headers = {}) {
  return { headers, raw: { socket: { remoteAddress: ip } } };
}

describe("guest Mesh-hit calculation", () => {
  it("matches the participant rounds plus organizer calculation", () => {
    expect(calculateMeshHits(3, 2)).toBe(10);
    expect(calculateMeshHits(["one", "two"], 1)).toBe(5);
  });
});

describe("guest client identity", () => {
  it("normalizes IPv4 and IPv4-mapped IPv6 to the same identity", () => {
    expect(normalizeClientIp("203.0.113.9")).toBe("203.0.113.9");
    expect(normalizeClientIp("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(normalizeClientIp("0:0:0:0:0:ffff:cb00:7109")).toBe("203.0.113.9");
  });

  it("groups IPv6 temporary addresses by their /64 prefix", () => {
    expect(normalizeClientIp("2001:db8:12:34::1")).toBe("2001:db8:12:34::/64");
    expect(normalizeClientIp("2001:0db8:0012:0034:abcd::99")).toBe("2001:db8:12:34::/64");
  });

  it("rejects malformed, multi-value, and zone-scoped addresses", () => {
    expect(normalizeClientIp("203.0.113.9, 10.0.0.1")).toBeNull();
    expect(normalizeClientIp("not-an-ip")).toBeNull();
    expect(normalizeClientIp("fe80::1%lo0")).toBeNull();
  });

  it("uses Railway X-Real-IP and ignores spoofable forwarded metadata when Real-IP is present", () => {
    const request = socketRequest("10.0.0.2", {
      "x-real-ip": "198.51.100.7",
      "x-forwarded-for": "203.0.113.200",
    });
    expect(resolveClientIp(request, "railway")).toBe("198.51.100.7");
    expect(resolveClientIp(request, "socket")).toBe("10.0.0.2");
  });

  it("falls back to X-Forwarded-For for Render-style proxies without X-Real-IP", () => {
    const request = socketRequest("10.0.0.2", {
      "x-forwarded-for": "203.0.113.55, 10.0.0.1",
    });
    expect(resolveClientIp(request, "railway")).toBe("203.0.113.55");
    expect(resolveClientIp(request, "render")).toBe("203.0.113.55");
  });

  it("produces stable, secret-scoped hashes", () => {
    const first = hashClientIp("203.0.113.9", "secret-one");
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(hashClientIp("203.0.113.9", "secret-one")).toBe(first);
    expect(hashClientIp("203.0.113.9", "secret-two")).not.toBe(first);
  });
});

describe("GuestAccessService", () => {
  it("reports usage and admits reservations through the exact limit", async () => {
    const repository = new AtomicFakeRepository();
    const service = new GuestAccessService({ repository, limit: 10, ipHashSecret: "quota-secret" });
    const request = socketRequest();

    expect(await service.getAccess(request)).toEqual({ limit: 10, used: 0, remaining: 10, unit: "mesh_hits" });
    const first = await service.reserve(request, 6);
    expect(first).toMatchObject({ limit: 10, used: 6, remaining: 4, required: 6 });
    expect(await service.reserve(request, 4)).toMatchObject({ used: 10, remaining: 0 });

    await expect(service.reserve(request, 1)).rejects.toMatchObject({
      statusCode: 429,
      code: "GUEST_MESH_QUOTA_EXCEEDED",
      details: { limit: 10, used: 10, remaining: 0, required: 1, loginRequired: true },
    });
  });

  it("releases a pre-scheduling reservation without going below zero", async () => {
    const repository = new AtomicFakeRepository();
    const service = new GuestAccessService({ repository, limit: 10, ipHashSecret: "quota-secret" });
    const reservation = await service.reserve(socketRequest(), 7);
    expect(await service.release(reservation.ipHash, 4)).toMatchObject({ used: 3, remaining: 7 });
    expect(await service.release(reservation.ipHash, 9)).toMatchObject({ used: 0, remaining: 10 });
  });

  it("keeps different IP quotas separate and never sends raw IPs to storage", async () => {
    const repository = new AtomicFakeRepository();
    const service = new GuestAccessService({ repository, limit: 10, ipHashSecret: "quota-secret" });
    await service.reserve(socketRequest("203.0.113.1"), 8);
    expect((await service.reserve(socketRequest("203.0.113.2"), 5)).used).toBe(5);
    expect([...repository.usage.keys()]).toHaveLength(2);
    expect([...repository.usage.keys()].every((key) => /^[a-f0-9]{64}$/.test(key))).toBe(true);
    expect([...repository.usage.keys()]).not.toContain("203.0.113.1");
  });

  it("serializes competing reservations so their combined cost cannot exceed the limit", async () => {
    const repository = new AtomicFakeRepository();
    const service = new GuestAccessService({ repository, limit: 10, ipHashSecret: "quota-secret" });
    const results = await Promise.allSettled([
      service.reserve(socketRequest(), 6),
      service.reserve(socketRequest(), 6),
    ]);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results.filter(({ status }) => status === "rejected")).toHaveLength(1);
    expect((await service.getAccess(socketRequest())).used).toBe(6);
  });

  it("fails closed for a missing trusted identity or quota repository outage", async () => {
    const missingIdentity = new GuestAccessService({
      repository: new AtomicFakeRepository(),
      limit: 10,
      ipHashSecret: "quota-secret",
      clientIpSource: "railway",
    });
    await expect(missingIdentity.getAccess(socketRequest())).rejects.toMatchObject({
      statusCode: 503,
      code: "GUEST_QUOTA_UNAVAILABLE",
    });

    const unavailable = new GuestAccessService({
      repository: { getGuestMeshUsage: async () => { throw new Error("database offline"); } },
      limit: 10,
      ipHashSecret: "quota-secret",
    });
    await expect(unavailable.getAccess(socketRequest())).rejects.toBeInstanceOf(GuestAccessError);
    await expect(unavailable.getAccess(socketRequest())).rejects.toMatchObject({
      statusCode: 503,
      code: "GUEST_QUOTA_UNAVAILABLE",
    });
  });
});
