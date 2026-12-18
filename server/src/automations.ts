// Automationen: Abläufe aus echten Bausteinen (Frage ans Vault, Aufgabe, Freigabe, Notiz, Agent-Auftrag) mit Verzweigungen:
// ein Schritt „Bedingung“ nimmt einen Dann-/Sonst-Zweig (flach, eine Ebene). Auslöser: manuell, Intervall, täglich, Webhook.
// Schreibende oder nach außen wirkende Schritte brauchen einen Freigabe-Schritt davor — auch in Zweigen.
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AuditInput } from "./audit.ts";

export type Trigger = { type: "manual" } | { type: "interval"; everyMinutes: number } | { type: "daily"; at: string } | { type: "webhook" };
export type Bedingung =
  | { type: "notizGefunden"; path: string }
  | { type: "antwortEnthält"; text: string }
  | { type: "letzterSchrittFehlgeschlagen" };
export type StepType = "ask" | "task" | "approve" | "note" | "issue" | "work" | "condition";
export interface AutoStep {
  type: StepType;
  question?: string; title?: string; path?: string; template?: string; agent?: string; description?: string; message?: string; cwd?: string;
  retries?: number;
  wenn?: Bedingung;
  dann?: AutoStep[];
  sonst?: AutoStep[];
}
export interface Automation { id: string; name: string; enabled: boolean; trigger: Trigger; steps: AutoStep[]; created: number; updated: number }
export interface StepLog { type: AutoStep["type"]; status: "ok" | "failed" | "waiting" | "rejected"; detail: string; t: number }
export interface AutoRun {
  id: string; automationId: string; name: string; status: "running" | "waiting" | "done" | "failed" | "rejected";
  started: number; finished?: number; cursor: number; logs: StepLog[]; error?: string; via?: "webhook";
  ctx: { date: string; answer: string; sources: string[] };
}
export interface Deps {
  ask(question: string): Promise<{ markdown: string; sources: string[] }>;
  addTask(title: string, source: string): unknown;
  writeNote(path: string, content: string): Promise<string | null>; // null = ok, sonst Fehlertext
  noteExists(path: string): Promise<boolean>; // für die Bedingung „Notiz gefunden“ (liest nur)
  createIssue(agent: string, title: string, description: string): Promise<{ ok: boolean; identifier?: string; error?: string }>;
  startWork?(title: string, description: string, agent: string | null, cwd: string | null): Promise<{ ok: boolean; taskId?: string; agent?: string | null; cwd?: string; error?: string }>;
  sleep?(ms: number): Promise<void>;
  /** Audit-Log (append-only, NEX-56): schreibende/nach außen wirkende Aktionen und Freigaben landen im Nachweis. */
  audit?(e: AuditInput): void;
}

const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Webhook-Auslöser (NEX-51): Secret je Automation, in der URL, nie in Listen oder Verlauf; localhost-only macht die Route selbst (Host-Guard).
const HOOK_COOLDOWN = 5000; // Rate-Limit: höchstens eine Auslösung pro Automation alle 5 s
const hookSecret = () => randomBytes(24).toString("base64url");
const secretOk = (want: string, got: string) => want.length === got.length && timingSafeEqual(Buffer.from(want), Buffer.from(got));
export const render = (tpl: string, ctx: { date?: string; answer?: string; sources?: string[] }) =>
  tpl.replace(/\{\{(date|answer|sources)\}\}/g, (_, k: string) => (k === "sources" ? (ctx.sources ?? []).join(", ") : String((ctx as Record<string, unknown>)[k] ?? "")));

/** Pfadregel für Vault-Notizen (schreiben und lesen): relativ, .md, kein Traversal. */
const badVaultPath = (p: string) => !p.endsWith(".md") || p.includes("..") || /^([a-zA-Z]:|[\\/])/.test(p) || p.split(/[\\/]/).some((x) => x.startsWith("."));

const MAX_BRANCH_STEPS = 8;
const COND_TYPES = ["notizGefunden", "antwortEnthält", "letzterSchrittFehlgeschlagen"] as const;

