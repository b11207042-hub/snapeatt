const ALLOWED_ORIGINS = [
  "https://snapeatt.vercel.app",   // thêm dòng này
  "https://aifood-eta.vercel.app",
  "http://localhost:3000",
  "http://127.0.0.1:5500",
];

const MODEL = "gemini-3.5-flash-lite";

const PROMPTS = {
  zh: `你是專業的營養分析助手。請辨識照片中的食物，並估算「一人份」的營養成分。
請使用繁體中文，只回傳 JSON，格式如下：
{
  "food_name": "餐點名稱",
  "ingredients": ["主要食材1", "主要食材2"],
  "calories": 數字,
  "protein": 數字,
  "carbs": 數字,
  "fat": 數字,
  "health_score": "例如 7/10",
  "advice": "一到兩句飲食建議"
}
如果照片中不是食物，food_name 填「無法辨識食物」，數值填 0，ingredients 填空陣列。`,
  vi: `Bạn là trợ lý phân tích dinh dưỡng chuyên nghiệp. Hãy nhận diện món ăn trong ảnh và ước tính dinh dưỡng cho MỘT khẩu phần.
Viết bằng tiếng Việt, chỉ trả về JSON theo đúng định dạng:
{
  "food_name": "tên món ăn",
  "ingredients": ["nguyên liệu chính 1", "nguyên liệu chính 2"],
  "calories": số,
  "protein": số,
  "carbs": số,
  "fat": số,
  "health_score": "ví dụ 7/10",
  "advice": "một đến hai câu lời khuyên ăn uống"
}
Nếu ảnh không phải món ăn, food_name ghi đúng "Không nhận diện được món ăn", các số ghi 0, ingredients là mảng rỗng.`,
};

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Content-Type": "application/json; charset=utf-8",
    };
    const reply = (obj, status = 200) =>
      new Response(JSON.stringify(obj), { status, headers: cors });

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return reply({ error: "Method not allowed" }, 405);
    if (!env.GEMINI_API_KEY) return reply({ error: "Chưa cài GEMINI_API_KEY trên Worker / Worker 尚未設定 GEMINI_API_KEY" }, 500);

    let body;
    try { body = await request.json(); } catch { return reply({ error: "請求格式錯誤 / Yêu cầu không hợp lệ" }, 400); }

    const { imageBase64, mimeType, lang } = body;
    if (!imageBase64) return reply({ error: "缺少圖片資料 / Thiếu dữ liệu ảnh" }, 400);
    if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
      return reply({ error: "不支援的圖片格式 / Định dạng ảnh không được hỗ trợ" }, 400);
    }

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": env.GEMINI_API_KEY,
          },
          body: JSON.stringify({
            contents: [{
              parts: [
                { inline_data: { mime_type: mimeType, data: imageBase64 } },
                { text: PROMPTS[lang] || PROMPTS.zh },
              ],
            }],
            generationConfig: { responseMimeType: "application/json" },
          }),
        }
      );

      if (res.status === 429) return reply({ error: "今日額度已用完，請稍後再試 / Hôm nay đã hết lượt, hãy thử lại sau" }, 429);
      if (!res.ok) {
        console.error("Gemini error", res.status, await res.text());
        return reply({ error: "AI 服務暫時無法使用 / Dịch vụ AI tạm thời không dùng được" }, 502);
      }

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) return reply({ error: "AI 沒有回傳結果 / AI không trả về kết quả" }, 502);

      return reply(JSON.parse(text));
    } catch (e) {
      console.error(e);
      return reply({ error: "分析失敗，請再試一次 / Phân tích thất bại, hãy thử lại" }, 500);
    }
  },
};
