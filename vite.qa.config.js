import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
const path = name => fileURLToPath(new URL(name, import.meta.url));
export default defineConfig({
  root: path("./qa-preview/"),
  base: "/qa-preview/",
  publicDir: false,
  envPrefix: "QA_PUBLIC_",
  plugins: [react()],
  resolve: { alias: [{find:"@supabase/supabase-js",replacement:path("./qa-preview/supabaseClient.js")}, ...["supabaseClient", "wavoData", "uxData", "offline", "push"].map(name => ({
    find: new RegExp("^\\.{1,2}/(?:[^/]+/)*" + name + "(?:\\.js)?$"),
    replacement: path("./qa-preview/" + name + ".js")
  }))] },
  build: { outDir: path("./dist/qa-preview/"), emptyOutDir: true }
});
