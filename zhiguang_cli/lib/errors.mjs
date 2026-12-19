export class CliError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.name = "CliError";
    this.exitCode = exitCode;
  }
}

export class ApiError extends CliError {
  constructor(status, code, message, body) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export class AuthExpiredError extends CliError {
  constructor(message = "登录已过期，请重新运行 zg login") {
    super(message);
    this.name = "AuthExpiredError";
  }
}
