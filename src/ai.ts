/** Small Gemini client (Google AI Studio free key). Runs from the app; the key never leaves this device except to Google. */
const BASE = "https://generativelanguage.googleapis.com/v1beta";

export interface AiModel { id: string; name: string }
export type AiErrKind = "key" | "limit" | "model" | "network" | "blocked" | "tool" | "other";
export class AiError extends Error {
  kind: AiErrKind;
  status: number;
  constructor(kind: AiErrKind, message: string, status = 0) { super(message); this.kind = kind; this.status = status; }
}

async function toError(r: Response): Promise<AiError> {
  let msg = "", status = "";
  try { const j = await r.json(); msg = j?.error?.message ?? ""; status = j?.error?.status ?? ""; } catch { /* not json */ }
  const low = msg.toLowerCase();
  if (r.status === 400 && (low.includes("api key") || status === "INVALID_ARGUMENT" && low.includes("key"))) return new AiError("key", "Google did not accept this key. Check that you copied all of it.", r.status);
  if (r.status === 400 && (low.includes("tool") || low.includes("code execution") || low.includes("code_execution"))) return new AiError("tool", msg, r.status);
  if (r.status === 401 || r.status === 403) return new AiError("key", low.includes("location") || low.includes("region") ? "Google says this is not available in your country." : "This key was refused (permission). Make a new key in AI Studio and try again.", r.status);
  if (r.status === 404) return new AiError("model", "This model is not available for your key. Pick another model in Settings → AI.", r.status);
  if (r.status === 429) return new AiError("limit", "The free limit for this model is used up for now. Wait a bit, or pick another model in Settings → AI.", r.status);
  if (r.status >= 500) return new AiError("other", "Google's server had a problem. Try again in a moment.", r.status);
  return new AiError("other", msg || `Something went wrong (${r.status}).`, r.status);
}
const net = (e: unknown) => (e instanceof AiError ? e : (e as Error)?.name === "AbortError" ? e : new AiError("network", "Could not reach Google. Check your internet connection."));

