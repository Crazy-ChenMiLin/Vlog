import readline from "node:readline/promises";
import { CliError } from "./errors.mjs";

export async function promptLine(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

export function promptHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    if (!stdin.isTTY) {
      reject(new CliError("当前终端不支持隐藏输入，请改用 ZG_PASSWORD 环境变量"));
      return;
    }

    stdout.write(question);
    const previousRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    let value = "";
    let settled = false;

    const cleanup = () => {
      stdin.removeListener("data", onData);
      try {
        stdin.setRawMode(Boolean(previousRaw));
      } catch {
        // ignore
      }
      stdin.pause();
      stdout.write("\n");
    };

    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\u0003") {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new CliError("已取消登录", 130));
          return;
        }
        if (ch === "\r" || ch === "\n") {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(value);
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          value = value.slice(0, -1);
          continue;
        }
        if (ch < " ") continue;
        value += ch;
      }
    };

    stdin.on("data", onData);
  });
}
