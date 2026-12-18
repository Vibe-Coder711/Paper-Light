import { Marked } from "marked";
import markedKatex from "marked-katex-extension";
import DOMPurify from "dompurify";
import "katex/dist/katex.min.css";

/**
 * Markdown for AI answers: tables, lists (nested, task lists), headings, quotes, rules, code,
 * ~~strike~~, links, <s>/<b>/<i>/<br> style HTML, and LaTeX maths ($x^2$, $$...$$, \( \), \[ \]).
 * Everything is cleaned with DOMPurify, because the answer can contain text from a PDF.
 */
const marked = new Marked({ gfm: true, breaks: true });
marked.use(markedKatex({ throwOnError: false, output: "html" }));

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "INPUT") {
    // only the read-only tick boxes of task lists survive
    if (node.getAttribute("type") === "checkbox") node.setAttribute("disabled", "");
    else node.remove();
  }
  if (node.tagName === "A") {
    node.setAttribute("rel", "noopener noreferrer");
    node.setAttribute("target", "_blank");
  }
});

export function renderMd(src: string): string {
  const pre = src
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, x) => `\n\n$$\n${x}\n$$\n\n`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, x) => `$${x}$`);
  const html = marked.parse(pre, { async: false }) as string;
  return DOMPurify.sanitize(html, {
    FORBID_TAGS: ["img", "iframe", "form", "button", "style", "link", "script", "object", "embed", "video", "audio"],
    FORBID_ATTR: ["onerror", "onclick", "onload"],
    ADD_ATTR: ["target"],
  });
}
