import { useEffect, useRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "transparent", color: "var(--tx)", fontSize: "14px" },
  ".cm-scroller": { fontFamily: "'B612 Mono', Consolas, monospace", lineHeight: "1.7", padding: "14px 0 80px" },
  ".cm-content": { maxWidth: "96ch", padding: "0 18px", caretColor: "var(--lit)" },
  ".cm-gutters": { backgroundColor: "transparent", color: "var(--tx2)", border: "none" },
  ".cm-activeLine": { backgroundColor: "var(--f2)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--tx)" },
  ".cm-cursor": { borderLeftColor: "var(--lit)", borderLeftWidth: "2px" },
  "&.cm-focused": { outline: "none" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: "var(--l1) !important" },
}, { dark: true });

const hl = HighlightStyle.define([
  { tag: [t.heading1, t.heading2, t.heading3, t.heading4], color: "var(--lit)", fontWeight: "700" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: [t.link, t.url], color: "var(--sig)" },
  { tag: t.monospace, color: "var(--tx)" },
  { tag: [t.processingInstruction, t.contentSeparator, t.meta], color: "var(--tx2)" },
  { tag: t.quote, color: "var(--tx2)" },
]);

/** Markdown-Quelltext-Editor (CodeMirror). Besitzt den Text nach dem Mount; `Mod-s` speichert. */
export default function Source({ doc, onChange, onSave }: { doc: string; onChange: (v: string) => void; onSave: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const cb = useRef({ onChange, onSave });
  cb.current = { onChange, onSave };
  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc,
        extensions: [
          lineNumbers(), highlightActiveLine(), drawSelection(), history(), markdown({ extensions: GFM }), EditorView.lineWrapping,
          syntaxHighlighting(hl), theme,
          keymap.of([{ key: "Mod-s", preventDefault: true, run: () => { cb.current.onSave(); return true; } }, ...defaultKeymap, ...historyKeymap]),
          EditorView.updateListener.of((u) => { if (u.docChanged) cb.current.onChange(u.state.doc.toString()); }),
          EditorView.contentAttributes.of({ "aria-label": "Markdown-Quelltext der Notiz" }),
        ],
      }),
    });
    view.focus();
    return () => view.destroy();
    // doc nur beim Mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div className="cm-host" ref={host} />;
}
