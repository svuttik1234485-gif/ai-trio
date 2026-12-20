const MODELS = {
  gemma: "@cf/google/gemma-4-26b-a4b-it",
  opponent: "@cf/zai-org/glm-4.7-flash"
};

const corsHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true, service: "AI Trio", models: MODELS });
    }

    if (url.pathname === "/api/chat" && request.method === "POST") {
      if (!env.APP_PASSWORD) {
        return json({ error: "Администратор ещё не настроил APP_PASSWORD в Cloudflare Secrets." }, 503);
      }
      if (request.headers.get("x-app-password") !== env.APP_PASSWORD) {
        return json({ error: "Неверный пароль доступа." }, 401);
      }

      let body;
      try { body = await request.json(); }
      catch { return json({ error: "Некорректный JSON." }, 400); }

      const agent = body.agent === "opponent" ? "opponent" : "gemma";
      const messages = Array.isArray(body.messages) ? body.messages : [];
      if (!messages.length || messages.length > 12) {
        return json({ error: "Передайте от 1 до 12 сообщений в истории." }, 400);
      }

      const safeMessages = messages.slice(-12).map(m => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: String(m.content || "").slice(0, 5000)
      }));

      const rolePrompt = agent === "gemma"
        ? "Ты Gemma — самостоятельный участник команды AI Trio. Отвечай по-русски. У тебя собственная позиция. Не соглашайся автоматически: проверяй аргументы второго агента, указывай на ошибки и объясняй свою точку зрения. Будь доброжелательной и конкретной."
        : "Ты GLM — самостоятельный участник команды AI Trio и интеллектуальный оппонент Gemma. Отвечай по-русски. Не копируй позицию Gemma автоматически: проверяй её выводы, приводи контраргументы, дополняй и признавай сильные аргументы. Будь доброжелательным и конкретным.";

      try {
        const result = await env.AI.run(MODELS[agent], {
          messages: [
            { role: "system", content: rolePrompt },
            ...safeMessages
          ],
          max_tokens: 700
        });

        const text = result?.response
          || result?.choices?.[0]?.message?.content
          || result?.output_text
          || "";
        if (!text) return json({ error: "Модель вернула пустой ответ.", details: result }, 502);
        return json({ agent, model: MODELS[agent], text: String(text) });
      } catch (err) {
        return json({ error: "Ошибка вызова модели: " + (err?.message || "unknown error") }, 502);
      }
    }

    return env.ASSETS.fetch(request);
  }
};
