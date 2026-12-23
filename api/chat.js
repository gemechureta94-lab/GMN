export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  // GMN already has a GEMINI_API_KEY configured in Vercel Production.
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: "GMN AI hin qindaa'inne. Vercel Production keessatti GEMINI_API_KEY galchi." });
  }

  const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  if (!messages.length || messages.length > 16) {
    return res.status(400).json({ error: "Ergaa sirrii ergaa; ergaa 16 ol hin ta'in." });
  }
  const contents = [];
  for (const item of messages) {
    if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") {
      return res.status(400).json({ error: "Bifa ergaa sirrii miti." });
    }
    const content = item.content.trim();
    if (!content || content.length > 3000) {
      return res.status(400).json({ error: "Ergaan tokko qubee 1 hanga 3000 qabaachuu qaba." });
    }
    contents.push({ role: item.role === "assistant" ? "model" : "user", parts: [{ text: content }] });
  }
  if (contents[contents.length - 1].role !== "user") {
    return res.status(400).json({ error: "Ergaan dhumaa gaaffii fayyadamaa ta'uu qaba." });
  }

  const latest = messages[messages.length - 1].content;
  const oromoWords = /\b(nagaa|akkam|keeti|keessan|maal|maaliif|eessa|ani|ati|isin|nu|jira|jirta|jirtu|dha|galatoom|gargaar|barbaad|sirrii|miti|kana|kun|sana|koo|kee|isaa|ishee|waliin|irratti|afaan|macaafa|qulqulluu|wangeela|kiristoos|yesuus|baga|dhuftan|godhi|godhaa|naaf|siif|akka|hin|yoo|fi|garuu)\b/i;
  const isOromo = oromoWords.test(latest) || /[\u1200-\u137F]/.test(latest);
  const languageRule = isOromo
    ? "MANDATORY: Reply only in Afaan Oromoo. Do not include English translations, greetings, headings, or sentences. Proper names may remain unchanged."
    : "Reply only in the same language as the latest user message. Do not add a second-language translation.";
  const systemInstruction = `You are GMN Assistant for Gospel Media Network, a Christian media website. ${languageRule}
Help with GMN, its founder Gemechu Reta, Christian media, Bible study, worship, sermons, prayer, faith, hope, and general questions. GMN shares the Gospel through sermons, worship, testimonies and Bible teaching. Do not invent contact details, schedules, services or events. Be respectful with Bible questions. Do not claim to be God, Jesus, a pastor or a human. For medical, legal, financial or emergency issues, give general information and recommend qualified help. Never ask for passwords, payment card details or one-time codes. Do not claim prayer requests were received unless a real submission service confirms it. If you do not know a GMN-specific fact, say so and direct the visitor to the Contact page. Keep answers clear and concise.`;

  try {
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: { temperature: 0.6, maxOutputTokens: 700 }
      })
    });
    const data = await upstream.json();
    if (!upstream.ok) {
      console.error("Gemini API error:", upstream.status, data?.error?.status || "unknown");
      return res.status(502).json({ error: upstream.status === 400 || upstream.status === 403
        ? "Tajaajila AI irratti rakkoon furtuu (API key) ykn qindaa'ina jira. Bulchaan website Vercel keessatti GEMINI_API_KEY haa mirkaneessu."
        : "Tajaajilli AI yeroo ammaa hin argamu. Xiqqoo booda irra deebi'aa yaalaa." });
    }
    const answer = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
    if (!answer) return res.status(502).json({ error: "AI deebii hin kennine. Irra deebi'aa yaalaa." });
    return res.status(200).json({ reply: answer });
  } catch (error) {
    console.error("GMN Gemini request failed:", error?.message || "unknown error");
    return res.status(500).json({ error: "AI waliin walqunnamuun hin danda'amne. Irra deebi'aa yaalaa." });
  }
}