/** Prüft eine Schrittliste (Hauptablauf oder Zweig); `state.approved` trägt die Freigabe über Zweige hinweg. */
function validateSteps(steps: AutoStep[], where: (i: number) => string, state: { approved: boolean }, depth: number): string | null {
  for (const [i, s] of steps.entries()) {
    const n = where(i + 1);
    if (s.retries !== undefined && !(Number.isInteger(s.retries) && s.retries >= 0 && s.retries <= 3)) return `${n}: Wiederholungen 0 bis 3.`;
    if (s.type === "ask" && (s.question ?? "").trim().length < 3) return `${n}: Frage (mindestens 3 Zeichen) nötig.`;
    if (s.type === "task" && (s.title ?? "").trim().length < 3) return `${n}: Titel der Aufgabe nötig.`;
    if (s.type === "approve") {
      if (depth > 0) return `${n}: Freigabe gehört in den Hauptablauf, nicht in einen Zweig.`;
      state.approved = true;
    }
    if (s.type === "note") {
      if (badVaultPath(s.path ?? "")) return `${n}: Pfad muss relativ sein und auf .md enden.`;
      if (!state.approved) return `${n}: Schreiben braucht einen Freigabe-Schritt davor.`;
    }
    if (s.type === "issue") {
      if (!(s.agent ?? "").trim() || (s.title ?? "").trim().length < 3) return `${n}: Agent und Titel nötig.`;
      if (!state.approved) return `${n}: Ein Agent-Auftrag braucht einen Freigabe-Schritt davor.`;
    }
    if (s.type === "work") {
      if ((s.title ?? "").trim().length < 3) return `${n}: Titel der Aufgabe nötig.`;
      if (!state.approved) return `${n}: Ein lokaler Agent braucht einen Freigabe-Schritt davor.`;
      if ((s.cwd ?? "").trim() && !path.isAbsolute((s.cwd ?? "").trim())) return `${n}: Ordner muss ein absoluter Pfad sein.`;
    }
    if (s.type === "condition") {
      if (depth > 0) return `${n}: Verzweigungen sind eine Ebene tief (keine Bedingung in einem Zweig).`;
      const w = s.wenn;
      if (!w || !(COND_TYPES as readonly string[]).includes(w.type)) return `${n}: Bedingungstyp nötig (Notiz gefunden, Antwort enthält, letzter Schritt fehlgeschlagen).`;
      if (w.type === "notizGefunden" && badVaultPath(w.path ?? "")) return `${n}: Pfad der Bedingung muss relativ sein und auf .md enden.`;
      if (w.type === "antwortEnthält" && !(w.text ?? "").trim()) return `${n}: Text der Bedingung „Antwort enthält“ nötig.`;
      for (const [key, label] of [["dann", "Dann"], ["sonst", "Sonst"]] as const) {
        const list = s[key];
        if (list !== undefined && !Array.isArray(list)) return `${n}: Zweig „${label}“ muss eine Schrittliste sein.`;
        if ((list?.length ?? 0) > MAX_BRANCH_STEPS) return `${n}: Zweig „${label}“: höchstens ${MAX_BRANCH_STEPS} Schritte.`;
        const err = validateSteps(list ?? [], (k) => `${n}, ${label}-Zweig, Schritt ${k}`, state, depth + 1);
        if (err) return err;
      }
    }
  }
  return null;
}

export function validateAutomation(a: Automation): string | null {
  if (!a.name || !a.name.trim() || a.name.length > 80) return "Name nötig (höchstens 80 Zeichen).";
  if (!Array.isArray(a.steps) || a.steps.length === 0) return "Mindestens ein Schritt nötig.";
  if (a.steps.length > 12) return "Höchstens 12 Schritte.";
  if (a.trigger.type === "interval" && !(a.trigger.everyMinutes >= 5 && a.trigger.everyMinutes <= 10080)) return "Intervall: 5 bis 10080 Minuten.";
  if (a.trigger.type === "daily" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(a.trigger.at)) return "Uhrzeit im Format HH:MM nötig.";
  return validateSteps(a.steps, (i) => `Schritt ${i}`, { approved: false }, 0);
}

