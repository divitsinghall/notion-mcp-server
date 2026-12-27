import { isFullPageOrDataSource } from "@notionhq/client";
import type {
  PageObjectResponse,
  QueryDataSourceResponse,
} from "@notionhq/client";
import { richTextToPlain } from "./render.js";

type PropertyValue = PageObjectResponse["properties"][string];
type QueryRow = QueryDataSourceResponse["results"][number];

const NOT_AVAILABLE = "(not available)";

function dateToText(date: { start: string; end: string | null } | null) {
  if (date === null) {
    return "";
  }
  if (date.end === null) {
    return date.start;
  }
  return `${date.start} to ${date.end}`;
}

/** Users the integration cannot see have an ID but no name. */
function nameOrId(item: { id: string; name?: string | null }): string {
  return item.name ?? item.id;
}

function booleanToText(value: boolean | null): string {
  if (value === null) {
    return "";
  }
  if (value) {
    return "yes";
  }
  return "no";
}

/** Returns an empty string when the property has no value. */
function valueToText(property: PropertyValue): string {
  switch (property.type) {
    case "title":
      return richTextToPlain(property.title);
    case "rich_text":
      return richTextToPlain(property.rich_text);
    case "number":
      return String(property.number ?? "");
    case "checkbox":
      return booleanToText(property.checkbox);
    case "select":
      return property.select?.name ?? "";
    case "status":
      return property.status?.name ?? "";
    case "multi_select":
      return property.multi_select.map((option) => option.name).join(", ");
    case "date":
      return dateToText(property.date);
    case "people":
      return property.people.map(nameOrId).join(", ");
    case "created_by":
      return nameOrId(property.created_by);
    case "last_edited_by":
      return nameOrId(property.last_edited_by);
    case "created_time":
      return property.created_time;
    case "last_edited_time":
      return property.last_edited_time;
    case "url":
      return property.url ?? "";
    case "email":
      return property.email ?? "";
    case "phone_number":
      return property.phone_number ?? "";
    case "files":
      return property.files.map((file) => file.name).join(", ");
    case "relation": {
      const ids = property.relation.map((item) => item.id).join(", ");
      // Notion returns 25 at most. The SDK type leaves out has_more.
      if ("has_more" in property && property.has_more === true) {
        return `${ids} (more not shown)`;
      }
      return ids;
    }
    case "unique_id":
      if (property.unique_id.prefix) {
        return `${property.unique_id.prefix}-${property.unique_id.number}`;
      }
      return String(property.unique_id.number ?? "");
    case "verification":
      return property.verification?.state ?? "";
    case "formula":
      switch (property.formula.type) {
        case "string":
          return property.formula.string ?? "";
        case "number":
          return String(property.formula.number ?? "");
        case "boolean":
          return booleanToText(property.formula.boolean);
        case "date":
          return dateToText(property.formula.date);
        default:
          return NOT_AVAILABLE;
      }
    case "rollup":
      switch (property.rollup.type) {
        case "number":
          return String(property.rollup.number ?? "");
        case "date":
          return dateToText(property.rollup.date);
        case "array":
          // Rollup items have no ID, but are otherwise normal values.
          return property.rollup.array
            .map((item) => valueToText({ ...item, id: "" }))
            .join(", ");
        default:
          return NOT_AVAILABLE;
      }
    default:
      return NOT_AVAILABLE;
  }
}

function propertyToLine(name: string, property: PropertyValue): string {
  // Each property stays on one line so the output is easy to read.
  const value = valueToText(property).replaceAll("\n", " ");
  if (value === "") {
    return `${name}: (empty)`;
  }
  return `${name}: ${value}`;
}

export function rowToText(row: QueryRow): string {
  let label = "page";
  if (row.object === "data_source") {
    label = "data source";
  }
  const lines = [`[${label}] ${row.id}`];

  if (!isFullPageOrDataSource(row)) {
    lines.push("(no access to the properties)");
    return lines.join("\n");
  }

  lines.push(`URL: ${row.url}`);
  if (row.object === "data_source") {
    lines.push(`Title: ${richTextToPlain(row.title)}`);
    return lines.join("\n");
  }
  for (const [name, property] of Object.entries(row.properties)) {
    lines.push(propertyToLine(name, property));
  }
  return lines.join("\n");
}
