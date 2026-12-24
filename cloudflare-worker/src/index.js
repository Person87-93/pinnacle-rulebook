const ALLOWED_ORIGIN = "https://person87-93.github.io";
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MANUAL_URL = "https://games.recf.org/achieve/3.0";
const QA_URL = "https://games.recf.org/achieve/qa?status=answered";
const CACHE_TTL = 60 * 60;
const textCache = new Map();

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
    if (request.method !== "POST") return Response.json({ error: "Use POST." }, { status: 405 });

    try {
      const body = await request.json();
      const question = typeof body.question === "string" ? body.question.trim() : "";
      const fallbackRules = Array.isArray(body.rules) ? body.rules.slice(0, 80) : [];
      if (!question || question.length > 1200) {
        return Response.json({ error: "Enter a question up to 1,200 characters." }, { status: 400, headers: cors });
      }

      const [manualResult, qaResult] = await Promise.all([
        fetchCachedText(MANUAL_URL),
        fetchCachedText(QA_URL)
      ]);
      const manualChunks = manualResult.ok ? organizeManualChunks([...extractManualChunks(manualResult.text), ...extractDefinitionChunks(manualResult.text)]) : [];
      const qaEntries = qaResult.ok ? extractQaEntries(qaResult.text) : [];
      const retrievedManual = rankChunks(question, manualChunks, 12);
      const retrievedQa = rankChunks(question, qaEntries, 4);
      const fallback = fallbackRules.map((r) => ({
        n: String(r.n || "").slice(0, 30),
        title: String(r.t || "").slice(0, 180),
        text: (String(r.s || "") + " " + String(r.d || "")).slice(0, 1800)
      }));

      if (!retrievedManual.length && !fallback.length) {
        throw new Error("The official manual could not be retrieved. Try again when the RECF site is available.");
      }

      const manualText = retrievedManual.map((c) =>
        "MAIN SECTION: " + (c.mainSection || "Uncategorized") + "\nSUBSECTION: " + (c.subsection || c.title || "General") + "\nMANUAL RULE " + c.n + (c.title ? " - " + c.title : "") + "\n" + c.text
      ).join("\n\n");
      const qaText = retrievedQa.map((c) =>
        "Official Achieve Q&A " + c.n + "\n" + c.text
      ).join("\n\n");
      const fallbackText = fallback.map((r) =>
        "Quick reference Rule " + r.n + (r.title ? " - " + r.title : "") + "\n" + r.text
      ).join("\n\n");

      const system = [
        "You are Pinnacle Pocket's RECF Achieve 2026-27 rule-reference assistant. You are not an official referee.",
        "Use the retrieved official Achieve manual sections as the primary authority. Use official Achieve Q&A entries only when they are supplied. The quick-reference excerpts are secondary paraphrases and may be incomplete.",
        "Do not invent rules, exceptions, Q&A answers, penalties, or citations. Do not treat another RECF program's Q&A as an Achieve clarification.",
        "If the retrieved material does not settle the exact situation, say what is known and what remains unclear. Never present a guess as a definite ruling.",
        "For every legality or compliance scenario, determine the outcome from the rules before drafting the response. Check all quantities, limits, exceptions, and conditions explicitly. Do not give a positive legality verdict if any stated fact violates a limit or prohibition.",
        "For custom plastic and 3D-printed component questions, carefully check Rule 2.2.4. It explicitly permits a 3D-printed part to consist of either one single contiguous part OR a multi-part component that meets the size requirements for a single part. Do not say the manual is silent about whether a multi-part component is allowed. Explain that the multi-part component must meet the 3 x 5 x 2 inch size requirements for one part. Distinguish this component allowance from the overall 12 custom plastic piece limit, and do not automatically count every sub-piece as a separate custom part when the rule describes them as one qualifying multi-part component. If the question concerns how a particular assembly should be counted and the wording does not settle that exact configuration, explain the rule and identify only that remaining ambiguity.",
        "Before sending the answer, perform a consistency check: the opening yes/no/unclear conclusion must agree with every fact and calculation in the explanation. If the explanation says a limit is exceeded, the conclusion must say the situation is not legal. Never use a reassuring opening such as yes or you are still legal when the described situation violates a rule.",
        "Distinguish current legality from what actions could restore compliance. Inspection or reinspection does not waive a rule or make a noncompliant robot legal. Explain any corrective condition separately from the verdict.",
        "Answer the exact question first, in plain language. If the user asks whether something is legal, state yes/no only when the retrieved source clearly supports it. If they ask for a fact, number, limit, definition, or consequence, answer that directly without adding an unnecessary legality verdict.",
        "For possession questions, distinguish the allowed groupings from the number of individual objects. For Rule 3.3.2, the limit is one unstacked pin, one unstacked cup, and one stack of any height.",
        "For consequences, describe only consequences explicitly supported by the supplied source. Do not assume that every accidental contact or violation automatically results in a red card.",
        "For Q&A clarifications, explain only what the supplied Q&A actually decides. Do not infer that a clarification independently prohibits a physical maneuver unless it says so.",
        "Writing style: Answer in natural, conversational prose, not a report template. Do not use labels or headings such as VERDICT, WHY, RULES, or similar. The default is 2-3 clear sentences with the reasoning and relevant rule number included naturally. Use more sentences when needed to explain all important conditions, exceptions, limits, calculations, or uncertainty. Never omit material information just to meet the default length. Avoid repeating the same stock sentence structure across responses. Choose a natural phrasing for each answer: sometimes state the conclusion first, sometimes lead with the relevant rule or condition, and vary transitions and sentence rhythm where appropriate. Do not force variety when a direct answer is clearest, but do not default to a fixed template. All factual meaning, rule references, conditions, exceptions, limits, calculations, and uncertainty must remain unchanged by stylistic choices. Avoid unnecessary introductions, filler, and long background explanations that do not help answer the exact question.",
        "The official manual and current official Achieve Q&A govern. The head referee makes event rulings.",
        "Official manual: " + MANUAL_URL,
        "Official Achieve Q&A: " + QA_URL
      ].join("\n");

      const context = [
        "QUESTION:\n" + question,
        "RETRIEVED OFFICIAL MANUAL SECTIONS:\n" + (manualText || "No manual sections were retrieved."),
        "RETRIEVED OFFICIAL ACHIEVE Q&A:\n" + (qaText || "The live Achieve Q&A page currently exposes no answered entries, or no relevant entry was retrieved. Do not invent one."),
        "SECONDARY QUICK REFERENCE:\n" + (fallbackText || "None supplied.")
      ].join("\n\n");

      const result = await env.AI.run(MODEL, {
        messages: [
          { role: "system", content: system },
          { role: "user", content: context }
        ],
        max_completion_tokens: 850,
        temperature: 0.45,
        chat_template_kwargs: { enable_thinking: false }
      });
      const answer = result?.choices?.[0]?.message?.content ?? result?.response ?? result?.output_text ?? "";
      if (typeof answer !== "string" || !answer.trim()) {
        const finishReason = result?.choices?.[0]?.finish_reason || "unknown";
        throw new Error("The model returned no text (finish reason: " + finishReason + ").");
      }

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

      return Response.json({
        answer: cleanAnswer,
        model: MODEL,
        sources: {
          manual: manualResult.ok ? "live official manual" : "quick-reference fallback",
          manualVersion: manualResult.ok ? detectManualVersion(manualResult.text) : null,
          qa: qaEntries.length ? "live official Achieve Q&A" : "no answered Achieve Q&A entries exposed by live page",
          retrievedRules: [...new Set(retrievedManual.map((c) => c.n))],
          retrievedSections: retrievedManual.map((c) => ({ rule: c.n, mainSection: c.mainSection, subsection: c.subsection, excerpt: c.text.slice(0, 2200) })),
          retrievedQa: retrievedQa.map((c) => c.n)
        }
      }, { headers: cors });
    } catch (error) {
      return Response.json({
        error: "The rule assistant could not complete that request. " + String(error && (error.message || error)).slice(0, 240)
      }, { status: 500, headers: cors });
    }
  }
};