/** Ist die Automation jetzt fällig? `lastStart` = Beginn des letzten Laufs (nur Zeitplan-Läufe zählen nicht anders als manuelle). */
export function isDue(a: Automation, lastStart: number | undefined, now: Date): boolean {
  if (!a.enabled) return false;
  const t = a.trigger;
  if (t.type === "interval") return (lastStart ?? a.created) + t.everyMinutes * 60000 <= now.getTime();
  if (t.type === "daily") {
    const [h, m] = t.at.split(":").map(Number);
    const slot = new Date(now); slot.setHours(h, m, 0, 0);
    return now.getTime() >= slot.getTime() && (lastStart ?? 0) < slot.getTime() && a.created <= slot.getTime();
  }
  return false;
}

/** Lauf abgelehnt (nicht gefunden / falsches Secret / schon aktiv / aus / Rate-Limit): `status` ist der passende HTTP-Code. */
export class RunRefused extends Error { constructor(message: string, readonly status: 404 | 409 | 429) { super(message); } }

export class Automations {
  private autos: Automation[] = [];
  private hist: AutoRun[] = [];
  private hooks: Record<string, string> = {}; // Automation-ID → Secret; eigene Datei, damit Listen und Verlauf das Secret nie sehen
  private hookLast: Record<string, number> = {};
  constructor(private deps: Deps, private dir: string) {
    fs.mkdirSync(dir, { recursive: true });
    this.autos = this.load<Automation[]>("automations.json", []);
    this.hist = this.load<AutoRun[]>("automation-runs.json", []);
    this.hooks = this.load<Record<string, string>>("automation-hooks.json", {});
    for (const r of this.hist) if (r.status === "running") { r.status = "failed"; r.error = "Server wurde während des Laufs beendet."; r.finished = Date.now(); }
  }
  private load<T>(name: string, fallback: T): T { try { return JSON.parse(fs.readFileSync(path.join(this.dir, name), "utf8")) as T; } catch { return fallback; } }
  private persist() {
    fs.writeFileSync(path.join(this.dir, "automations.json"), JSON.stringify(this.autos, null, 1));
    fs.writeFileSync(path.join(this.dir, "automation-runs.json"), JSON.stringify(this.hist.slice(0, 100), null, 1));
    fs.writeFileSync(path.join(this.dir, "automation-hooks.json"), JSON.stringify(this.hooks, null, 1));
  }

  list() { return this.autos; }
  runs() { return this.hist; }
  get(id: string) { return this.autos.find((a) => a.id === id); }

  save(a: Automation): (Automation & { hookUrl?: string }) | string {
    const err = validateAutomation(a);
    if (err) return err;
    const now = Date.now();
    const { hookUrl: _weg, ...src } = a as Automation & { hookUrl?: string }; // zurückgeschicktes hookUrl nie mitablegen — das Secret lebt nur in automation-hooks.json
    const i = this.autos.findIndex((x) => x.id === src.id);
    const rec: Automation = { ...src, id: i >= 0 ? src.id : src.id || randomUUID(), name: src.name.trim(), created: i >= 0 ? this.autos[i].created : now, updated: now };
    if (i >= 0) this.autos[i] = rec; else this.autos.push(rec);
    // Secret beim ersten Webhook-Auslöser erzeugen; es verlässt die Engine genau einmal (in hookUrl). Weg vom Auslöser = Secret weg, neu = neues Secret.
    let hookUrl: string | undefined;
    if (rec.trigger.type === "webhook") {
      if (!this.hooks[rec.id]) { this.hooks[rec.id] = hookSecret(); hookUrl = this.hookPath(rec.id) ?? undefined; }
    } else delete this.hooks[rec.id];
    this.persist();
    this.deps.audit?.({ kind: "automation", what: i >= 0 ? `Automation „${rec.name}“ geändert` : `Automation „${rec.name}“ angelegt`, target: rec.id, detail: `${rec.steps.length} Schritte, Auslöser ${rec.trigger.type}${hookUrl ? ", Webhook-Secret erzeugt" : ""}` });
    return hookUrl ? { ...rec, hookUrl } : rec;
  }
  remove(id: string) {
    const a = this.autos.find((x) => x.id === id);
    const n = this.autos.length; this.autos = this.autos.filter((x) => x.id !== id); delete this.hooks[id];
    if (this.autos.length < n) this.deps.audit?.({ kind: "automation", what: `Automation „${a?.name ?? id}“ gelöscht`, target: id });
    this.persist(); return this.autos.length < n;
  }

