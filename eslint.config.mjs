import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "legacy-static/**",
    ".open-next/**",
    ".wrangler/**",
  ]),
  {
    rules: {
      // Pages load Supabase data in effects on purpose (async, after mount).
      "react-hooks/set-state-in-effect": "off",
    },
  },
]);

export default eslintConfig;
