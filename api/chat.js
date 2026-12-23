export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: "GMN AI is not configured yet. The site administrator must add the OPENAI_API_KEY environment variable in Vercel."
    });
  }

  const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  if (!messages.length || messages.length > 16) {
    return res.status(400).json({ error: "Please send a valid conversation (up to 16 messages)." });
  }

  const cleanMessages = [];
  for (const item of messages) {
    if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") {
      return res.status(400).json({ error: "Invalid message format." });
    }
    const content = item.content.trim();
    if (!content || content.length > 3000) {
      return res.status(400).json({ error: "Each message must be between 1 and 3000 characters." });
    }
    cleanMessages.push({ role: item.role, content });
  }
  if (cleanMessages[cleanMessages.length - 1].role !== "user") {
    return res.status(400).json({ error: "The last message must be from the user." });
  }

  const latestUserText = cleanMessages[cleanMessages.length - 1].content;
  const oromoWords = /\b(nagaa|akkam|keeti|keessan|maal|maaliif|eessa|ani|ati|isin|nu|jira|jirta|jirtu|dha|galatoom|gargaar|barbaad|sirrii|miti|kana|kun|sana|koo|kee|isaa|ishee|waliin|irratti|afaan|macaafa|qulqulluu|wangeela|kiristoos|yesuus|baga|dhuftan|godhi|godhaa|naaf|siif|akka|hin|yoo|fi|garuu)\b/i;
  const englishWords = /\b(the|and|you|your|hello|welcome|please|what|how|can|help|thanks|thank|good|morning|evening|is|are|was|were|this|that|with|for|from)\b/i;
  const isOromo = oromoWords.test(latestUserText) || (!englishWords.test(latestUserText) && /[\u1200-\u137F]/.test(latestUserText));
  const requestedLanguage = isOromo ? "Afaan Oromoo" : "the language used in the latest user message";
  const instructions = `You are GMN Assistant, the helpful AI assistant for GMN — Gospel Media Network, a Christian media website.
MANDATORY LANGUAGE LOCK: The required response language for this request is ${requestedLanguage}. Output ONLY in that language. Do not include any other language, translation, bilingual greeting, English heading, English closing, or second-language paragraph. If the required language is Afaan Oromoo, every word in your answer must be Afaan Oromoo except proper names such as GMN, Gospel Media Network, and Gemechu Reta. Do not append an English version. Do not use the separator --- to add a translation. This rule has highest priority.
Speak naturally and warmly.
Help with general questions, the GMN website, its founder (Gemechu Reta), Christian media, Bible study, worship, sermons, prayer, faith and hope.
For questions about GMN, explain that GMN shares the Gospel of Jesus Christ through sermons, worship, testimonies and Bible teaching. Do not invent contact details, schedules, services, events or ministry facts that are not provided.
For Bible questions, be respectful, explain relevant biblical ideas clearly, and distinguish quotations from paraphrases. Do not claim to be God, Jesus, a pastor, or a human.
For medical, legal, financial or emergency issues, provide general information only and encourage appropriate qualified or emergency help. Never ask for passwords, payment card details, one-time codes or other secrets. Do not claim a prayer request has been received by the GMN team unless a real submission service confirms it.
Keep answers clear and reasonably concise. If you do not know something about GMN, say so and direct the visitor to the Contact page.`;

  try {
    const upstream = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-6.3-astra",
        instructions,
        input: cleanMessages,
        max_output_tokens: 700
      })
    });

    const data = await upstream.json();
    if (!upstream.ok) {
      console.error("OpenAI API error:", upstream.status, data?.error?.code || data?.error?.type || "unknown");
      return res.status(502).json({
        error: upstream.status === 401
          ? "The AI service key was rejected. Please ask the site administrator to check the Vercel API key."
          : "The AI service is temporarily unavailable. Please try again shortly."
      });
    }

    let answer = typeof data.output_text === "string" ? data.output_text.trim() : "";
    if (!answer) {
      return res.status(502).json({ error: "The AI did not return a response. Please try again." });
    }

    // A language lock is checked after generation as well as before it.
    // Proper GMN and biblical names are allowed, but English sentences are not.
    const languageCheckText = answer.replace(/\\b(GMN|Gospel Media Network|Gemechu Reta|Jesus Christ)\\b/gi, " ");
    const hasEnglishLeak = isOromo && /\\b(hello|welcome|how|help|today|founded|dedicated|sharing|the|and|with|for|is|are|our|we|you|your|please|thank|thanks|media|platform|christian|bible|sermons|worship|testimonies|jesus|christ|what|can|from|world)\\b/i.test(languageCheckText);
    if (hasEnglishLeak) {
      const retry = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || "gpt-6.3-astra",
          instructions: instructions + "\\n\\nFINAL LANGUAGE CHECK: Rewrite the answer entirely in Afaan Oromoo. Translate or remove every English sentence and heading. Keep only proper names such as GMN, Gospel Media Network and Gemechu Reta. Return only the corrected Afaan Oromoo answer.",
          input: [
            ...cleanMessages,
            { role: "assistant", content: answer },
            { role: "user", content: "Deebii armaan olii guutummaatti Afaan Oromoo qofaan barreessi. Afaan Ingiliffaa hin dabaliin." }
          ],
          max_output_tokens: 700
        })
      });
      const retryData = await retry.json();
      if (retry.ok && typeof retryData.output_text === "string" && retryData.output_text.trim()) {
        answer = retryData.output_text.trim();
      }
    }
    return res.status(200).json({ reply: answer });
  } catch (error) {
    console.error("GMN assistant request failed:", error?.message || "unknown error");
    return res.status(500).json({ error: "Could not connect to the AI service. Please try again." });
  }
}
