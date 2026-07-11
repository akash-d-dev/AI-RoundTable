import { describe, expect, it } from "vitest";
import { parseJsonResult, safeJsonParse } from "./json.js";

describe("JSON parsing", () => {
  it("parses plain and fenced JSON", () => {
    expect(parseJsonResult('{"ok":true}')).toMatchObject({ success: true, value: { ok: true } });
    expect(parseJsonResult('```json\n{"ok":true}\n```')).toMatchObject({ success: true, value: { ok: true } });
  });

  it("reports malformed JSON instead of pretending it is an empty object", () => {
    const malformed = '{"newInsight":"Insight."] ,"changedPosition":false}';

    expect(parseJsonResult(malformed).success).toBe(false);
    expect(safeJsonParse(malformed, null)).toBeNull();
  });
});
