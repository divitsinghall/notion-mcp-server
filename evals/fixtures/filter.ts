import type {
  PropertySchema,
  PropertyValue,
  Schema,
  StoredPage,
} from "./build.js";
import { HarnessError, validationError } from "./errors.js";

type Test = (row: StoredPage) => boolean;
type ValueTest = (value: PropertyValue) => boolean;

const TEXT_OPERATORS = [
  "equals",
  "does_not_equal",
  "contains",
  "does_not_contain",
  "starts_with",
  "ends_with",
];
const NUMBER_OPERATORS = [
  "equals",
  "does_not_equal",
  "greater_than",
  "less_than",
  "greater_than_or_equal_to",
  "less_than_or_equal_to",
];
const DATE_OPERATORS = [
  "equals",
  "before",
  "after",
  "on_or_before",
  "on_or_after",
];
// These depend on today's date, and the fake has no clock.
const RELATIVE_DATE_OPERATORS = [
  "this_week",
  "past_week",
  "past_month",
  "past_year",
  "next_week",
  "next_month",
  "next_year",
];
const RELATIVE_DATES = [
  "today",
  "tomorrow",
  "yesterday",
  "one_week_ago",
  "one_week_from_now",
  "one_month_ago",
  "one_month_from_now",
];
// Real Notion has these types, but no fixture uses them.
const UNSUPPORTED_TYPES = [
  "people",
  "files",
  "url",
  "email",
  "phone_number",
  "relation",
  "created_by",
  "created_time",
  "last_edited_by",
  "last_edited_time",
  "formula",
  "unique_id",
  "rollup",
  "verification",
];
const SUPPORTED_TYPES = [
  "title",
  "rich_text",
  "number",
  "checkbox",
  "select",
  "status",
  "multi_select",
  "date",
];

function asObject(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw validationError(
      `body failed validation: ${name} should be an object.`,
    );
  }
  return value as Record<string, unknown>;
}

function unknownOperator(type: string, operator: string): Error {
  return validationError(
    `body failed validation: body.filter.${type}.${operator} should be not present.`,
  );
}

function wrongValue(type: string, operator: string, expected: string): Error {
  return validationError(
    `body failed validation: body.filter.${type}.${operator} should be ${expected}.`,
  );
}

function isEmpty(value: PropertyValue): boolean {
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  return value === null || value === "";
}

function textTest(
  type: string,
  operator: string,
  expected: unknown,
): ValueTest {
  if (!TEXT_OPERATORS.includes(operator)) {
    throw unknownOperator(type, operator);
  }
  if (typeof expected !== "string") {
    throw wrongValue(type, operator, "a string");
  }
  const wanted = expected.toLowerCase();
  return (value) => {
    const text = String(value ?? "").toLowerCase();
    switch (operator) {
      case "equals":
        return text === wanted;
      case "does_not_equal":
        return text !== wanted;
      case "contains":
        return text.includes(wanted);
      case "does_not_contain":
        return !text.includes(wanted);
      case "starts_with":
        return text.startsWith(wanted);
      default:
        return text.endsWith(wanted);
    }
  };
}

function numberTest(operator: string, expected: unknown): ValueTest {
  if (!NUMBER_OPERATORS.includes(operator)) {
    throw unknownOperator("number", operator);
  }
  if (typeof expected !== "number") {
    throw wrongValue("number", operator, "a number");
  }
  return (value) => {
    if (typeof value !== "number") {
      return operator === "does_not_equal";
    }
    switch (operator) {
      case "equals":
        return value === expected;
      case "does_not_equal":
        return value !== expected;
      case "greater_than":
        return value > expected;
      case "less_than":
        return value < expected;
      case "greater_than_or_equal_to":
        return value >= expected;
      default:
        return value <= expected;
    }
  };
}

function checkboxTest(operator: string, expected: unknown): ValueTest {
  if (operator !== "equals" && operator !== "does_not_equal") {
    throw unknownOperator("checkbox", operator);
  }
  if (typeof expected !== "boolean") {
    throw wrongValue("checkbox", operator, "a boolean");
  }
  return (value) => (value === expected) === (operator === "equals");
}

/** Covers select, status and multi_select, which all use named options. */
function optionTest(
  name: string,
  schema: PropertySchema,
  operator: string,
  expected: unknown,
): ValueTest {
  let operators = ["equals", "does_not_equal"];
  if (schema.type === "multi_select") {
    operators = ["contains", "does_not_contain"];
  }
  if (!operators.includes(operator)) {
    throw unknownOperator(schema.type, operator);
  }
  if (typeof expected !== "string") {
    throw wrongValue(schema.type, operator, "a string");
  }
  if (!schema.options?.includes(expected)) {
    throw validationError(
      `${schema.type} option "${expected}" not found for property "${name}".`,
    );
  }
  return (value) => {
    let found = value === expected;
    if (Array.isArray(value)) {
      found = value.includes(expected);
    }
    return found === (operator === operators[0]);
  };
}