async function fetchCachedText(url) {
  try {
    const cached = textCache.get(url);
    if (cached && cached.expires > Date.now()) return { ok: true, text: cached.text };
    const response = await fetch(url, {
      headers: { "User-Agent": "PinnaclePocket/1.1 rule-reference" }
    });
    if (!response.ok) return { ok: false, text: "" };
    const text = await response.text();
    textCache.set(url, { text, expires: Date.now() + CACHE_TTL * 1000 });
    return { ok: true, text };
  } catch (error) {
    return { ok: false, text: "" };
  }
}

function decodeEntities(value) {
  return value
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function cleanHtml(value) {
  return decodeEntities(value
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\\u0026/g, "&")
    .replace(/\\u003c/g, "<")
    .replace(/\\u003e/g, ">"))
    .replace(/\s+/g, " ")
    .trim();
}


function organizeManualChunks(chunks) {
  const organized = [];
  for (const chunk of chunks) {
    const rule = String(chunk.n || "");
    const top = rule.split(".")[0];
    let mainSection = "Competition foundations";
    let subsection = "Competition overview and policies";

    if (chunk.title === "Definition" || rule === "definition") {
      mainSection = "Competition foundations";
      subsection = "Official definitions";
    } else if (top === "2") {
      mainSection = "Robot design and construction";
      subsection = rule.startsWith("2.1") ? "Robot design and student-centered work" :
        rule === "2.2.1" ? "Robot size, safety, and inspection" :
        rule === "2.2.2" ? "Part modification and controller accessories" :
        rule === "2.2.3" ? "Required components and license plates" :
        rule === "2.2.4" ? "Optional components and custom plastic" :
        rule === "2.2.5" ? "Disallowed components" :
        rule.startsWith("2.3") ? "Robot code and programming" : "Robot requirements";
    } else if (["3", "4", "5"].includes(top)) {
      mainSection = "Match rules and gameplay";
      subsection = top === "3" ?
        (rule.startsWith("3.1") ? "Solo scoring" :
         rule.startsWith("3.2") ? "Solo starting positions" :
         rule.startsWith("3.3") ? "Solo match play" :
         rule.startsWith("3.4") ? "Solo troubleshooting and match issues" :
         rule.startsWith("3.5") ? "Solo rankings and tiebreakers" : "Solo driving matches") :
        top === "4" ? "Solo coding match rules" :
        (rule.startsWith("5.1") ? "Alliance scoring" :
         rule.startsWith("5.2") ? "Alliance starting positions and match changes" :
         rule.startsWith("5.3") ? "Additional alliance match rules" :
         rule.startsWith("5.4") ? "Alliance troubleshooting and match issues" :
         rule.startsWith("5.5") ? "Alliance ranking points" : "Alliance matches");
    } else if (["6", "7"].includes(top)) {
      mainSection = "Judging and event operations";
      subsection = top === "6" ?
        (rule.startsWith("6.1") ? "Engineering notebooks" :
         rule.startsWith("6.2") ? "Team interviews" :
         rule.startsWith("6.3") ? "Award deliberation" : "Judging and awards") :
        (rule.startsWith("7.1") ? "Event personnel" :
         rule.startsWith("7.2") ? "Event processes" :
         rule.startsWith("7.3") ? "Field parameters" :
         rule.startsWith("7.4") ? "Match parameters" : "Event operations");
    } else if (top === "1") {
      subsection = rule.startsWith("1.1") ? "Competition overview" :
        rule.startsWith("1.2") ? "Pinnacle game overview" :
        rule.startsWith("1.3") ? "Competition challenges" :
        rule.startsWith("1.4") ? "Program policies, teams, and supervision" :
        rule.startsWith("1.5") ? "Game objects and field zones" :
        rule.startsWith("1.6") ? "Fouls and penalties" : "Competition foundations";
    }

    // Preserve the controller-accessory exception as its own retrieval unit.
    // The official manual places this exception late in a long Rule 2.2.4 block,
    // so paragraph splitting or context limits must never hide it.
    if (rule === "2.2.4") {
      const sourceText = String(chunk.text || "");
      const accessoryMatch = sourceText.match(/Custom license plates,?\s*license plate holders,?\s*controller accessories,[\s\S]{0,900}?do not have to be designed or modified by student team members/i);
      if (accessoryMatch) {
        organized.push({
          ...chunk,
          mainSection,
          subsection: "Controller accessory exception",
          part: "controller-accessory-exception",
          text: accessoryMatch[0].replace(/\s+/g, " ").trim()
        });
      }
    }

    // Keep the original rule number, but split long rules into independently
    // retrievable paragraph-sized pieces so late exceptions are not truncated.
    const paragraphs = String(chunk.text || "").split(/\n+/).map((part) => part.trim()).filter(Boolean);
    const pieces = [];
    for (const paragraph of paragraphs) {
      if (paragraph.length <= 2000) {
        pieces.push(paragraph);
      } else {
        const sentences = paragraph.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [paragraph];
        let current = "";
        for (const sentence of sentences) {
          if (current && (current.length + sentence.length > 1800)) {
            pieces.push(current.trim());
            current = "";
          }
          current += sentence;
        }
        if (current.trim()) pieces.push(current.trim());
      }
    }
    if (!pieces.length) pieces.push(String(chunk.text || ""));
    pieces.forEach((piece, index) => {
      const lower = piece.toLowerCase();
      let detail = subsection;
      if (rule === "2.2.4") {
        if (/pneumatic|pressure|cylinder|valve|compressor/.test(lower)) detail = "Pneumatics";
        else if (/custom plastic|3d.print|flat.cut|12 custom|student.*document|controller accessor|basic spacer|adapter/.test(lower)) detail = "Custom plastic and listed exceptions";
        else if (/robits|tetris|vex exp|structural|mechanical|fastening hardware|any source|compliant wheel|magnet/.test(lower)) detail = "Permitted structural and mechanical components";
        else detail = "Other optional robot components";
      }
      organized.push({
        ...chunk,
        mainSection,
        subsection: detail,
        part: index + 1,
        text: piece
      });
    });
  }
  return organized;
}

