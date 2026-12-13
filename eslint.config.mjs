import js from "@eslint/js";
import globals from "globals";

export default [
  js.configs.recommended,
  {
    files: ["server.mjs", "api/**/*.mjs", "lib/**/*.mjs", "test/**/*.mjs", "qa/**/*.{mjs,cjs}"],
    languageOptions: {globals: globals.node},
  },
  {
    files: ["public/**/*.js", "qa/**/*.{mjs,cjs}"],
    languageOptions: {globals: globals.browser},
  },
  {
    files: ["qa/**/*.{mjs,cjs}"],
    languageOptions: {globals: {axe: "readonly"}},
  },
  {
    rules: { "no-empty": "error", "no-duplicate-imports": "error", "no-unused-vars": ["error", {ignoreRestSiblings:true}] },
  },
];