export async function listModels(key: string): Promise<AiModel[]> {
  const out: AiModel[] = [];
  let token = "";
  try {
    do {
      const r = await fetch(`${BASE}/models?pageSize=200${token ? `&pageToken=${encodeURIComponent(token)}` : ""}`, { headers: { "x-goog-api-key": key } });
      if (!r.ok) throw await toError(r);
      const j = await r.json();
      for (const m of j.models ?? []) {
        const id = String(m.name ?? "").replace(/^models\//, "");
        if (!(m.supportedGenerationMethods ?? []).includes("generateContent")) continue;
        if (!/^(gemini|gemma)/.test(id)) continue;
        if (/(embedding|imagen|tts|live|image|audio|veo|robotics|aqa|computer-use|learnlm)/.test(id)) continue;
        out.push({ id, name: m.displayName || id });
      }
      token = j.nextPageToken ?? "";
    } while (token);
  } catch (e) { throw net(e); }
  return out;
}

/** Best guess for a free, fast, accurate model: newest "flash" (not lite), "latest" aliases first. */
export function pickDefault(models: AiModel[]): string {
  const score = (id: string) => {
    let s = 0;
    if (id.includes("flash")) s += 50;
    if (id.includes("latest")) s += 25;
    if (id.includes("lite")) s -= 20;
    if (id.includes("pro")) s += 5;
    if (/preview|exp|thinking/.test(id)) s -= 8;
    if (id.startsWith("gemma")) s -= 15;
    const v = id.match(/(\d+(?:\.\d+)?)/);
    if (v) s += Math.min(parseFloat(v[1]), 20) * 2;
    return s;
  };
  return models.slice().sort((a, b) => score(b.id) - score(a.id))[0]?.id ?? "";
}

export type Part = { text: string } | { inline_data: { mime_type: string; data: string } };
export interface Turn { role: "user" | "model"; parts: Part[] }

export const SYSTEM = [
  "You are the reading assistant inside Paperlight, a PDF reader.",
  "Use the PDF text given in the user's message as your main source. If the answer is not in it, say so plainly, then you may add general knowledge and say that you did.",
  "Use simple, plain English unless the user writes in another language.",
  "For maths: work step by step, double-check every calculation, and finish with a clear final answer. Write maths in plain text with Unicode symbols (x², √, ½, ×, ÷, π). Never use LaTeX or dollar signs.",
  "When you use something from the PDF, mention the page like (p. 12).",
  "Keep answers short unless the user asks for detail.",
].join(" ");

const okThink: Record<string, number> = {}; // which "think less" setting worked for each model

export async function streamChat(o: { key: string; model: string; turns: Turn[]; code: boolean; fast: boolean; signal?: AbortSignal; onText: (t: string) => void }): Promise<{ usedCode: boolean }> {
  // "Fast" asks the model to think only a little. Different models use different settings, so try them in turn.
  const variants: (Record<string, unknown> | null)[] = o.fast ? [{ thinkingLevel: "low" }, { thinkingBudget: 0 }, null] : [null];
  const once = async (think: Record<string, unknown> | null) => {
    const gen: Record<string, unknown> = { temperature: 0.3 };
    if (think) gen.thinkingConfig = think;
    const body: Record<string, unknown> = { system_instruction: { parts: [{ text: SYSTEM }] }, contents: o.turns, generationConfig: gen };
    if (o.code) body.tools = [{ code_execution: {} }];
    let usedCode = false;
    try {
      const r = await fetch(`${BASE}/models/${encodeURIComponent(o.model)}:streamGenerateContent?alt=sse`, {
        method: "POST", signal: o.signal,
        headers: { "x-goog-api-key": o.key, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw await toError(r);
      const rd = r.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";
      const handle = (line: string) => {
        if (!line.startsWith("data:")) return;
        const raw = line.slice(5).trim();
        if (!raw || raw === "[DONE]") return;
        let j: any;
        try { j = JSON.parse(raw); } catch { return; }
        if (j.promptFeedback?.blockReason) throw new AiError("blocked", "Google blocked this request (" + String(j.promptFeedback.blockReason).toLowerCase() + "). Try rephrasing, or send a smaller part.");
        for (const p of j.candidates?.[0]?.content?.parts ?? []) {
          if (p.executableCode || p.codeExecutionResult) usedCode = true;
          else if (typeof p.text === "string" && !p.thought) o.onText(p.text);
        }
      };
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n")) >= 0) { handle(buf.slice(0, i).replace(/\r$/, "")); buf = buf.slice(i + 1); }
      }
      if (buf.trim()) handle(buf.trim());
    } catch (e) { throw net(e); }
    return { usedCode };
  };
  for (let vi = o.fast ? okThink[o.model] ?? 0 : 0; vi < variants.length; vi++) {
    try {
      const res = await once(variants[vi]);
      if (o.fast) okThink[o.model] = vi;
      return res;
    } catch (e) {
      if (e instanceof AiError && e.status === 400 && e.kind === "other" && /think/i.test(e.message) && vi < variants.length - 1) continue;
      throw e;
    }
  }
  throw new AiError("other", "Something went wrong.");
}

/** Tiny, safe markdown: **bold**, `code`, # headings, - lists, 1. lists. */
export interface MdBlock { t: "p" | "h" | "ul" | "ol" | "code"; items: string[] }
export function parseMd(src: string): MdBlock[] {
  const out: MdBlock[] = [];
  const lines = src.replace(/\r/g, "").split("\n");
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.startsWith("```")) { const b: string[] = []; i++; while (i < lines.length && !lines[i].startsWith("```")) b.push(lines[i++]); i++; out.push({ t: "code", items: [b.join("\n")] }); continue; }
    if (/^\s*[-*•]\s+/.test(l)) { const b: string[] = []; while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) b.push(lines[i++].replace(/^\s*[-*•]\s+/, "")); out.push({ t: "ul", items: b }); continue; }
    if (/^\s*\d+[.)]\s+/.test(l)) { const b: string[] = []; while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) b.push(lines[i++].replace(/^\s*\d+[.)]\s+/, "")); out.push({ t: "ol", items: b }); continue; }
    if (/^#{1,4}\s+/.test(l)) { out.push({ t: "h", items: [l.replace(/^#{1,4}\s+/, "")] }); i++; continue; }
    if (!l.trim()) { i++; continue; }
    const b: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(\s*[-*•]\s+|\s*\d+[.)]\s+|#{1,4}\s+|```)/.test(lines[i])) b.push(lines[i++]);
    out.push({ t: "p", items: [b.join("\n")] });
  }
  return out;
}
