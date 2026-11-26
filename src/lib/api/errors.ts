export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public requestId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export function requireCondition(
  value: unknown,
  status: number,
  message: string,
): asserts value {
  if (!value) throw new ApiError(status, message);
}