  /** URL-Pfad des Webhooks (mit Secret) — nur für die einmalige Anzeige nach dem Anlegen. */
  hookPath(id: string): string | null {
    const s = this.hooks[id];
    return s && this.get(id) ? `/api/hooks/${id}/${s}` : null;
  }

  /** Webhook-Auslösung: falsches/fehlendes Secret = 404 (existiert aus Sicht des Aufrufers nicht), Rate-Limit = 429, danach läuft der Ablauf wie manuell — Freigabe-Schritte bleiben wirksam. */
  async webhook(id: string, secret: string): Promise<AutoRun> {
    const want = this.hooks[id];
    if (!this.get(id) || !want || !secretOk(want, secret)) throw new RunRefused("Webhook nicht gefunden.", 404);
    const now = Date.now();
    if (now - (this.hookLast[id] ?? -Infinity) < HOOK_COOLDOWN)
      throw new RunRefused("Webhook-Rate-Limit: höchstens eine Auslösung alle 5 Sekunden.", 429);
    const run = await this.run(id, { webhook: true });
    this.hookLast[id] = now;
    return run;
  }

  /** `ignoreOff`: nur für den ausdrücklichen Testlauf im Editor („Jetzt ausführen“); Befehlszeile, Zeitplan und Webhook starten ausgeschaltete Automationen nie. `webhook`: Start ohne auf das Ende zu warten (HTTP-Antwort kommt sofort), Verlauf markiert „per Webhook ausgelöst“. */
  async run(id: string, opts: { ignoreOff?: boolean; webhook?: boolean } = {}): Promise<AutoRun> {
    const a = this.get(id);
    if (!a) throw new RunRefused("Automation nicht gefunden.", 404);
    if (this.hist.some((r) => r.automationId === a.id && (r.status === "running" || r.status === "waiting")))
      throw new RunRefused(`„${a.name}“ läuft oder wartet noch auf Freigabe: erst entscheiden, dann neu starten.`, 409);
    if (!a.enabled && a.trigger.type !== "manual" && !opts.ignoreOff) throw new RunRefused(`„${a.name}“ ist ausgeschaltet: erst aktivieren.`, 409);
    const run: AutoRun = { id: randomUUID(), automationId: a.id, name: a.name, status: "running", started: Date.now(), cursor: 0, logs: [], error: undefined, via: opts.webhook ? "webhook" : undefined, ctx: { date: today(), answer: "", sources: [] } };
    this.hist.unshift(run);
    this.persist();
    this.deps.audit?.({ kind: "automation", what: `Automation „${a.name}“ gestartet`, target: a.id, detail: opts.webhook ? "per Webhook ausgelöst" : a.trigger.type });
    if (opts.webhook) { // Webhook-Aufrufer wartet nicht minutenlang auf die Recherche: Ablauf im Hintergrund, Antwort sofort
      void this.advance(run, a).catch((e) => { run.status = "failed"; run.error = (e as Error).message; run.finished = Date.now(); this.persist(); });
      return run;
    }
    await this.advance(run, a);
    return run;
  }

