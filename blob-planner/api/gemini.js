// Vercel serverless function. The Gemini key lives ONLY in the
// GEMINI_API_KEY environment variable on the server — never in client code.
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

async function callGemini(prompt) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    const err = new Error("GEMINI_API_KEY is not set on the server.");
    err.status = 501;
    throw err;
  }
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 1024 },
      }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.message || `Gemini error ${res.status}`);
    err.status = res.status === 429 ? 429 : 502;
    throw err;
  }
  return data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { mode, text, tasks, today } = req.body || {};
  try {
    if (mode === "braindump") {
      if (!text?.trim()) return res.status(400).json({ error: "Empty brain dump" });
      const prompt = `You are Blob, a personal butler planner. Today is ${today}.
Turn this brain dump into sorted tasks. Reply with ONLY a JSON array, no markdown.
Each item: {"title": string, "date": "YYYY-MM-DD", "time": "HH:MM" or "", "priority": "high"|"normal"|"low"}
Infer dates from words like tomorrow, next week, Friday. If no date, use today.
Sort by date, then priority (high first). Keep titles short.

Brain dump:
${text.slice(0, 4000)}`;
      const raw = await callGemini(prompt);
      const match = raw.match(/\[[\s\S]*\]/);
      const parsed = match ? JSON.parse(match[0]) : [];
      const clean = (Array.isArray(parsed) ? parsed : [])
        .filter((t) => t && typeof t.title === "string" && t.title.trim())
        .slice(0, 30)
        .map((t) => ({
          title: t.title.trim().slice(0, 120),
          date: /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date : today,
          time: /^\d{2}:\d{2}$/.test(t.time || "") ? t.time : "",
          priority: ["high", "normal", "low"].includes(t.priority) ? t.priority : "normal",
        }));
      return res.status(200).json({ tasks: clean });
    }

    if (mode === "tip") {
      const list = (tasks || []).slice(0, 20)
        .map((t) => `- ${t.title} (${t.date}${t.time ? " " + t.time : ""}, ${t.priority})`)
        .join("\n") || "(no tasks yet)";
      const prompt = `You are Blob, a friendly personal butler. Today is ${today}.
My open tasks:
${list}
Give ONE short tip: my first move today and why, max 25 words. Plain text only, no markdown.`;
      const tip = (await callGemini(prompt)).trim().slice(0, 300);
      return res.status(200).json({ tip });
    }

    return res.status(400).json({ error: "Unknown mode" });
  } catch (e) {
    return res.status(e.status || 500).json({ error: e.message });
  }
}
