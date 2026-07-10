import { describe, expect, it } from "vitest";
import { formatRelativeTime } from "./ConversationSidebar.jsx";

describe("conversation sidebar", () => {
  it("formats recent timestamps compactly", () => {
    const now = Date.parse("2026-07-10T12:00:00Z");

    expect(formatRelativeTime("2026-07-10T11:59:45Z", now)).toBe("Just now");
    expect(formatRelativeTime("2026-07-10T11:45:00Z", now)).toBe("15m ago");
    expect(formatRelativeTime("2026-07-09T12:00:00Z", now)).toBe("1d ago");
  });
});
