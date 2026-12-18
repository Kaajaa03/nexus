import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { checkNode, checkVault, checkClaude, checkPaperclip, checkPort } from "./checks.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "nexus-chk-"));

test("checkNode: old version fails and names the version", () => {
  const c = checkNode("v22.1.0");
  assert.equal(c.level, "fail");
  assert.match(c.message, /22\.1\.0/);
});
test("checkNode: 24 is ok", () => assert.equal(checkNode("v24.11.1").level, "ok"));

test("checkVault: folder with md is ok", () => {
  const d = tmp(); fs.writeFileSync(path.join(d, "a.md"), "# a");
  assert.equal(checkVault(d).level, "ok");
});
test("checkVault: missing folder fails", () => assert.equal(checkVault(path.join(tmp(), "nope")).level, "fail"));
test("checkVault: empty folder warns", () => assert.equal(checkVault(tmp()).level, "warn"));
test("checkVault: path with spaces and umlauts works", () => {
  const d = path.join(tmp(), "Müller Nutzer", "Vault"); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "n.md"), "x");
  assert.equal(checkVault(d).level, "ok");
});

test("checkClaude: no exe warns", () => assert.equal(checkClaude(null, () => ({ loggedIn: true })).level, "warn"));
test("checkClaude: logged out warns, never fails", () => assert.equal(checkClaude("x", () => ({ loggedIn: false })).level, "warn"));
test("checkClaude: throwing probe warns", () => assert.equal(checkClaude("x", () => { throw new Error("boom"); }).level, "warn"));
test("checkClaude: logged in is ok", () => assert.equal(checkClaude("x", () => ({ loggedIn: true })).level, "ok"));

test("checkPaperclip: unreachable warns", async () => {
  const c = await checkPaperclip("http://127.0.0.1:3100", async () => { throw new Error("ECONNREFUSED"); });
  assert.equal(c.level, "warn");
});
test("checkPaperclip: reachable is ok", async () => {
  const c = await checkPaperclip("http://127.0.0.1:3100", async () => ({ ok: true, status: 200 }));
  assert.equal(c.level, "ok");
});

test("checkPort: busy port warns with the port number", async () => {
  const srv = net.createServer(); await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { port } = srv.address();
  const c = await checkPort(port, "API");
  srv.close();
  assert.equal(c.level, "warn");
  assert.match(c.message, new RegExp(String(port)));
});
test("checkPort: free port is ok", async () => {
  const srv = net.createServer(); await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const { port } = srv.address(); await new Promise((r) => srv.close(r));
  assert.equal((await checkPort(port, "API")).level, "ok");
});
