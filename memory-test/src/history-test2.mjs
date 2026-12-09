import 'dotenv/config';
import { ChatOpenAI } from '@langchain/openai';
import path from 'node:path';

import { FileSystemChatMessageHistory } from "@langchain/community/stores/message/file_system";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";

const model = new ChatOpenAI({
  model: process.env.MODEL_NAME,
  apiKey: process.env.OPENAI_API_KEY,
  temperature: 0,
  configuration: {
    baseURL: process.env.MODEL_BASE_URL,
  }
});

async function fileHistory() {
  const filePath = path.join(process.cwd(), 'chat_history.json');
  const sessionId = "user_session_001"

  const history = new FileSystemChatMessageHistory({ filePath, sessionId });

  const systemMessage = new SystemMessage(
    "你是一个友好、幽默的做菜助手，喜欢分享美食和烹饪技巧。"
  );

  const userMessage1 = new HumanMessage(
    "红烧肉怎么做"
  );

  await history.addMessage(userMessage1);

  const messages1 = [systemMessage, ...(await history.getMessages())]

  const response1 = await model.invoke(messages1);

  await history.addMessage(response1);

  const userMessage2 = new HumanMessage(
    "好吃吗？"
  );
  await history.addMessage(userMessage2);

  const messages2 = [systemMessage, ...(await history.getMessages())];
  const response2 = await model.invoke(messages2);
  await history.addMessage(response2);

  console.log(`用户: ${userMessage2.content}`);
  console.log(`助手: ${response2.content}`);
  console.log(`✓ 对话已更新到文件\n`);
}

fileHistory()