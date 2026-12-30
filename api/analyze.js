// 依序嘗試：先用可免費上網搜尋的模型；不行就改成「只看照片、不上網」。
const ATTEMPTS = [
  { model: "gemini-2.5-flash-lite", search: true },
  { model: "gemini-3.5-flash-lite", search: false },
  { model: "gemini-3.6-flash", search: false }
];

// 沒有上網時，避免 AI 編造保固期限或網址。
const NO_SEARCH_RULE = `

【重要】這次無法上網搜尋。只能根據照片上看得到的文字回答：
- 照片沒有寫保固或保存期限時，durationValue 請填 null。
- sourceUrl 請填空字串。
- note 開頭請寫「未上網查詢，期限請自行確認」。`;

async function callGemini(apiKey, attempt, prompt, mimeType, base64) {
  const body = {
    contents: [{
      parts: [
        { text: attempt.search ? prompt : prompt + NO_SEARCH_RULE },
        { inline_data: { mime_type: mimeType, data: base64 } }
      ]
    }]
  };
  if (attempt.search) body.tools = [{ google_search: {} }];

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${attempt.model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body)
    }
  );
  return { status: response.status, ok: response.ok, data: await response.json() };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "伺服器尚未設定 GEMINI_API_KEY" });
  }

  const { prompt, mimeType, base64 } = req.body || {};
  if (!prompt || !mimeType || !base64) {
    return res.status(400).json({ error: "缺少照片或提示文字" });
  }

  const errors = [];
  for (const attempt of ATTEMPTS) {
    try {
      const result = await callGemini(apiKey, attempt, prompt, mimeType, base64);
      const text = (result.data.candidates?.[0]?.content?.parts || [])
        .map(p => p.text || "").join("");
      if (result.ok && /\{[\s\S]*\}/.test(text)) {
        return res.status(200).json(result.data);
      }
      const reason = result.data.error?.message || "沒有回傳可用的結果";
      errors.push(`${attempt.model}（${result.status}）：${reason}`);
    } catch (err) {
      errors.push(`${attempt.model}：${err.message}`);
    }
  }
  return res.status(502).json({ error: errors.join(" ／ ") });
}