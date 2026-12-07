import { spawn } from "node:child_process";

// cmd 中没有 ls，Windows 下改用 dir /a（约等于 ls -la）
// const command = process.platform === "win32" ? "dir /a" : "ls -la";
// 用管道预回答 create-vite 的交互问题（是否用 rolldown、是否安装依赖等），
// 两次 "n" 等效于键盘输入两次 n + 回车。
// 注意：
// 1. Windows 下 shell: true 走 cmd.exe，echo 不支持 -e，也不解析 \n ——
//    用 (echo n & echo n) 括号组逐行输出；
// 2. JS 字符串里的 \n 是换行符，会把命令截断 ——
//    Unix 分支用 String.raw 保持 \n 字面量，用 printf 而不是 echo -e。
const command = process.platform === "win32"
  ? "(echo n & echo n) | pnpm create vite react-todo-app --template react-ts"
  : String.raw`printf 'n\nn\n' | pnpm create vite react-todo-app --template react-ts`;

const cwd = process.cwd();

// 整条命令作为单字符串交给 shell，避免 shell: true + args 数组的 DEP0190 警告
const child = spawn(command, { 
  cwd,
  stdio: "inherit",
  shell: true
});

let errMessage = "";

child.on("error", (err) => {
  errMessage = err.message;
});

child.on("close", (code) => {
  if (code === 0) {
    process.exit(code);
  } else {
    if (errMessage) {
      console.error("错误", errMessage);
    }

    process.exit(code || 1);
  }
})