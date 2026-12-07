import { ChatOpenAI } from "@langchain/openai";
import dotenv from "dotenv";
dotenv.config();

const model  = new ChatOpenAI({
    model: process.env.MODEL_NAME || 'deepseek-flash',
    configuration: {
        baseURL: process.env.MODEL_BASE_URL,
    },
    apiKey: process.env.OPENAI_API_KEY,
});

const response = await model.invoke("介绍下自己");

console.log(response.content)