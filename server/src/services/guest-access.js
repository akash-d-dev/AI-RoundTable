import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { estimateMeshCalls } from "../../../shared/contracts.js";

export class GuestAccessError extends Error {
  constructor(statusCode, code, message, details = {}, options = {}) {
    super(message, options);
    this.name = "GuestAccessError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  toResponseBody() {
    return { code: this.code, ...this.details };
  }
}

export function calculateMeshHits(models, rounds) {
  const modelCount = Array.isArray(models) ? models.length : models;
  if (!Number.isInteger(modelCount) || modelCount < 1) {
    throw new TypeError("Model count must be a positive integer");
  }
  if (!Number.isInteger(rounds) || rounds < 0) {
    throw new TypeError("Rounds must be a non-negative integer");
  }
  return estimateMeshCalls(modelCount, rounds);
}

function normalizeIpv4(value) {
  const octets = value.split(".");
  if (octets.length !== 4) return null;
  const numbers = octets.map((octet) => {
    if (!/^\d{1,3}$/.test(octet)) return NaN;
    const number = Number(octet);
    return number <= 255 ? number : NaN;
  });
  return numbers.every(Number.isInteger) ? numbers.join(".") : null;
}

function expandIpv6(value) {
  let address = value.toLowerCase();
  if (address.includes("%")) return null;

  if (address.includes(".")) {
    const separator = address.lastIndexOf(":");
    const ipv4 = normalizeIpv4(address.slice(separator + 1));
    if (separator < 0 || !ipv4) return null;
    const octets = ipv4.split(".").map(Number);
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    address = `${address.slice(0, separator)}:${high}:${low}`;
  }

  const halves = address.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;

  const groups = [
    ...left,
    ...Array.from({ length: Math.max(0, missing) }, () => "0"),
    ...right,
  ];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;
  return groups.map((group) => Number.parseInt(group, 16));
}

export function normalizeClientIp(value) {
  if (typeof value !== "string") return null;
  const address = value.trim();
  if (!address || address.includes(",") || !isIP(address)) return null;

  if (isIP(address) === 4) return normalizeIpv4(address);

  const groups = expandIpv6(address);
  if (!groups) return null;
  const isIpv4Mapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;
  if (isIpv4Mapped) {
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join(".");
  }

  // Treat an IPv6 /64 as one anonymous identity so temporary interface addresses
  // cannot trivially create fresh quota buckets.
  return `${groups.slice(0, 4).map((group) => group.toString(16)).join(":")}::/64`;
}

function firstForwardedIp(value) {
  if (typeof value !== "string") return null;
  const first = value.split(",")[0]?.trim();
  return first || null;
}

export function resolveClientIp(request, source = "socket") {
  let candidate;
  if (source === "railway") {
    candidate = request?.headers?.["x-real-ip"];
    if (Array.isArray(candidate)) candidate = null;
    // Render and some proxies omit X-Real-IP; fall back to platform X-Forwarded-For.
    if (!candidate) candidate = firstForwardedIp(request?.headers?.["x-forwarded-for"]);
  } else if (source === "render") {
    candidate = firstForwardedIp(request?.headers?.["x-forwarded-for"]);
  } else if (source === "socket") {
    candidate = request?.raw?.socket?.remoteAddress ?? request?.socket?.remoteAddress;
  } else {
    return null;
  }
  return normalizeClientIp(candidate);
}

export function hashClientIp(normalizedIp, secret) {
  if (!normalizedIp || typeof secret !== "string" || !secret) return null;
  return createHmac("sha256", secret).update(normalizedIp).digest("hex");
}

function normalizeCounter(value) {
  const number = Number(value ?? 0);
  return Number.isInteger(number) && number >= 0 ? number : 0;
}

export class GuestAccessService {
  constructor({ repository, limit = 50, ipHashSecret = "", clientIpSource = "socket" }) {
    if (!repository) throw new TypeError("Guest quota repository is required");
    if (!Number.isInteger(limit) || limit < 0) throw new TypeError("Guest Mesh-hit limit must be a non-negative integer");
    this.repository = repository;
    this.limit = limit;
    this.ipHashSecret = ipHashSecret;
    this.clientIpSource = clientIpSource;
  }

  identifyRequest(request) {
    const normalizedIp = resolveClientIp(request, this.clientIpSource);
    const ipHash = hashClientIp(normalizedIp, this.ipHashSecret);
    if (!ipHash) {
      throw new GuestAccessError(
        503,
        "GUEST_QUOTA_UNAVAILABLE",
        "Anonymous usage is temporarily unavailable.",
      );
    }
    return { ipHash };
  }

  async getAccess(request) {
    const { ipHash } = this.identifyRequest(request);
    const used = await this.#repositoryCall(() => this.repository.getGuestMeshUsage(ipHash));
    return this.#usage(normalizeCounter(used));
  }

  async reserve(request, cost) {
    if (!Number.isInteger(cost) || cost < 1) throw new TypeError("Reservation cost must be a positive integer");
    const { ipHash } = this.identifyRequest(request);
    const reserved = await this.#repositoryCall(() =>
      this.repository.reserveGuestMeshHits(ipHash, cost, this.limit),
    );
    if (reserved === null || reserved === undefined) {
      const current = await this.#repositoryCall(() => this.repository.getGuestMeshUsage(ipHash));
      const used = normalizeCounter(current);
      throw new GuestAccessError(
        429,
        "GUEST_MESH_QUOTA_EXCEEDED",
        "Anonymous Mesh-hit allowance exhausted. Log in to continue.",
        {
          limit: this.limit,
          used,
          remaining: Math.max(0, this.limit - used),
          required: cost,
          loginRequired: true,
        },
      );
    }
    return { ipHash, ...this.#usage(normalizeCounter(reserved)), required: cost };
  }

  async release(ipHash, cost) {
    if (typeof ipHash !== "string" || !ipHash || !Number.isInteger(cost) || cost < 1) {
      throw new TypeError("A hashed identity and positive reservation cost are required");
    }
    const used = await this.#repositoryCall(() => this.repository.releaseGuestMeshHits(ipHash, cost));
    return this.#usage(normalizeCounter(used));
  }

  #usage(used) {
    return {
      limit: this.limit,
      used,
      remaining: Math.max(0, this.limit - used),
      unit: "mesh_hits",
    };
  }

  async #repositoryCall(operation) {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof GuestAccessError) throw error;
      throw new GuestAccessError(
        503,
        "GUEST_QUOTA_UNAVAILABLE",
        "Anonymous usage is temporarily unavailable.",
        {},
        { cause: error },
      );
    }
  }
}