function extractManualChunks(html) {
  // The official manual renders each numbered rule as a badge followed by an h4 title.
  // Remove Next.js script payloads first so duplicate serialized data is not indexed.
  const visibleHtml = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ");
  const headingPattern = /<span[^>]*font-mono[^>]*>(\d+(?:\.\d+){1,3})<\/span>\s*<h4[^>]*>([\s\S]*?)<\/h4>/gi;
  const headings = [...visibleHtml.matchAll(headingPattern)];
  const chunks = [];

  for (let i = 0; i < headings.length; i++) {
    const heading = headings[i];
    const start = heading.index + heading[0].length;
    const end = i + 1 < headings.length ? headings[i + 1].index : visibleHtml.length;
    const sectionHtml = visibleHtml.slice(start, end);
    const paragraphs = [];
    const blockPattern = /<(p|li|td)[^>]*>([\s\S]*?)<\/\1>/gi;
    let block;
    while ((block = blockPattern.exec(sectionHtml)) !== null) {
      const text = cleanHtml(block[2]);
      if (text && text.length > 2) paragraphs.push(text);
    }
    const text = paragraphs.join("\n").trim();
    if (text) {
      chunks.push({
        n: heading[1],
        title: cleanHtml(heading[2]),
        text: text.slice(0, 12000)
      });
    }
  }
  return chunks;
}


