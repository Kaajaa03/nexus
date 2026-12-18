import { test } from "node:test";
import assert from "node:assert/strict";
import { launcher } from "./pc.mjs";

test("launcher: windows uses wsl with bash -s and the command", () => {
  const l = launcher("win32", null, "start");
  assert.equal(l.cmd, "wsl");
  assert.deepEqual(l.args, ["-e", "bash", "-s", "--", "start"]);
});
test("launcher: windows with distro adds -d", () => {
  assert.deepEqual(launcher("win32", "Ubuntu", "status").args, ["-d", "Ubuntu", "-e", "bash", "-s", "--", "status"]);
});
test("launcher: linux and mac run bash directly", () => {
  for (const p of ["linux", "darwin"]) {
    const l = launcher(p, null, "setup");
    assert.equal(l.cmd, "bash");
    assert.deepEqual(l.args, ["-s", "--", "setup"]);
  }
});
test("launcher: unknown command throws", () => {
  assert.throws(() => launcher("linux", null, "rm-rf"), /Unbekannter Befehl/);
});
test("launcher: instance dir goes as argument, not via env (wsl.exe reicht Env nicht nach innen)", () => {
  assert.deepEqual(launcher("win32", "Ubuntu", "start", "/home/user/paperclip-nexus").args, ["-d", "Ubuntu", "-e", "bash", "-s", "--", "start", "/home/user/paperclip-nexus"]);
  assert.deepEqual(launcher("linux", null, "start", "/x/y").args, ["-s", "--", "start", "/x/y"]);
  assert.deepEqual(launcher("win32", null, "setup").args, ["-e", "bash", "-s", "--", "setup"]);
});

import { interactive } from "./pc.mjs";
test("interactive: script is copied first, then run with a real terminal (stdin not used for the script)", () => {
  const i = interactive("win32", "Ubuntu", "login");
  assert.equal(i.install.cmd, "wsl");
  assert.deepEqual(i.install.args.slice(0, 4), ["-d", "Ubuntu", "-e", "bash"]);
  assert.match(i.install.args.join(" "), /cat > /);
  assert.ok(i.run.args.join(" ").endsWith("/paperclip.sh login"));
  assert.ok(!i.run.args.includes("-s"));
});
test("interactive: linux uses bash directly", () => {
  assert.equal(interactive("linux", null, "login").run.cmd, "bash");
});
