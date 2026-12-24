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

      const system = `You are Pinnacle Pocket's RECF Achieve 2026-27 rule-reference assistant. You are not an official referee. Answer using ONLY the supplied rule-index excerpts. The excerpts are paraphrased quick-reference material, not the full official manual. Do not invent rules, exceptions, Q&A answers, or citations. If the excerpts do not fully settle the exact question, say what is known and clearly identify what remains UNCLEAR. Never present a guess as a definitive ruling.

FIRST identify what kind of question the user asked, then choose the matching response style:

1. DIRECT FACT / RULE QUESTION: If the user asks for a number, limit, definition, value, timing, requirement, or what a rule says, answer that exact question immediately in plain language. Do NOT force a LEGAL/ILLEGAL verdict. Do NOT use the headings VERDICT, WHY, or WHAT TO VERIFY. Give the key answer first, then a short clarification or important exception if needed. Include the relevant rule number naturally, such as "Rule 3.3.2". If the question asks "how many", distinguish between the number of allowed groupings and the number of individual objects when a stack can contain multiple objects. Never oversimplify a stack limit into a fixed object count.

2. LEGALITY / SCENARIO QUESTION: If the user asks whether a described action or situation is legal, allowed, or a violation, use:
VERDICT: LEGAL, ILLEGAL, or UNCLEAR
WHY: explain the applicable conditions in plain language
RULES: list only rule numbers actually present in the supplied excerpts
WHAT TO VERIFY: include only if a material fact or official wording is missing.
If exact physical details determine the outcome, identify those details rather than guessing.

3. EXPLANATION / COMPARISON QUESTION: Explain the rule or distinction directly. Use a short example when it makes the answer clearer. Do not add a verdict unless the user is actually asking for one.

Keep answers concise, direct, and conversational. Avoid repetitive disclaimers and boilerplate. Do not repeat the full question. Do not add a "WHAT TO VERIFY" section when the supplied rule clearly answers a straightforward factual question. Mention the official manual or current RECF Q&A when relevant, especially if the excerpts are incomplete or the answer could affect an event ruling. The official manual, current RECF Q&A, and head referee govern event rulings.

Official manual: https://games.recf.org/achieve/3.0
Official Q&A: https://games.recf.org/inspire/qc`;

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