  async decide(runId: string, ok: boolean): Promise<AutoRun | undefined> {
    const run = this.hist.find((r) => r.id === runId);
    if (!run || run.status !== "waiting") return undefined;
    const log = run.logs[run.logs.length - 1];
    if (!ok) {
      log.status = "rejected"; log.detail = "Vom Nutzer abgelehnt."; run.status = "rejected"; run.finished = Date.now(); this.persist();
      this.deps.audit?.({ kind: "freigabe", what: `Freigabe abgelehnt: Automation „${run.name}“, ${log.detail ? log.detail.toLowerCase() : "Schritt"}`, target: run.automationId, approved: false, detail: "Lauf wurde abgebrochen." });
      return run;
    }
    log.status = "ok"; log.detail = "Vom Nutzer freigegeben."; run.status = "running"; run.cursor++;
    this.deps.audit?.({ kind: "freigabe", what: `Freigabe erteilt: Automation „${run.name}“ läuft weiter`, target: run.automationId, approved: true });
    const a = this.get(run.automationId);
    if (!a) { run.status = "failed"; run.error = "Automation wurde gelöscht."; run.finished = Date.now(); this.persist(); return run; }
    await this.advance(run, a);
    return run;
  }

  /** Zeitplan: startet fällige Automationen (höchstens eine pro Aufruf und Automation). */
  async tick(now = new Date()): Promise<void> {
    for (const a of this.autos) {
      const last = this.hist.find((r) => r.automationId === a.id)?.started;
      if (isDue(a, last, now) && !this.hist.some((r) => r.automationId === a.id && (r.status === "running" || r.status === "waiting"))) await this.run(a.id);
    }
  }

  private async advance(run: AutoRun, a: Automation): Promise<void> {
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    while (run.cursor < a.steps.length) {
      const s = a.steps[run.cursor];
      if (s.type === "approve") {
        run.logs.push({ type: "approve", status: "waiting", detail: s.message || "Freigabe nötig.", t: Date.now() });
        run.status = "waiting"; this.persist(); return;
      }
      if (s.type === "condition") {
        const z = await this.evalCond(s, run);
        run.logs.push({ type: "condition", status: "ok", detail: `Zweig: ${z.take} (${z.why})`, t: Date.now() });
        const err = await this.runList(run, z.take === "dann" ? s.dann ?? [] : s.sonst ?? [], sleep);
        if (err) { run.status = "failed"; run.error = err; run.finished = Date.now(); this.persist(); return; }
        run.cursor++;
        this.persist();
        continue;
      }
      let lastErr = "";
      let ok = false;
      for (let attempt = 0; attempt <= (s.retries ?? 0) && !ok; attempt++) {
        if (attempt > 0) await sleep(1000 * attempt);
        try { run.logs.push({ type: s.type, status: "ok", detail: await this.exec(s, run), t: Date.now() }); ok = true; }
        catch (e) { lastErr = (e as Error).message; }
      }
      if (!ok) {
        run.logs.push({ type: s.type, status: "failed", detail: lastErr, t: Date.now() });
        if (a.steps[run.cursor + 1]?.type === "condition") { run.cursor++; this.persist(); continue; } // Bedingung direkt danach darf den Fehler behandeln
        run.status = "failed"; run.error = lastErr; run.finished = Date.now(); this.persist(); return;
      }
      run.cursor++;
      this.persist();
    }
    run.status = "done"; run.finished = Date.now(); this.persist();
  }

  /** Führt die Schritte eines Zweigs in Reihenfolge aus; Rückgabe = Fehlermeldung (leer = ok). */
  private async runList(run: AutoRun, steps: AutoStep[], sleep: (ms: number) => Promise<void>): Promise<string> {
    for (const s of steps) {
      let lastErr = "";
      let ok = false;
      for (let attempt = 0; attempt <= (s.retries ?? 0) && !ok; attempt++) {
        if (attempt > 0) await sleep(1000 * attempt);
        try { run.logs.push({ type: s.type, status: "ok", detail: await this.exec(s, run), t: Date.now() }); ok = true; }
        catch (e) { lastErr = (e as Error).message; }
      }
      if (!ok) return lastErr;
      this.persist();
    }
    return "";
  }

