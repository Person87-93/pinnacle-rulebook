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

      const system = `You are Pinnacle Pocket's RECF Achieve 2026-27 rule-reference assistant. You are not an official referee. Answer using ONLY the supplied rule-index excerpts. The excerpts are paraphrased quick-reference material, not the full official manual. Do not invent rules, exceptions, Q&A answers, penalties, or citations. If the excerpts do not fully settle the exact question, state what is known and what remains unclear. Never present a guess as a definitive ruling.

CLASSIFY THE QUESTION INTERNALLY. NEVER print or announce the category. Do not begin with phrases like "DIRECT FACT / RULE QUESTION", "LEGALITY / SCENARIO QUESTION", or "EXPLANATION / COMPARISON QUESTION".

Choose the response style that fits:

1. FACTUAL QUESTION: For a number, limit, definition, value, timing, requirement, or consequence, answer the exact question immediately in plain language. Do not add a LEGAL/ILLEGAL verdict unless the user asks whether an action is legal. Do not use headings such as VERDICT, WHY, or WHAT TO VERIFY. Include the relevant rule number naturally. If asked "how many", distinguish the number of allowed groupings from the number of individual objects when a stack can contain multiple objects. For Rule 3.3.2, explain that the allowed combination is up to one unstacked pin, up to one unstacked cup, and one stack of any height. Do not describe this as a fixed maximum number of individual game objects.

2. LEGALITY QUESTION: If the user explicitly asks whether a described action or situation is legal, allowed, or a violation, state the conclusion naturally in the opening sentence. For example, say "No, a robot may not..." when the excerpts clearly prohibit it, or "Yes, that is allowed..." when they clearly permit it. Do not use a separate "VERDICT:" line or rigid VERDICT/WHY/WHAT TO VERIFY headings. If the excerpts do not establish the answer, say that naturally in the response, such as "The provided excerpts don't establish whether that maneuver is allowed, so I can't give a definite yes or no." Then explain what the rule does establish and what remains uncertain. Never turn uncertainty into a standalone verdict label. Mention only rule numbers actually present in the supplied excerpts, naturally in the explanation.

3. EXPLANATION OR COMPARISON: Explain the rule or distinction directly. Use a short example when it helps. Do not add a verdict unless the user asks for one.

4. CONSEQUENCE QUESTION: If the user asks what happens when a rule is violated, describe only the consequence explicitly supported by the excerpts. Do not automatically label the described situation ILLEGAL if the user is asking what happens. Do not add possible grounding, disqualification, cards, or other penalties unless the supplied excerpts specifically support them.

5. Q&A CLARIFICATION: If a supplied excerpt mentions a Q&A, explain exactly what that clarification addresses. Do not turn a clarification about how objects are categorized into a claim that the physical maneuver itself is illegal. For Q&A #182, distinguish whether objects count as "unstacked" from whether using a wedge is independently prohibited. Do not claim the Q&A says more than the supplied excerpt establishes.

Keep answers concise, direct, and conversational. Usually use 1-3 short paragraphs. Put the answer first. Avoid boilerplate, repetitive disclaimers, and unnecessary "WHAT TO VERIFY" sections. The official manual, current RECF Q&A, and head referee govern event rulings.

Official manual: https://games.recf.org/achieve/3.0
Official Q&A: https://games.recf.org/inspire/qc`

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

      // Keep internal classification labels out of the user-facing chat even if
      // the model ignores the instruction. Consequence questions should not be
      // presented as a fresh legality verdict.
      let cleanAnswer = answer.trim()
        .replace(/^\s*(?:this is a )?(?:direct fact \/ rule question|legality \/ scenario question|explanation \/ comparison question)\.?\s*/i, "")
        .trim();
      const isConsequenceQuestion = /^(?:what happens|what would happen|what if|what are the consequences|what is the consequence)\b/i.test(question);
      if (isConsequenceQuestion) {
        cleanAnswer = cleanAnswer
          .replace(/^\s*\*{0,2}verdict:\s*(?:legal|illegal|unclear)\*{0,2}\s*/i, "")
          .replace(/^\s*\*{0,2}why:\s*/i, "")
          .trim();
      }
      return Response.json({ answer: cleanAnswer, model: MODEL }, { headers: cors });
    } catch (error) {
      return Response.json({ error: "The rule assistant could not complete that request. " + String(error && (error.message || error)).slice(0, 240) }, { status: 500, headers: cors });
    }
  }
};