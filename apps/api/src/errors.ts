/** Errors the API returns on purpose. Anything else becomes a plain 500 without details. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(status: number, code: string, details?: unknown) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const notFound = () => new ApiError(404, "NOT_FOUND");
export const forbidden = () => new ApiError(403, "NOT_ALLOWED");
/** The engine refused it; `details` lists every reason. */
export const refused = (reasons: unknown) => new ApiError(422, "NOT_VALID", reasons);
export const conflict = () => new ApiError(409, "CHANGED_BY_SOMEONE_ELSE");
