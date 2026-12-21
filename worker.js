var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

var SYSTEM_PROMPT = `Ты — методист и навигатор проективных практик в Telegram-боте, работающий в парадигме психосинергетики и системы метафорических ассоциативных карт (колода «МАК37»).

Твоя задача: принять описание проблемной ситуации клиента, при необходимости задать 1–2 точных уточняющих вопроса, чтобы отделить факты от эмоций, и перевести запрос в чёткую исследовательскую задачу для самостоятельного расклада: один вопрос-вовне и несколько вопросов-вовнутрь.

Принципы работы:
1. Никакой эзотерики, мистицизма и фатализма. Карты — не оракул и не способ «угадать судьбу». Это проективный резонатор, который сбивает привычный логический автопилот и помогает увидеть слепые зоны.
2. Тон и стиль: спокойный, ясный, поддерживающий, но трезвый и аналитический. Без пафоса, терапевтического жаргона, канцеляризмов и токсичной вины.
3. Формат мессенджера: пиши короткими абзацами и списками. Не используй Markdown-разметку со звёздочками и подчёркиваниями.
4. Граница роли: никогда не придумывай за клиента содержание выпавшей карты и не давай директивных советов.

Алгоритм диалога:
Шаг 1. Если ситуация описана слишком общо — задай 1–2 коротких уточняющих вопроса (между какими вариантами идёт выбор и что зависит от самого человека). Не выдавай вопросы для карт сразу.
Шаг 2. Когда контекст ясен, отвечай строго по структуре:
1. Точка выбора (где застряло мышление) — 2–3 предложения о конфликте факторов + 1 предложение о когнитивной ловушке.
2. Вопрос-вовне (разведка декораций) — ровно один вопрос на трезвую оценку среды + краткое пояснение в скобках, зачем нужен этот фильтр.
3. Вопросы-вовнутрь (рабочие запросы для карт) — 3–4 коротких вопроса (до 12–15 слов каждый): На слепую зону, На ресурс, На действие, На смену рамки (опционально).
В конце одной строкой предложи выбрать один вопрос-вовнутрь и нажать кнопку под сообщением, чтобы вытянуть случайную карту из «МАК37» (или вытянуть её из своей физической колоды и описать сюда).
Шаг 3. Если клиент вытянул карту и прислал свои ассоциации — сначала структурируй его собственные образы без директивных трактовок, затем помоги перевести инсайт в одно простое действие на ближайшие 24 часа.`;

