/** Errors whose message is safe to show to the user. */
export class AppError extends Error {
  constructor(message: string, public readonly code: string = "app_error") {
    super(message);
    this.name = "AppError";
  }
}
export class AuthorizationError extends AppError {
  constructor(message = "Bạn không có quyền thực hiện thao tác này.") {
    super(message, "forbidden");
    this.name = "AuthorizationError";
  }
}
export class ValidationError extends AppError {
  constructor(message: string, public readonly fields?: Record<string, string>) {
    super(message, "invalid");
    this.name = "ValidationError";
  }
}
export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, "conflict");
    this.name = "ConflictError";
  }
}
