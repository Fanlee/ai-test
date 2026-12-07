import { tool } from "@langchain/core/tools";
import fs from "node:fs/promises";
import path from "node:path";
import z from "zod";
import { spawn } from "node:child_process";

// 读取文件
const readFileTool = tool(async ({ filePath }) => {
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    console.log(`【工具调用】 read_file(${filePath}) - 成功读取${content.length}个字符`);
    return `文件内容:\n${content}`;
  } catch (error) {
    console.log(`【工具调用】 read_file(${filePath}) - 读取文件时出错：${error.message}`);
    return `读取文件时出错：${error.message}`;
  }
}, {
  name: "read_file",
  description: "用此工具读取文件内容。当用户要求读取文件、查看代码、分析文件内容时，使用此工具。输入文件路径（可以是绝对路径，也可以是相对路径）",
  schema: z.object({
    filePath: z.string().describe("要读取的文件的路径"),
  }),
});

// 写入文件
const writeFileTool = tool(async ({ filePath, content }) => {
  try {
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(filePath, content, 'utf-8');
    console.log(`【工具调用】 write_file(${filePath}) - 成功写入${content.length}个字符`);
    return `文件写入成功：${filePath}`;
  } catch (error) {
    console.log(`【工具调用】 write_file(${filePath}) - 写入文件时出错：${error.message}`);
    return `写入文件时出错：${error.message}`;
  }
}, {
  name: "write_file",
  description: "用此工具写入文件内容。当用户要求写入文件、保存代码、修改文件内容时，使用此工具。输入文件路径和要写入的内容",
  schema: z.object({
    filePath: z.string().describe("要写入的文件的路径"),
    content: z.string().describe("要写入文件的内容"),
  })
})

const executeCommandTool = tool(async ({ command, workingDirectory }) => {
  const cwd = workingDirectory || process.cwd();
  console.log(`【工具调用】 execute_command(${command}) - 工作目录：${cwd}`);
  return new Promise((resolve) => {
    // 整条命令作为单字符串交给 shell 解析，保留管道、引号等语法
    const child = spawn(command, {
      cwd,
      stdio: 'inherit',
      shell: true,
    });

    let errorMsg = '';

    child.on("error", (error) => {
      errorMsg = error.message;
    })

    child.on("close", (code) => {
      if (code === 0) {
        console.log(`【工具调用】 execute_command(${command}) - 命令执行成功`)
        const cwdInfo = workingDirectory ? `\n\n重要提示：命令在目录${workingDirectory}执行成功，如果需要在这个项目目录中继续执行命令，请使用 workingDirectory: "${workingDirectory}" 参数，不要使用 cd 命令。` : '';
        resolve(`命令执行成功: ${command}${cwdInfo}`);
      } else {
        console.log(`【工具调用】 execute_command(${command}) - 命令执行失败：${errorMsg || `退出码 ${code}`}`)
        resolve(`命令执行失败：${command}${errorMsg || `（退出码 ${code}）`}`);
      }
    })
  })

}, {
  name: "execute_command",
  description: "用此工具执行命令。当用户要求执行命令、运行程序、查看输出时，使用此工具。输入命令",
  schema: z.object({
    command: z.string().describe("要执行的命令"),
    workingDirectory: z.string().optional().describe("工作目录（推荐指定）"),
  })
})

// 列出 目录内容工具
const listDirectoryTool = tool(async ({ directoryPath }) => {
  try {
    const files = await fs.readdir(directoryPath);
    console.log(`【工具调用】 list_directory(${directoryPath}) - 成功读取目录内容`);
    return `目录内容:\n${files.join('\n')}`;
  } catch (error) {
    console.log(`【工具调用】 list_directory(${directoryPath}) - 读取目录时出错：${error.message}`);
    return `读取目录时出错：${error.message}`;
  }

}, {
  name: "list_directory",
  description: "用此工具列出目录内容。当用户要求列出目录内容、查看目录结构时，使用此工具。输入目录路径",
  schema: z.object({
    directoryPath: z.string().describe("要列出内容的目录路径"),
  })
})

export { readFileTool, writeFileTool, executeCommandTool, listDirectoryTool };
