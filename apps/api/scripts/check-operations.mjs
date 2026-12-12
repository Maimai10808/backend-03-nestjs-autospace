import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  buildClientSchema,
  getIntrospectionQuery,
  parse,
  validate,
} from "graphql";
import { api } from "./review-garage.mjs";

const query = getIntrospectionQuery();
const response = await fetch(api + "/graphql", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ query }),
  redirect: "error",
  signal: AbortSignal.timeout(15000),
});
const { data, errors } = await response.json();
assert(!errors && data?.__schema, JSON.stringify(errors));
const schema = buildClientSchema(data);
const source = await readFile(
  new URL("./operations.graphql", import.meta.url),
  "utf8",
);
const document = parse(source);
const issues = validate(schema, document);
assert.deepEqual(
  issues.map((error) => error.message),
  [],
);
const names = document.definitions
  .filter((d) => d.kind === "OperationDefinition")
  .map((d) => d.name.value);
assert.deepEqual(names, ["Mine", "Orders", "Areas", "Detail", "Quote"]);
console.log("PASS GraphQL operations match the running schema", names);