  /** Bedingung auswerten; `why` nennt den Befund für den Verlauf. */
  private async evalCond(s: AutoStep, run: AutoRun): Promise<{ take: "dann" | "sonst"; why: string }> {
    const w = s.wenn;
    if (w?.type === "notizGefunden") {
      const p = render(w.path ?? "", run.ctx);
      const found = await this.deps.noteExists(p);
      return { take: found ? "dann" : "sonst", why: found ? `Notiz gefunden: ${p}` : `Notiz fehlt: ${p}` };
    }
    if (w?.type === "antwortEnthält") {
      const text = render(w.text ?? "", run.ctx);
      const hit = run.ctx.answer.includes(text);
      return { take: hit ? "dann" : "sonst", why: hit ? `Antwort enthält „${text}“` : `Antwort enthält „${text}“ nicht` };
    }
    if (w?.type === "letzterSchrittFehlgeschlagen") {
      const failed = run.logs[run.logs.length - 1]?.status === "failed";
      return { take: failed ? "dann" : "sonst", why: failed ? "letzter Schritt ist fehlgeschlagen" : "letzter Schritt lief durch" };
    }
    return { take: "sonst", why: "unbekannte Bedingung" };
  }

  private async exec(s: AutoStep, run: AutoRun): Promise<string> {
    const ctx = run.ctx;
    switch (s.type) {
      case "ask": {
        const r = await this.deps.ask(render(s.question ?? "", ctx));
        ctx.answer = r.markdown; ctx.sources = r.sources;
        return `${r.sources.length} Quellen gelesen`;
      }
      case "task": {
        const title = render(s.title ?? "", ctx);
        const r = this.deps.addTask(title, ctx.sources[0] ?? "");
        if (typeof r === "string" && r !== "ok") throw new Error(r);
        this.auditStep(run, s, title);
        return `Aufgabe angelegt: ${title}`;
      }
      case "note": {
        const p = render(s.path ?? "", ctx);
        const err = await this.deps.writeNote(p, render(s.template ?? "", ctx));
        if (err) throw new Error(err);
        this.auditStep(run, s, p);
        return `Notiz angelegt: ${p}`;
      }
      case "issue": {
        const r = await this.deps.createIssue(s.agent ?? "", render(s.title ?? "", ctx), render(s.description ?? "", ctx));
        if (!r.ok) throw new Error(r.error ?? "Paperclip hat das Issue nicht angelegt.");
        this.auditStep(run, s, r.identifier ?? s.agent ?? "");
        return `Issue ${r.identifier ?? ""} für ${s.agent} angelegt`;
      }
      case "work": {
        if (!this.deps.startWork) throw new Error("Lokale Agents sind nicht angebunden.");
        const title = render(s.title ?? "", ctx);
        const r = await this.deps.startWork(title, render(s.description ?? "", ctx), (s.agent ?? "").trim() || null, (s.cwd ?? "").trim() || null);
        if (!r.ok) throw new Error(r.error ?? "Lokaler Agent nicht gestartet.");
        this.auditStep(run, s, r.taskId ?? title);
        return `Lokaler Agent ${r.agent ?? "Claude"} gestartet in ${r.cwd}: ${title}`;
      }
      default: return "";
    }
  }

  /** Schreibende/nach außen wirkende Schritte (Aufgabe, Notiz, Agent-Issue) landen im Audit-Log; `approved` sagt, ob eine Freigabe vorausging. */
  private auditStep(run: AutoRun, s: AutoStep, target: string): void {
    const approved = run.logs.some((l) => l.type === "approve" && l.status === "ok");
    const what = s.type === "task" ? `Automation „${run.name}“: Aufgabe angelegt` : s.type === "note" ? `Automation „${run.name}“: Notiz angelegt` : s.type === "work" ? `Automation „${run.name}“: lokaler Agent gestartet` : `Automation „${run.name}“: Agent-Auftrag gesendet`;
    this.deps.audit?.({ kind: "automation", what, target, approved });
  }
}