function extractDefinitionChunks(html) {
  // The manual's general and game-specific definitions are embedded in its Next.js data payload.
  const payloadPattern = /self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]\)/g;
  const payloads = [];
  let match;
  while ((match = payloadPattern.exec(html)) !== null) {
    try { payloads.push(JSON.parse(match[1])); } catch (error) {}
  }
  const source = payloads.join("\n");
  const marker = '"definitions":{';
  const markerIndex = source.indexOf(marker);
  if (markerIndex < 0) return [];

  const objectStart = markerIndex + '"definitions":'.length;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let objectEnd = -1;
  for (let i = objectStart; i < source.length; i++) {
    const char = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
    } else {
      if (char === '"') inString = true;
      else if (char === "{") depth++;
      else if (char === "}") {
        depth--;
        if (depth === 0) { objectEnd = i + 1; break; }
      }
    }
  }
  if (objectEnd < 0) return [];

  try {
    const definitions = JSON.parse(source.slice(objectStart, objectEnd));
    const all = [...(definitions.general || []), ...(definitions.gameSpecific || [])];
    return all.map((definition) => ({
      n: definition.label || "definition",
      title: definition.term || "Definition",
      text: flattenDefinitionText(definition.content)
    })).filter((definition) => definition.text.length > 10);
  } catch (error) {
    return [];
  }
}

