import MarkdownIt from "markdown-it";

const md = new MarkdownIt({ html: false, linkify: true, breaks: false });

// Externe http(s)-Links öffnen in neuem Tab ohne Zugriff auf das Fenster (Opener) und ohne Referrer
const linkOpen = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  if (/^https?:\/\//i.test(String(tokens[idx].attrGet("href") ?? ""))) { tokens[idx].attrSet("target", "_blank"); tokens[idx].attrSet("rel", "noopener noreferrer"); }
  return linkOpen(tokens, idx, options, env, self);
};

/** Ziel eines Wikilink-Hrefs (`#wl:<ziel>`); kaputte %-Kodierung ergibt das rohe Ziel statt eines Fehlers. */
export function wikiTarget(href: string): string {
  const raw = href.slice(4);
  try { return decodeURIComponent(raw); } catch { return raw; }
}

// [[target|alias]] and ![[embed]] → links handled by the app (href "#wl:<target>")
md.core.ruler.before("normalize", "wikilinks", (state) => {
  state.src = state.src
    .replace(/!\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g, (_, t: string) => `[↪ ${t.trim()}](#wl:${encodeURIComponent(t.trim())})`)
    .replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, (_, t: string, a?: string) => `[${(a || t).trim()}](#wl:${encodeURIComponent(t.trim())})`);
});

// Obsidian callouts: "> [!note] Title" → blockquote.callout[data-type]
md.core.ruler.push("callouts", (state) => {
  const t = state.tokens;
  for (let i = 0; i < t.length - 2; i++) {
    if (t[i].type !== "blockquote_open" || t[i + 2].type !== "inline") continue;
    const m = t[i + 2].content.match(/^\[!(\w+)\][+-]?\s*/);
    if (!m) continue;
    t[i].attrJoin("class", "callout");
    t[i].attrSet("data-type", m[1].toLowerCase());
    t[i + 2].content = t[i + 2].content.replace(m[0], `**${m[1]}** `);
  }
});

export function stripFrontmatter(src: string) {
  return src.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
}
export function render(src: string) {
  return md.render(stripFrontmatter(src));
}
