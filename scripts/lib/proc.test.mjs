import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { waitForHttp, ensureConfig } from "./proc.mjs";

test("waitForHttp: true when server answers", async () => {
  const srv = http.createServer((_, r) => r.end("ok"));
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const ok = await waitForHttp(`http://127.0.0.1:${srv.address().port}/`, 2000);
  srv.close();
  assert.equal(ok, true);
});
test("waitForHttp: false after timeout on dead port", async () => {
  const srv = http.createServer(); await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { port } = srv.address(); await new Promise((r) => srv.close(r));
  assert.equal(await waitForHttp(`http://127.0.0.1:${port}/`, 300), false);
});
test("ensureConfig: creates once, never overwrites", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-setup-"));
  fs.writeFileSync(path.join(root, "nexus.config.example.json"), '{"port":8800}');
  assert.equal(ensureConfig(root), "created");
  fs.writeFileSync(path.join(root, "nexus.config.json"), '{"port":1234}');
  assert.equal(ensureConfig(root), "exists");
  assert.equal(fs.readFileSync(path.join(root, "nexus.config.json"), "utf8"), '{"port":1234}');
});
test("ensureConfig: missing template throws a message naming the fix", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "nexus-setup-"));
  assert.throws(() => ensureConfig(root), /nexus\.config\.example\.json/);
});