function dateTest(
  type: string,
  operator: string,
  expected: unknown,
): ValueTest {
  if (RELATIVE_DATE_OPERATORS.includes(operator)) {
    throw new HarnessError(`Date filter "${operator}" is not supported`);
  }
  if (!DATE_OPERATORS.includes(operator)) {
    throw unknownOperator(type, operator);
  }
  if (typeof expected !== "string") {
    throw wrongValue(type, operator, "a valid ISO 8601 date string");
  }
  if (RELATIVE_DATES.includes(expected)) {
    throw new HarnessError(`Relative date "${expected}" is not supported`);
  }
  if (!/^\d{4}-\d{2}-\d{2}/.test(expected) || isNaN(Date.parse(expected))) {
    throw wrongValue(type, operator, "a valid ISO 8601 date string");
  }
  // A filter without a time compares whole days.
  const isWholeDay = expected.length === 10;
  const wanted = Date.parse(expected);
  return (value) => {
    if (typeof value !== "string") {
      return false;
    }
    let actual = Date.parse(value);
    if (isWholeDay) {
      actual = Date.parse(value.slice(0, 10));
    }
    switch (operator) {
      case "equals":
        return actual === wanted;
      case "before":
        return actual < wanted;
      case "after":
        return actual > wanted;
      case "on_or_before":
        return actual <= wanted;
      default:
        return actual >= wanted;
    }
  };
}

/** Reads one condition such as {"equals": "Done"}. */
function readCondition(
  type: string,
  condition: unknown,
): { operator: string; expected: unknown } {
  const entries = Object.entries(asObject(condition, `body.filter.${type}`));
  if (entries.length === 0) {
    throw validationError(
      `body failed validation: body.filter.${type} should have a condition.`,
    );
  }
  if (entries.length > 1) {
    // What real Notion does with two conditions has not been checked.
    throw new HarnessError("Two conditions on one property are not supported");
  }
  const [operator, expected] = entries[0];
  return { operator, expected };
}

function valueTest(
  name: string,
  schema: PropertySchema,
  condition: unknown,
): ValueTest {
  const { type } = schema;
  const { operator, expected } = readCondition(type, condition);

  if (operator === "is_empty" || operator === "is_not_empty") {
    if (type === "checkbox") {
      throw unknownOperator(type, operator);
    }
    if (expected !== true) {
      throw wrongValue(type, operator, "`true`");
    }
    return (value) => isEmpty(value) === (operator === "is_empty");
  }

  switch (type) {
    case "title":
    case "rich_text":
      return textTest(type, operator, expected);
    case "number":
      return numberTest(operator, expected);
    case "checkbox":
      return checkboxTest(operator, expected);
    case "select":
    case "status":
    case "multi_select":
      return optionTest(name, schema, operator, expected);
    case "date":
      return dateTest(type, operator, expected);
  }
}

function timestampTest(filter: Record<string, unknown>): Test {
  if (filter.timestamp !== "last_edited_time") {
    throw new HarnessError(
      `Timestamp filter "${String(filter.timestamp)}" is not supported`,
    );
  }
  const { operator, expected } = readCondition(
    "last_edited_time",
    filter.last_edited_time,
  );
  const test = dateTest("last_edited_time", operator, expected);
  return (row) => test(row.lastEdited);
}

/** Notion accepts a property's name or its ID. The title's ID is "title". */
function findProperty(schema: Schema, nameOrId: string): string {
  if (nameOrId in schema) {
    return nameOrId;
  }
  const title = Object.keys(schema).find(
    (name) => schema[name].type === "title",
  );
  if (nameOrId === "title" && title !== undefined) {
    return title;
  }
  throw validationError(`Could not find property with name or id: ${nameOrId}`);
}

function propertyTest(filter: Record<string, unknown>, schema: Schema): Test {
  if (typeof filter.property !== "string") {
    throw validationError(
      "body failed validation: body.filter.property should be a string.",
    );
  }
  const types = Object.keys(filter).filter(
    (key) => key !== "property" && key !== "type",
  );
  if (types.length !== 1) {
    throw validationError(
      "body failed validation: body.filter should have one filter type.",
    );
  }
  const [type] = types;
  if (!SUPPORTED_TYPES.includes(type) && !UNSUPPORTED_TYPES.includes(type)) {
    throw validationError(
      `body failed validation: body.filter.${type} should be not present.`,
    );
  }

  const name = findProperty(schema, filter.property);
  if (type !== schema[name].type) {
    throw validationError(
      `database property ${schema[name].type} does not match filter ${type}`,
    );
  }
  const test = valueTest(name, schema[name], filter[type]);
  return (row) => test(row.values?.[name] ?? null);
}

/**
 * Checks a filter and returns a function that tests one row. The filter is
 * checked first, so a bad filter fails even when the data source is empty.
 */
export function compileFilter(
  filter: unknown,
  schema: Schema,
  depth = 0,
): Test {
  const object = asObject(filter, "body.filter");

  if ("and" in object || "or" in object) {
    const [operator, ...others] = Object.keys(object);
    const parts = object[operator];
    if (others.length > 0 || !Array.isArray(parts)) {
      throw validationError(
        "body failed validation: body.filter should have one list, `and` or `or`.",
      );
    }
    if (depth === 2) {
      throw validationError(
        "body failed validation: filters can be nested two levels deep.",
      );
    }
    if (parts.length === 0) {
      throw new HarnessError(`An empty "${operator}" filter is not supported`);
    }
    const tests = parts.map((part) => compileFilter(part, schema, depth + 1));
    if (operator === "and") {
      return (row) => tests.every((test) => test(row));
    }
    return (row) => tests.some((test) => test(row));
  }

  if ("timestamp" in object) {
    return timestampTest(object);
  }
  return propertyTest(object, schema);
}
