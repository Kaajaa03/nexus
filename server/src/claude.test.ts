import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { authStatus } from "./claude.ts";

describe.runIf(process.platform === "win32")("authStatus (Windows .cmd shims)", () => {
  it("runs a .cmd in a path with spaces and parses loggedIn", () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "nexus cl "));
    const f = path.join(d, "fake claude.cmd");
    fs.writeFileSync(f, '@echo {"loggedIn":true}\r\n');
    expect(authStatus(f).loggedIn).toBe(true);
  });
});
