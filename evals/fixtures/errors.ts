/** An error that real Notion would return for this request. */
export class NotionApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The fake cannot answer this request, so the eval run cannot be trusted. */
export class HarnessError extends Error {}

export function validationError(message: string): NotionApiError {
  return new NotionApiError(400, "validation_error", message);
}

export function notFoundError(kind: string, id: string): NotionApiError {
  return new NotionApiError(
    404,
    "object_not_found",
    `Could not find ${kind} with ID: ${id}. Make sure the relevant pages and databases are shared with your integration.`,
  );
}
