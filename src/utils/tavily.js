// src/utils/tavily.js
//
// Tavily search integration - EXPERIMENTAL.
//
// Tavily is a search API built for AI agents: it searches, scrapes and returns clean
// text ready to drop into a prompt. Used here to pre-fetch grounded context BEFORE the
// AI call, so the model reasons over retrieved sources rather than training knowledge.
//
// UNVERIFIED: Tavily's documentation shows server-side usage. Whether their endpoint
// permits direct browser calls (CORS) has not been confirmed. If it does not, every
// call here fails and the app falls back to the provider's own search. That fallback
// is deliberate - this build must remain usable either way.

const ENDPOINT = "https://api.tavily.com/search";

/**
 * @returns {{ok:boolean, answer:string, results:Array<{title,url,content}>, error?:string, corsBlocked?:boolean}}
 */
export async function tavilySearch({ apiKey, query, maxResults = 6, depth = "advanced", includeAnswer = true }) {
  const key = (apiKey || "").trim();
  if (!key) return { ok: false, answer: "", results: [], error: "No Tavily key set." };

  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        query,
        search_depth: depth,
        max_results: maxResults,
        include_answer: includeAnswer,
        include_raw_content: false,
      }),
    });

    if (!res.ok) {
      const t = await res.text().catch(() => "");
      if (res.status === 401 || res.status === 403) {
        return { ok: false, answer: "", results: [], error: "Tavily rejected the key. Check it is correct and has credits remaining." };
      }
      if (res.status === 429) {
        return { ok: false, answer: "", results: [], error: "Tavily rate limit or monthly credit cap reached." };
      }
      return { ok: false, answer: "", results: [], error: `Tavily returned ${res.status}. ${t.slice(0, 160)}` };
    }

    const data = await res.json();
    return {
      ok: true,
      answer: data.answer || "",
      results: (data.results || []).map((r) => ({
        title: r.title || "",
        url: r.url || "",
        content: r.content || "",
      })),
    };
  } catch (e) {
    // A network-level failure from a browser fetch to a third-party API is almost
    // always CORS. Say so plainly rather than reporting a generic network error.
    const msg = String(e?.message || "");
    if (msg.includes("Failed to fetch") || msg.includes("NetworkError") || msg.includes("CORS")) {
      return {
        ok: false, corsBlocked: true, answer: "", results: [],
        error: "Tavily could not be reached from the browser. This is almost certainly a CORS restriction - Tavily's API appears to expect server-side calls. Using the AI provider's own web search instead.",
      };
    }
    return { ok: false, answer: "", results: [], error: msg || "Tavily request failed." };
  }
}

/** Formats Tavily results into a compact grounded-context block for a prompt. */
export function formatTavilyContext(res, label = "RETRIEVED WEB CONTEXT") {
  if (!res?.ok || !res.results?.length) return "";
  const src = res.results
    .map((r, i) => `[${i + 1}] ${r.title}\n    ${r.url}\n    ${String(r.content).slice(0, 700)}`)
    .join("\n\n");
  return (
    `\n\n--- ${label} (retrieved live via Tavily) ---\n` +
    (res.answer ? `Summary: ${res.answer}\n\n` : "") +
    src +
    "\n\nUse this retrieved material as your primary evidence. Cite the numbered sources where you rely on them. " +
    "Where the retrieved material does not answer something, say so rather than filling the gap from memory.\n"
  );
}

/** Converts Tavily results into the report's reference format. */
export function tavilyRefs(res) {
  if (!res?.ok) return [];
  return res.results.map((r) => ({ t: r.title, u: r.url, o: "retrieved via Tavily" }));
}
