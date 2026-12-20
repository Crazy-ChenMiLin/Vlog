import { CliError } from "./errors.mjs";

/**
 * 解析 `--key value`、`--key=value`、布尔 `--flag` 和位置参数。
 * `-h` 统一视为 `--help`。
 */
export function parseArgs(argv, { values = [], flags = [], repeatable = [] } = {}) {
  const valueSet = new Set(values);
  const flagSet = new Set(flags);
  const repeatSet = new Set(repeatable);
  const opts = {};
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (arg === "-h") {
      opts.help = true;
      continue;
    }
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }

    const eq = arg.indexOf("=");
    const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    let value = eq === -1 ? undefined : arg.slice(eq + 1);
    if (!key) throw new CliError(`参数格式不正确：${arg}`);
    if (key === "help") {
      opts.help = true;
      continue;
    }
    if (flagSet.has(key)) {
      if (value !== undefined) throw new CliError(`--${key} 不接受参数值`);
      opts[key] = true;
      continue;
    }
    if (!valueSet.has(key)) throw new CliError(`未知参数 --${key}`);
    if (value === undefined) {
      if (i + 1 >= argv.length) throw new CliError(`--${key} 缺少参数值`);
      value = argv[++i];
    }
    if (repeatSet.has(key)) {
      (opts[key] ??= []).push(value);
    } else {
      opts[key] = value;
    }
  }

  return { opts, positional };
}

export function parsePositiveInt(raw, flag, fallback, max) {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new CliError(`${flag} 需要正整数，收到：${raw}`);
  if (max !== undefined && n > max) throw new CliError(`${flag} 不能超过 ${max}，收到：${raw}`);
  return n;
}
