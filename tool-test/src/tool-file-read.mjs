import { ChatOpenAI } from "@langchain/openai";
import { tool } from "@langchain/core/tools";
import { SystemMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import fs from "node:fs/promises";
import z from "zod";
import dotenv from "dotenv";
dotenv.config();

const model = new ChatOpenAI({
	model: process.env.MODEL_NAME || 'deepseek-flash',
	apiKey: process.env.OPENAI_API_KEY,
	temperature: 0,
	configuration: {
		baseURL: process.env.MODEL_BASE_URL,
	}
});

// 定义工具
const readFileTool = tool(async ({ filePath }) => {
	const content = await fs.readFile(filePath, 'utf-8');
	console.log("文件内容", content);
	return `文件内容:\n${content}`;
}, {
	name: "read_file",
	description: "用此工具读取文件内容。当用户要求读取文件、查看代码、分析文件内容时，使用此工具。输入文件路径（可以是绝对路径，也可以是相对路径）",
	schema: z.object({
		filePath: z.string().describe("要读取的文件的路径"),
	}),
});

const tools = [readFileTool];

const modelWithTools = model.bindTools(tools);

const messages = [
	new SystemMessage(`你是一个代码助手，可以使用工具读取文件并解释代码。
    工作流程：
    1. 用户要求读取文件时立即调用read_file工具
    2. 等待工具返回文件内容
    3. 基于文件内容分析并且解释

    可用工具：
    - read_file: 读取文件内容
    `),
	new HumanMessage("请读取文件`src/tool-file-read.mjs`的内容并解释代码。")
];

let response = await modelWithTools.invoke(messages);

messages.push(response);

while (response.tool_calls && response.tool_calls.length > 0) {
	console.log(`检测到${response.tool_calls.length}个工具调用`)

	const toolResults = await Promise.all(
		response.tool_calls.map(async toolCall => {
			const tool = tools.find(t => t.name === toolCall.name);
			if (!tool) return "工具未找到";
			console.log("调用工具", toolCall.name, toolCall.args)
			try {
				return await tool.invoke(toolCall.args)
			} catch (error) {
				return error.message;
			}
		}))

	response.tool_calls.forEach((toolCall, index) => {
		messages.push(new ToolMessage({
			content: toolResults[index],
			tool_call_id: toolCall.id
		}));
	})

	response = await modelWithTools.invoke(messages);

	messages.push(response);
}

console.log("最终回复", response.content)
