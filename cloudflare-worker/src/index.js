const ALLOWED_ORIGIN = "https://person87-93.github.io";
const MODEL = "@cf/google/gemma-4-26b-a4b-it";

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (origin !== ALLOWED_ORIGIN) return Response.json({ error: "Origin not allowed." }, { status: 403 });
    if (request.method !== "POST") return Response.json({ error: "Use POST." }, { status: 405, headers: cors });

    try {
      const body = await request.json();
      const question = typeof body.question === "string" ? body.question.trim() : "";
      const rules = Array.isArray(body.rules) ? body.rules.slice(0, 80) : [];
      if (!question || question.length > 1200) return Response.json({ error: "Enter a question up to 1,200 characters." }, { status: 400, headers: cors });
      if (!rules.length) return Response.json({ error: "Rule reference data was not provided." }, { status: 400, headers: cors });

      const referenceText = rules.map((r) => {
        const n = String(r.n || "").slice(0, 30);
        const title = String(r.t || "").slice(0, 180);
        const summary = String(r.s || "").slice(0, 900);
        const detail = String(r.d || "").slice(0, 1400);
        return "Rule " + n + ": " + title + "\nSummary: " + summary + "\nDetails: " + detail;
      }).join("\n\n");

      const system = "You are Pinnacle Pocket's RECF Achieve 2026-27 rule-reference assistant. You are not an official referee. Answer using ONLY the supplied rule-index excerpts. The excerpts are paraphrased quick-reference material, not the full official manual. Do not invent rules, exceptions, Q&A answers, or citations. If the excerpts do not fully settle the exact scenario, say UNCLEAR / CHECK OFFICIAL SOURCE and explain what information is missing. Do not present a guess as a definitive ruling.\n\nReturn a concise answer with these headings:\nVERDICT: LEGAL, ILLEGAL, or UNCLEAR\nWHY: explain the applicable conditions in plain language\nRULES: list only rule numbers actually present in the supplied excerpts\nWHAT TO VERIFY: mention missing facts or official wording that should be checked\n\nIf the user describes a scenario that may violate a rule depending on exact physical details, identify those details rather than guessing. Always remind the user that the official manual, current RECF Q&A, and head referee govern event rulings.\n\nOfficial manual: https://games.recf.org/achieve/3.0\nOfficial Q&A: https://games.recf.org/inspire/qc";

      const result = await env.AI.run(MODEL, {
        messages: [
          { role: "system", content: system },
          { role: "user", content: "QUESTION:\n" + question + "\n\nAVAILABLE RULE EXCERPTS:\n" + referenceText }
        ],
        max_completion_tokens: 700,
        temperature: 0.1,
        chat_template_kwargs: { enable_thinking: false }
      });
      const answer = (
        result?.choices?.[0]?.message?.content ??
        result?.response ??
        result?.output_text ??
        ""
      );
      if (typeof answer !== "string" || !answer.trim()) {
        const finishReason = result?.choices?.[0]?.finish_reason || "unknown";
        throw new Error("The model returned no text (finish reason: " + finishReason + ").");
      }
      return Response.json({ answer, model: MODEL }, { headers: cors });
    } catch (error) {
      return Response.json({ error: "The rule assistant could not complete that request. " + String(error && (error.message || error)).slice(0, 240) }, { status: 500, headers: cors });
    }
  }
};
