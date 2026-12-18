import { test } from "node:test";
import assert from "node:assert/strict";
import { planOrg } from "./org.mjs";

const a = (name, reportsTo, role = "general") => ({ name, role, reportsTo });

test("planOrg: parents come before children", () => {
  const plan = planOrg({ company: { name: "X" }, agents: [a("Coder", "Architekt", "engineer"), a("Architekt", "Boss", "cto"), a("Boss", null, "ceo")] });
  assert.deepEqual(plan.map((x) => x.name), ["Boss", "Architekt", "Coder"]);
});
test("planOrg: unknown parent throws and names it", () => {
  assert.throws(() => planOrg({ company: { name: "X" }, agents: [a("A", "Ghost")] }), /Ghost/);
});
test("planOrg: cycle throws", () => {
  assert.throws(() => planOrg({ company: { name: "X" }, agents: [a("A", "B"), a("B", "A")] }), /Zyklus/);
});
test("planOrg: duplicate names throw", () => {
  assert.throws(() => planOrg({ company: { name: "X" }, agents: [a("A", null), a("A", null)] }), /doppelt/);
});
test("planOrg: invalid role throws", () => {
  assert.throws(() => planOrg({ company: { name: "X" }, agents: [a("A", null, "wizard")] }), /wizard/);
});
test("planOrg: shipped default template is valid and has one root", async () => {
  const fs = await import("node:fs");
  const t = JSON.parse(fs.readFileSync(new URL("../../orgs/default.json", import.meta.url), "utf8"));
  const plan = planOrg(t);
  assert.ok(plan.length >= 8);
  assert.equal(plan.filter((x) => !x.reportsTo).length, 1);
});

const A = (name, allowedTools, role = "general") => ({ name, role, reportsTo: null, allowedTools });

test("planOrg: bekannte Werkzeugnamen werden akzeptiert", () => {
  const plan = planOrg({ company: { name: "X" }, agents: [A("A", ["Read", "Grep", "Glob", "Edit", "Write", "WebSearch", "WebFetch"])] });
  assert.deepEqual(plan[0].allowedTools, ["Read", "Grep", "Glob", "Edit", "Write", "WebSearch", "WebFetch"]);
});
test("planOrg: unbekannter Werkzeugname wirft Fehler mit Name", () => {
  assert.throws(() => planOrg({ company: { name: "X" }, agents: [A("A", ["Read", "Shell"])] }), /Shell/);
});
test("planOrg: nacktes Bash ist verboten", () => {
  assert.throws(() => planOrg({ company: { name: "X" }, agents: [A("A", ["Bash"])] }), /Bash/);
});
test("planOrg: eingeschränktes Bash-Muster ist erlaubt", () => {
  planOrg({ company: { name: "X" }, agents: [A("A", ["Bash(ls:*)"])] });
});
test("planOrg: fullAccess muss boolean sein", () => {
  assert.throws(() => planOrg({ company: { name: "X" }, fullAccess: "ja", agents: [] }), /fullAccess/);
  planOrg({ company: { name: "X" }, fullAccess: true, agents: [] });
});
test("planOrg: shipped default template hat fullAccess: true", async () => {
  const fs = await import("node:fs");
  const t = JSON.parse(fs.readFileSync(new URL("../../orgs/default.json", import.meta.url), "utf8"));
  assert.equal(t.fullAccess, true);
});
test("planOrg: allowedTools muss String-Array sein", () => {
  assert.throws(() => planOrg({ company: { name: "X" }, agents: [A("A", "Read")] }), /String-Liste/);
  assert.throws(() => planOrg({ company: { name: "X" }, agents: [A("A", [42])] }), /String-Liste/);
});
test("planOrg: shipped default template hat nur erlaubte Tools und kein nacktes Bash", async () => {
  const fs = await import("node:fs");
  const t = JSON.parse(fs.readFileSync(new URL("../../orgs/default.json", import.meta.url), "utf8"));
  planOrg(t);
  for (const a of t.agents) for (const tool of a.allowedTools ?? []) assert.notEqual(tool, "Bash");
});
