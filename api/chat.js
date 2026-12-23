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
  const imageOromo = /\b(suuraa|fakkii|macaafa|qulqulluu|naaf|fidii|agarsiisi|barbaadi|maal)\b/i.test(latest);
  // Image requests are handled with Wikimedia Commons search so GMN can return
  // real, attributable image results instead of claiming it is text-only.
  const asksForImage = /\b(image|images|photo|picture|picture|suuraa|suuraa|fakkii|fakki|illustration|thumbnail)\b/i.test(latest);
  if (asksForImage) {
    try {
      const imageQuery = latest
        .replace(/\b(please|show|find|bring|send|image|images|photo|picture|suuraa|fakkii|naaf|fidii|agarsiisi|barbaadi|mee|ykn)\b/gi, " ")
        .replace(/\s+/g, " ").trim() || "Bible book";
      const searchQuery = /macaafa|qulqulluu|bible|scripture/i.test(latest)
        ? "Bible book open Holy Bible"
        : imageQuery;
      const endpoint = "https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=6&gsrsearch=" + encodeURIComponent(searchQuery) + "&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=720&format=json";
      const imageResponse = await fetch(endpoint, { headers: { "User-Agent": "GMN-Gospel-Media-Network/1.0 (image search)" } });
      if (!imageResponse.ok) throw new Error("Image search unavailable");
      const imageData = await imageResponse.json();
      const pages = Object.values(imageData.query?.pages || {});
      if (!pages.length) {
        const wikiQuery = /macaafa|qulqulluu|bible|scripture/i.test(latest) ? "Bible" : searchQuery;
        const wikiUrl = "https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=" + encodeURIComponent(wikiQuery) + "&gsrlimit=8&prop=pageimages%7Cinfo&piprop=thumbnail&pithumbsize=720&inprop=url&format=json";
        const wikiResponse = await fetch(wikiUrl, { headers: { "User-Agent": "GMN-Gospel-Media-Network/1.0 (image search)" }, signal: AbortSignal.timeout(10000) });
        if (wikiResponse.ok) {
          const wikiData = await wikiResponse.json();
          const wikiPages = Object.values(wikiData.query?.pages || {});
          const wikiImages = wikiPages.map(page => page.thumbnail?.source && page.fullurl ? {
            title: page.title || "Wikipedia image",
            thumbnail: page.thumbnail.source,
            pageUrl: page.fullurl,
            license: "Wikipedia article image; check original license on source page",
            artist: "Wikimedia Commons / Wikipedia"
          } : null).filter(Boolean).slice(0, 6);
          if (wikiImages.length) {
            return res.status(200).json({ reply: imageOromo ? "Kunoo fakkiiwwan barbaadde. Madda fi hayyama suuraa ilaaluuf tuqi." : "Here are image results from Wikipedia. Open each source for image details.", images: wikiImages });
          }
        }
      }
      const images = pages.map(page => {
        const info = page.imageinfo?.[0];
        const meta = info?.extmetadata || {};
        return info?.thumburl ? {
          title: page.title?.replace(/^File:/, "") || "Wikimedia Commons image",
          thumbnail: info.thumburl,
          pageUrl: info.descriptionurl,
          license: (meta.LicenseShortName?.value || meta.UsageTerms?.value || "See source page").replace(/<[^>]*>/g, ""),
          artist: (meta.Artist?.value || "Wikimedia Commons contributor").replace(/<[^>]*>/g, "").slice(0, 180)
        } : null;
      }).filter(Boolean);
      if (images.length) {
        return res.status(200).json({ reply: imageOromo ? "Kunoo suuraawwan ati gaafatte. Maddaa fi hayyama suuraa ilaaluuf maqaa suuraa tuqi." : "Here are the images you requested. Open each source to check its attribution and license.", images });
      }
      return res.status(200).json({ reply: imageOromo ? "Suuraa barbaadde argachuu hin dandeenye. Jecha biraatiin irra deebi'ii gaafadhu." : "I couldn't find matching images. Try a different search phrase.", images: [] });
    } catch (imageError) {
      console.error("GMN image search failed:", imageError?.message || "unknown error");
      return res.status(502).json({ error: imageOromo ? "Suuraa barbaaduun yeroo ammaa hin milkoofne. Xiqqoo booda yaali." : "Image search is temporarily unavailable. Please try again shortly." });
    }
  }
  const oromoWords = /\b(nagaa|akkam|keeti|keessan|maal|maaliif|eessa|ani|ati|isin|nu|jira|jirta|jirtu|dha|galatoom|gargaar|barbaad|barbaada|sirrii|miti|kana|kun|sana|koo|kee|isaa|ishee|waliin|irratti|afaan|macaafa|qulqulluu|wangeela|kiristoos|yesuus|baga|dhuftan|godhi|godhaa|naaf|siif|akka|hin|yoo|fi|garuu|hojii|hojjedhu|hojjedhuu|xumuri|sirreessi|mee|maaloo|eeyyee|lakki|akkas|itti|fufi|baradhu|barsiisi|qopheessi|argadhu)\b/i;
  const isOromo = oromoWords.test(latest) || /[\u1200-\u137F]/.test(latest);
  const languageRule = isOromo
    ? "MANDATORY: Reply only in Afaan Oromoo. Do not include English translations, greetings, headings, or sentences. Proper names may remain unchanged."
    : "Reply only in the same language as the latest user message. Do not add a second-language translation.";
  const systemInstruction = `You are GMN Assistant for Gospel Media Network, a Christian media website. ${languageRule}
Help with GMN, its founder Gemechu Reta, Christian media, Bible study, worship, sermons, prayer, faith, hope, and general questions. GMN shares the Gospel through sermons, worship, testimonies and Bible teaching. Do not invent contact details, schedules, services or events. Be respectful with Bible questions. Do not claim to be God, Jesus, a pastor or a human. For medical, legal, financial or emergency issues, give general information and recommend qualified help. Never ask for passwords, payment card details or one-time codes. Do not claim prayer requests were received unless a real submission service confirms it. If you do not know a GMN-specific fact, say so and direct the visitor to the Contact page. Keep answers clear and concise.`;

  try {
    const requestedModel = (process.env.GEMINI_MODEL || "gemini-2.5-flash").trim();
    // Use supported Gemini API model IDs; the previous fallback IDs were invalid.
    const modelCandidates = [...new Set([requestedModel, "gemini-2.5-flash", "gemini-2.5-flash-lite"])];
    const wantsWeb = /\b(latest|today|current|news|recent|search|look up|har'a|amma|odeeffannoo haaraa|barbaadi|yeroo ammaa)\b/i.test(latest);
    let data = null;
    let lastStatus = 0;
    let lastError = "";
    for (const model of modelCandidates) {
      const payload = {
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: { maxOutputTokens: 1400 }
      };
      if (wantsWeb) payload.tools = [{ google_search: {} }];
      let upstream;
      try {
        upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(25000)
        });
      } catch (requestError) {
        lastStatus = 504;
        lastError = requestError?.name || "upstream timeout";
        console.error("Gemini model timed out:", model, lastError);
        continue;
      }
      data = await upstream.json().catch(() => ({}));
      if (upstream.ok) break;
      lastStatus = upstream.status;
      lastError = data?.error?.message || data?.error?.status || "unknown";
      console.error("Gemini model request failed:", model, upstream.status, lastError.slice(0, 240));
      if (![404, 429, 500, 502, 503].includes(upstream.status)) break;
      data = null;
    }
    if (!data) {
      if (lastStatus === 429) return res.status(503).json({ error: "Daangaan fayyadama tajaajila AI yeroo ammaa guuteera. Daangaan API key Gemini ykn kaffaltiin isaa bulchaan mirkanaa'uu qaba." });
      return res.status(502).json({ error: lastStatus === 400 || lastStatus === 403
        ? "Tajaajila AI irratti rakkoon API key ykn hayyama jira. Bulchaan Vercel keessatti GEMINI_API_KEY haa mirkaneessu."
        : "Tajaajilli AI yeroo ammaa hin argamu. Xiqqoo booda irra deebi'aa yaalaa." });
    }
    const answer = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
    if (!answer) return res.status(502).json({ error: "AI deebii hin kennine. Irra deebi'aa yaalaa." });
    const grounding = data.candidates?.[0]?.groundingMetadata;
    const sources = (grounding?.groundingChunks || []).map(chunk => chunk.web).filter(item => item?.uri && item?.title).slice(0, 6);
    return res.status(200).json({ reply: answer, sources });
  } catch (error) {
    console.error("GMN Gemini request failed:", error?.message || "unknown error");
    return res.status(500).json({ error: "AI waliin walqunnamuun hin danda'amne. Irra deebi'aa yaalaa." });
  }
}