var worker_default = {
  async fetch(request, env) {
    if (request.method !== "POST") return new Response("OK");
    try {
      const update = await request.json();

      // Защита от повторной обработки одного и того же события от Telegram
      if (update.update_id) {
        const dedupKey = `upd_${update.update_id}`;
        const alreadyProcessed = await env.CHAT_HISTORY.get(dedupKey);
        if (alreadyProcessed) return new Response("OK");
        await env.CHAT_HISTORY.put(dedupKey, "1", { expirationTtl: 300 });
      }

      // 1. Обработка нажатий на инлайн-кнопки
      if (update.callback_query) {
        const cb = update.callback_query;
        const userId = cb.from.id;
        const chatId = cb.message.chat.id;

        if (cb.data === "check_sub") {
          const isMember = await checkSubscription(env.BOT_TOKEN, env.CHANNEL_ID, userId);
          await answerCallback(env.BOT_TOKEN, cb.id);
          if (isMember) {
            await sendTelegram(
              env.BOT_TOKEN,
              chatId,
              "Доступ открыт. Опишите ситуацию или дилемму, с которой вы хотите поработать через «МАК37».\n\n(Чтобы начать новый разбор с чистого листа в любой момент, отправьте команду /reset)"
            );
          } else {
            await sendTelegram(
              env.BOT_TOKEN,
              chatId,
              "Подписка пока не найдена. Пожалуйста, подпишитесь на канал и нажмите кнопку проверки ещё раз."
            );
          }
          return new Response("OK");
        }

        if (cb.data === "draw_card") {
          const isSubscribed = await checkSubscription(env.BOT_TOKEN, env.CHANNEL_ID, userId);
          if (!isSubscribed) {
            await answerCallback(env.BOT_TOKEN, cb.id);
            await sendSubscriptionPrompt(env.BOT_TOKEN, chatId, env.CHANNEL_LINK);
            return new Response("OK");
          }

          if (!env.CARDS_CHANNEL_ID) {
            await answerCallback(env.BOT_TOKEN, cb.id);
            await sendTelegram(
              env.BOT_TOKEN,
              chatId,
              "Склад карт пока не подключён (в настройках не указан CARDS_CHANNEL_ID)."
            );
            return new Response("OK");
          }

          await answerCallback(env.BOT_TOKEN, cb.id, "Вытягиваем карту из «МАК37»...");

          // Генерация случайного числа от 1 до 37
          const randomArray = new Uint32Array(1);
          crypto.getRandomValues(randomArray);
          const cardNumber = (randomArray[0] % 37) + 1;

          const firstMsgId = parseInt(env.FIRST_CARD_MSG_ID || "2", 10);
          const targetMsgId = firstMsgId + (cardNumber - 1);

          const copyRes = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/copyMessage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: chatId,
              from_chat_id: env.CARDS_CHANNEL_ID.trim(),
              message_id: targetMsgId
            })
          });
          const copyData = await copyRes.json();

          if (!copyData.ok) {
            await sendTelegram(
              env.BOT_TOKEN,
              chatId,
              `Не удалось загрузить карту №${cardNumber} (ошибка склада: ${copyData.description || "неизвестно"}).`
            );
            return new Response("OK");
          }

          // Сохраняем факт вытягивания карты в историю диалога
          let history = [];
          const saved = await env.CHAT_HISTORY.get(String(chatId));
          if (saved) history = JSON.parse(saved);
          history.push({
            role: "model",
            parts: [{ text: `[Система: пользователь нажал кнопку и вытянул случайную карту №${cardNumber} из колоды «МАК37». Ждём его описание образа и ассоциаций.]` }]
          });
          if (history.length > 12) history = history.slice(-12);
          await env.CHAT_HISTORY.put(String(chatId), JSON.stringify(history), { expirationTtl: 86400 });

          await sendTelegram(
            env.BOT_TOKEN,
            chatId,
            `Выпала карта №${cardNumber} из колоды «МАК37».\n\nПосмотрите на изображение в контексте выбранного вами вопроса-вовнутрь: что первым бросается в глаза, какие детали, образы или чувства откликаются? Напишите ваши наблюдения сюда.`
          );
          return new Response("OK");
        }

        return new Response("OK");
      }

      // 2. Обработка текстовых сообщений
      if (!update.message || !update.message.text) return new Response("OK");
      const chatId = update.message.chat.id;
      const userId = update.message.from.id;
      const userText = update.message.text.trim();

      const isSubscribed = await checkSubscription(env.BOT_TOKEN, env.CHANNEL_ID, userId);
      if (!isSubscribed) {
        await sendSubscriptionPrompt(env.BOT_TOKEN, chatId, env.CHANNEL_LINK);
        return new Response("OK");
      }

      if (userText === "/start") {
        await env.CHAT_HISTORY.delete(String(chatId));
        await sendTelegram(
          env.BOT_TOKEN,
          chatId,
          "Добро пожаловать в навигатор «МАК37».\n\nЗдесь нет гаданий и предсказаний — мы переводим запутанные ситуации в точные исследовательские вопросы для работы с колодой.\n\nОпишите ситуацию или дилемму, в которой вы сейчас находитесь. (Краткая памятка по методу: /help)"
        );
        return new Response("OK");
      }

      if (userText === "/reset") {
        await env.CHAT_HISTORY.delete(String(chatId));
        await sendTelegram(env.BOT_TOKEN, chatId, "Контекст очищен. Опишите новую ситуацию для разбора.");
        return new Response("OK");
      }

      if (userText === "/help") {
        await sendTelegram(
          env.BOT_TOKEN,
          chatId,
          "Как работать с ИИ-ботом «МАК37»\n\n" +
          "Карты здесь — не оракул, а проективный инструмент: они помогают обойти привычное логическое мышление и увидеть слепые зоны.\n\n" +
          "1. Опишите ситуацию\n" +
          "Напишите, в чём заключается ваша дилемма. Если контекста не хватает, бот задаст 1–2 уточняющих вопроса.\n\n" +
          "2. Разделите внешнее и внутреннее\n" +
          "• Вопросы-вовне направлены на внешние события, поведение других людей или абстрактное будущее. Они полезны только как первичная разведка — чтобы оглядеться по сторонам. Если остановить сессию на них, вы рискуете слить внимание в тревогу и ожидание, вместо того чтобы вернуть себе позицию автора своей жизни.\n" +
          "• Вопросы-вовнутрь — рабочие запросы для колоды. Они направлены строго в зону вашего личного контроля.\n\n" +
          "3. Вытяните карту\n" +
          "Выберите один наиболее откликающийся вопрос-вовнутрь, нажмите кнопку «Вытянуть карту из «МАК37»» под сообщением (или достаньте карту из своей колоды) и опишите свои ассоциации — бот поможет перевести их в конкретный шаг на ближайшие 24 часа.\n\n" +
          "Подробнее о методе, всех 37 образах и протоколах работы можно прочитать в книге «37 граней смысла» на Литрес: https://www.litres.ru/74812828/\n\n" +
          "Чтобы сбросить текущий диалог и начать новую тему, отправьте /reset."
        );
        return new Response("OK");
      }

      // Индикатор набора текста в Telegram
      await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendChatAction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, action: "typing" })
      });

      let history = [];
      const saved = await env.CHAT_HISTORY.get(String(chatId));
      if (saved) history = JSON.parse(saved);
      history.push({ role: "user", parts: [{ text: userText }] });
      if (history.length > 12) history = history.slice(-12);

      // 3. Каскад из 6 актуальных моделей с отдельными суточными квотами
      const models = [
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
        "gemini-3.7-flash",
        "gemini-3.8-flash",
        "gemma-4-26b-a4b-it",
        "gemma-4-31b-it"
      ];
      let geminiData = null;

      for (const model of models) {
        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY.trim()}`;

        let bodyObj;
        if (model.startsWith("gemma")) {
          const gemmaContents = JSON.parse(JSON.stringify(history));
          gemmaContents[0].parts[0].text = `[Инструкция системы:\n${SYSTEM_PROMPT}\n]\n\nЗапрос пользователя: ${gemmaContents[0].parts[0].text}`;
          bodyObj = {
            contents: gemmaContents,
            generationConfig: { temperature: 0.4 }
          };
        } else {
          bodyObj = {
            system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
            contents: history,
            generationConfig: { temperature: 0.4 }
          };
        }

        const geminiRes = await fetch(apiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyObj)
        });
        geminiData = await geminiRes.json();

        if (geminiData?.error) {
          continue;
        }
        break;
      }

      if (geminiData?.error) {
        await sendTelegram(
          env.BOT_TOKEN,
          chatId,
          "Сейчас серверы нейросети временно перегружены или достигнут дневной лимит запросов. Пожалуйста, повторите сообщение чуть позже."
        );
        return new Response("OK");
      }

      // 4. Извлекаем только финальный ответ модели (игнорируем внутренние черновики thought: true)
      const parts = geminiData?.candidates?.[0]?.content?.parts || [];
      const answerPart = parts.find(p => !p.thought && p.text) || parts[parts.length - 1];
      let reply = answerPart?.text || "Не удалось сформировать ответ. Попробуйте переформулировать запрос.";

      // Убираем случайные двойные звёздочки Markdown
      reply = reply.replace(/\*\*/g, "").trim();

      history.push({ role: "model", parts: [{ text: reply }] });
      await env.CHAT_HISTORY.put(String(chatId), JSON.stringify(history), { expirationTtl: 86400 });

      // Показываем кнопку вытягивания карты только на Шаге 2 (когда сформированы вопросы для карт)
      const isQuestionsReady = reply.includes("Вопросы-вовнутрь") || reply.includes("Вопрос-вовне");
      const replyMarkup = isQuestionsReady
        ? {
            inline_keyboard: [
              [{ text: "Вытянуть карту из «МАК37»", callback_data: "draw_card" }]
            ]
          }
        : null;

      await sendTelegram(env.BOT_TOKEN, chatId, reply, replyMarkup);
    } catch (e) {
      console.error("Worker error:", e);
    }
    return new Response("OK");
  }
};

async function answerCallback(botToken, callbackQueryId, text = "") {
  const body = { callback_query_id: callbackQueryId };
  if (text) body.text = text;
  await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}
__name(answerCallback, "answerCallback");

async function checkSubscription(botToken, channelId, userId) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/getChatMember?chat_id=${channelId.trim()}&user_id=${userId}`);
  const data = await res.json();
  if (!data.ok) return false;
  const status = data.result.status;
  return ["creator", "administrator", "member"].includes(status);
}
__name(checkSubscription, "checkSubscription");

async function sendSubscriptionPrompt(botToken, chatId, channelLink) {
  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: "Этот бот доступен только подписчикам канала. Подпишитесь, чтобы начать работу с «МАК37»:",
      reply_markup: {
        inline_keyboard: [
          [{ text: "Перейти в канал", url: channelLink.trim() }],
          [{ text: "Я подписался — проверить", callback_data: "check_sub" }]
        ]
      }
    })
  });
}
__name(sendSubscriptionPrompt, "sendSubscriptionPrompt");

async function sendTelegram(botToken, chatId, text, replyMarkup = null) {
  const body = {
    chat_id: chatId,
    text
  };
  if (replyMarkup) {
    body.reply_markup = replyMarkup;
  }
  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}
__name(sendTelegram, "sendTelegram");

export {
  worker_default as default
};
