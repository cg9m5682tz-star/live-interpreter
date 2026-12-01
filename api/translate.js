const API_BASE = "https://api-free.deepl.com";
const MAX_ITEMS = 50;
const MAX_REQUEST_BYTES = 100_000;
const MAX_PARAGRAPH_LENGTH = 30_000;
const LANGUAGE_CODE = /^[A-Z]{2,3}(?:-[A-Z0-9]{2,8})*$/;

function sendJson(response, status, value) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.end(JSON.stringify(value));
}

function readBody(request) {
  if (typeof request.body === "string") {
    try {
      return JSON.parse(request.body);
    } catch {
      return null;
    }
  }
  return request.body;
}

module.exports = async function handler(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return sendJson(response, 405, { error: "Use POST to translate text." });
  }

  const apiKey = process.env.DEEPL_AUTH_KEY;
  if (!apiKey) {
    return sendJson(response, 503, { error: "DeepL is not configured. Add a DeepL API Free key as DEEPL_AUTH_KEY in Vercel." });
  }

  const input = readBody(request);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return sendJson(response, 400, { error: "Request body must be a JSON object." });
  }

  const { texts, sourceLang, targetLang } = input;
  if (
    !Array.isArray(texts) ||
    texts.length === 0 ||
    texts.length > MAX_ITEMS ||
    !texts.every((text) => typeof text === "string" && text.trim().length > 0 && text.length <= MAX_PARAGRAPH_LENGTH)
  ) {
    return sendJson(response, 400, { error: `texts must contain 1-${MAX_ITEMS} non-empty paragraphs, each no longer than ${MAX_PARAGRAPH_LENGTH} characters.` });
  }
  if (typeof targetLang !== "string" || !LANGUAGE_CODE.test(targetLang)) {
    return sendJson(response, 400, { error: "Choose a supported target language." });
  }
  if (typeof sourceLang !== "string" || (sourceLang !== "AUTO" && !LANGUAGE_CODE.test(sourceLang))) {
    return sendJson(response, 400, { error: "Choose a supported source language or Auto-detect." });
  }

  const payload = {
    text: texts,
    target_lang: targetLang,
    ...(sourceLang === "AUTO" ? {} : { source_lang: sourceLang }),
  };
  if (Buffer.byteLength(JSON.stringify(payload), "utf8") > MAX_REQUEST_BYTES) {
    return sendJson(response, 413, { error: "This translation batch is too large. Reduce the paragraph size and try again." });
  }

  try {
    const translationResponse = await fetch(`${API_BASE}/v2/translate`, {
      method: "POST",
      headers: {
        Authorization: `DeepL-Auth-Key ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const responseText = await translationResponse.text();
    let result;
    try {
      result = JSON.parse(responseText);
    } catch {
      result = {};
    }

    if (!translationResponse.ok) {
      if (translationResponse.status === 456) {
        return sendJson(response, 429, { error: "The DeepL API Free quota is exhausted. Check your DeepL account usage and try again next month." });
      }
      if (translationResponse.status === 401 || translationResponse.status === 403) {
        return sendJson(response, 503, { error: "DeepL rejected the API key. Check that DEEPL_AUTH_KEY is a valid API Free key." });
      }
      if (translationResponse.status === 400) {
        return sendJson(response, 400, { error: result.message || "DeepL rejected the language pair or text." });
      }
      if (translationResponse.status === 429) {
        return sendJson(response, 429, { error: "DeepL is rate-limiting requests. Wait briefly and try again." });
      }
      return sendJson(response, 502, { error: "DeepL could not complete the translation. Try again later." });
    }

    if (!Array.isArray(result.translations) || result.translations.length !== texts.length) {
      return sendJson(response, 502, { error: "DeepL returned an incomplete translation batch." });
    }
    return sendJson(response, 200, {
      translations: result.translations.map((item) => ({
        text: item.text,
        detectedSourceLanguage: item.detected_source_language,
      })),
    });
  } catch {
    return sendJson(response, 502, { error: "Could not reach DeepL. Check your connection and try again." });
  }
};