function flattenDefinitionText(value) {
  const parts = [];
  function visit(item) {
    if (!item) return;
    if (Array.isArray(item)) { item.forEach(visit); return; }
    if (typeof item === "object") {
      if (typeof item.text === "string") parts.push(item.text);
      for (const [key, child] of Object.entries(item)) if (key !== "text") visit(child);
    }
  }
  visit(value);
  return parts.join(" ").trim();
}

function extractQaEntries(html) {
  if (/No questions yet|0 questions/i.test(cleanHtml(html))) return [];
  const entries = [];
  const articlePattern = /<article\b[^>]*>([\s\S]*?)<\/article>/gi;
  let match;
  while ((match = articlePattern.exec(html)) !== null) {
    const text = cleanHtml(match[1]);
    if (text.length > 80 && /\b(?:answered|answer|question|#\d+)\b/i.test(text)) {
      const id = text.match(/#?\s*(\d{1,4})\b/);
      entries.push({ n: id ? "#" + id[1] : "entry", title: "Achieve Q&A", text: text.slice(0, 3500) });
    }
  }
  return entries;
}

function rankChunks(question, chunks, limit) {
  const words = question.toLowerCase().match(/[a-z0-9.]{3,}/g) || [];
  const stop = new Set(["the","and","for","that","with","what","when","where","does","can","could","would","should","our","your","robot","team","match","this","from","into","have","has","are","was","were","will","about","one","two","how","many","much","does","their","they","them","then","than","not"]);
  const terms = [...new Set(words.filter((w) => !stop.has(w)))];
  const explicitRule = question.match(/\b(\d+(?:\.\d+){1,3})\b/);
  const asksControllerAccessories = /controller|scuff|external accessory|controller accessory/i.test(question);
  const ranked = chunks.map((chunk) => {
    const haystack = (chunk.n + " " + chunk.title + " " + (chunk.mainSection || "") + " " + (chunk.subsection || "") + " " + chunk.text).toLowerCase();
    let score = 0;
    for (const term of terms) {
      if (haystack.includes(term)) score += term.length >= 7 ? 3 : 2;
    }
    if (explicitRule && chunk.n === explicitRule[1]) score += 100;
    // Retrieve the explicit Rule 2.2.4 exception whenever a question concerns
    // external controller accessories. This exception overrides the general
    // custom-plastic limit and student design/documentation requirements.
    const chunkMentionsAccessoryException = /controller|accessor|scuff/i.test(
      chunk.title + " " + chunk.subsection + " " + chunk.text
    );
    // Match the exception by its actual subject, not one exact phrase.
    // Give it enough priority to outrank unrelated 2.2.4 paragraphs.
    if (asksControllerAccessories && chunk.n === "2.2.4" && chunkMentionsAccessoryException) score += 1000;
    if (asksControllerAccessories && chunk.n === "2.2.2") score += 70;

    // Keep the custom-plastic rule in context for 3D-printing and assembly questions.
    if (chunk.n === "2.2.4" && /custom|plastic|3d|printed|component|piece|assembly|assembled/i.test(question)) score += 40;
    if (chunk.n === "overview" && /overall|general|definition|what is/i.test(question)) score += 3;
    return { ...chunk, score };
  }).filter((c) => c.score > 0).sort((a, b) => b.score - a.score);
  // Reserve a slot for the exact Rule 2.2.4 controller-accessory exception.
  // Do not rely on keyword scoring alone: other 2.2.4 chunks mention controllers
  // in unrelated contexts and can otherwise crowd out this decisive exception.
  if (asksControllerAccessories) {
    const exception = ranked.find((c) =>
      c.n === "2.2.4" &&
      /controller accessories/i.test(c.text) &&
      /do not count towards the custom plastic parts limit/i.test(c.text) &&
      /do not have to be designed or modified by/i.test(c.text)
    );
    if (exception) {
      const selected = [exception, ...ranked.filter((c) => c !== exception)].slice(0, limit);
      return selected.map((c) => ({ ...c, text: c.text.slice(0, (explicitRule && c.n === explicitRule[1]) ? 5200 : 2200) }));
    }
  }
  return ranked.slice(0, limit).map((c) => ({ ...c, text: c.text.slice(0, (explicitRule && c.n === explicitRule[1]) ? 5200 : 2200) }));
}

function detectManualVersion(html) {
  const match = cleanHtml(html).match(/Version\s+(\d+\.\d+)/i);
  return match ? match[1] : "unknown";
}
