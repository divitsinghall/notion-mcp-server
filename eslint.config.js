import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/"] },
  ...tseslint.configs.recommended,
  {
    rules: {
      "no-ternary": "error",
      // stdout carries the MCP protocol, so only console.error is safe.
      "no-console": ["error", { allow: ["error"] }],
    },
  },
);
