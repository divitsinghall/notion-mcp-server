import {
  APIErrorCode,
  ClientErrorCode,
  isNotionClientError,
} from "@notionhq/client";

/** Throws before the request, so the model gets a clearer message. */
export function checkId(id: string): void {
  if (!/^[0-9a-f]{32}$/i.test(id.replaceAll("-", ""))) {
    throw new Error(
      `"${id}" is not a Notion ID. An ID has 32 hexadecimal characters, with or without dashes. Use search_notion to find it.`,
    );
  }
}

/** Turns an error into a message that says what to do next. */
export function describeError(error: unknown): string {
  if (!isNotionClientError(error)) {
    if (error instanceof Error) {
      return error.message;
    }
    return String(error);
  }

  switch (error.code) {
    case APIErrorCode.ObjectNotFound:
      return `Notion could not find this ID. It may be wrong, or the page or database may not be shared with the integration. Use search_notion to check the ID. If it is right, ask the user to open it in Notion and add the integration under Connections. Notion said: ${error.message}`;
    case APIErrorCode.Unauthorized:
      return "Notion rejected the API key. Do not retry. Check NOTION_API_KEY in the server settings, then restart the server.";
    case APIErrorCode.RestrictedResource:
      return `The integration does not have permission to do this. Do not retry. Ask the user to check its capabilities in the Notion integration settings. Notion said: ${error.message}`;
    case APIErrorCode.RateLimited:
      return "Notion is limiting requests, and retrying did not help. Wait at least a minute before you try again.";
    case APIErrorCode.ValidationError:
    case APIErrorCode.InvalidRequest:
    case APIErrorCode.InvalidRequestURL:
    case APIErrorCode.InvalidJSON:
      return `Notion rejected the request. Fix the arguments before you try again. Notion said: ${error.message}`;
    case APIErrorCode.ConflictError:
    case APIErrorCode.InternalServerError:
    case APIErrorCode.ServiceUnavailable:
    case APIErrorCode.GatewayTimeout:
    case ClientErrorCode.RequestTimeout:
      // Notion can save a write and still return an error.
      return `Notion had a temporary problem. Try again later. If you were creating a page, search for its title first, because it may already exist. Notion said: ${error.message}`;
    default:
      return `The request to Notion failed: ${error.message}`;
  }
}
