const API_BASE = "https://api-free.deepl.com";

function sendJson(response, status, value) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.end(JSON.stringify(value));
}

module.exports = async function handler(request, response) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return sendJson(response, 405, { error: "Use GET to load supported languages." });
  }

  const apiKey = process.env.DEEPL_AUTH_KEY;
  if (!apiKey) {
    return sendJson(response, 503, { error: "DeepL is not configured. Add a DeepL API Free key as DEEPL_AUTH_KEY in Vercel." });
  }

  try {
    const headers = { Authorization: `DeepL-Auth-Key ${apiKey}` };
    const [sourceResponse, targetResponse] = await Promise.all([
      fetch(`${API_BASE}/v2/languages?type=source`, { headers }),
      fetch(`${API_BASE}/v2/languages?type=target`, { headers }),
    ]);

    if (!sourceResponse.ok || !targetResponse.ok) {
      return sendJson(response, 502, { error: "DeepL could not provide its supported language list. Check the API key and try again." });
    }

    const [source, target] = await Promise.all([sourceResponse.json(), targetResponse.json()]);
    if (!Array.isArray(source) || !Array.isArray(target)) {
      return sendJson(response, 502, { error: "DeepL returned an invalid language list." });
    }

    return sendJson(response, 200, {
      source: source.map(({ language, name }) => ({ language, name })),
      target: target.map(({ language, name }) => ({ language, name })),
    });
  } catch {
    return sendJson(response, 502, { error: "Could not reach DeepL. Check the deployment and try again." });
  }
};
