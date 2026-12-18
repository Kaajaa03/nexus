// Tab Arbeit: Skill-Katalog als Panel (Suche, Beschreibung, Nutzung). „Als Aufgabe“ legt eine Aufgabe mit gesetztem Skill an (ohne Start),
// „Als Hintergrund-Job“ öffnet in Automationen einen ungespeicherten Entwurf (Freigabe, dann lokaler Agent).
import { useEffect, useMemo, useRef, useState } from "react";
import { filterSkills, usedLabel, type SkillInfo } from "./skills";
import "./np-skills.css";

export default function SkillCatalog({ skills, onClose, onTask, onJob }: { skills: SkillInfo[] | null; onClose: () => void; onTask: (s: SkillInfo) => Promise<void>; onJob: (s: SkillInfo) => void }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const shown = useMemo(() => filterSkills(skills ?? [], q), [skills, q]);
  const task = async (s: SkillInfo) => { if (busy) return; setBusy(s.name); try { await onTask(s); } finally { setBusy(null); } };
  return (
    <aside className="np-sk-cat" aria-label="Skill-Katalog">
      <header>
        <h2>SKILLS <span>{skills ? `${shown.length} von ${skills.length}` : ""}</span></h2>
        <button className="np-x" onClick={onClose} aria-label="Skill-Katalog schließen">×</button>
      </header>
      <input ref={ref} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Skill suchen: Name oder Beschreibung" aria-label="Skills durchsuchen" />
      <p className="np-sk-hint">Skills sind im Hintergrund schon da: NEXUS wählt beim Anlegen den passenden vor. Nichts startet ohne dein „Starten“ oder eine Freigabe.</p>
      {skills === null && <p className="np-ab-dim">Lädt …</p>}
      {skills && skills.length === 0 && <p className="np-ab-dim">Keine Skills gefunden (SKILL.md im Skill-Ordner).</p>}
      {skills && skills.length > 0 && shown.length === 0 && <p className="np-ab-dim">Kein Treffer.</p>}
      <ul>
        {shown.map((s) => (
          <li key={s.name} className="np-sk-item" data-skill={s.name}>
            <div className="np-sk-top"><b>{s.name}</b><span className="np-sk-use">{usedLabel(s.usedCount30d)}</span></div>
            <p>{s.description || "Keine Beschreibung."}</p>
            <div className="np-sk-acts">
              <button className="btn ghost" disabled={!!busy} onClick={() => void task(s)} aria-label={`Skill ${s.name} als Aufgabe anlegen`}>{busy === s.name ? "…" : "Als Aufgabe"}</button>
              <button className="btn ghost" onClick={() => onJob(s)} aria-label={`Skill ${s.name} als Hintergrund-Job entwerfen`}>Als Hintergrund-Job</button>
            </div>
          </li>
        ))}
      </ul>
    </aside>
  );
}
