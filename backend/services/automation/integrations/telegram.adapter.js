import axios from "axios";

const TG_API = "https://api.telegram.org";

export async function verifyTelegramBot(botToken) {
  const token = botToken || process.env.TELEGRAM_BOT_TOKEN || "";
  if (!token) {
    throw new Error("Telegram bot token is required.");
  }
  const { data } = await axios.get(`${TG_API}/bot${token}/getMe`, {
    timeout: 10000,
  });
  if (!data?.ok) {
    throw new Error(data?.description || "Telegram bot verification failed.");
  }
  return {
    accountIdentifier: String(data.result.id),
    accountName: `@${data.result.username}`,
    metadata: {
      botId: data.result.id,
      botUsername: data.result.username,
    },
  };
}

export async function sendTelegramMessage(botToken, { chatId, text }) {
  const token = botToken || process.env.TELEGRAM_BOT_TOKEN || "";
  if (!token) throw new Error("Telegram bot token is missing.");
  if (!chatId || !text) {
    throw new Error("Telegram chatId and text are required.");
  }
  const { data } = await axios.post(
    `${TG_API}/bot${token}/sendMessage`,
    {
      chat_id: String(chatId),
      text: String(text).slice(0, 4096),
      parse_mode: "Markdown",
    },
    { timeout: 10000 }
  );
  if (!data?.ok) {
    throw new Error(data?.description || "Telegram sendMessage failed.");
  }
  return {
    externalActionId: `tg-${data.result?.message_id}`,
    messageId: data.result?.message_id,
    chatId: String(chatId),
  };
}
