import { readFileSync, realpathSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import vueSvg from "vite-vue-svg";

// SFC датапикера объявляют пропсы через defineProps<ИмпортированныеТипы>(),
// для чего @vue/compiler-sfc нужен доступ к файловой системе.
const scriptFs = {
  fileExists: (file) => {
    try {
      return statSync(file).isFile();
    } catch {
      return false;
    }
  },
  readFile: (file) => readFileSync(file, "utf-8"),
  realpath: (file) => realpathSync(file),
};

export default defineConfig({
  plugins: [vue({ script: { fs: scriptFs } }), vueSvg()],
  resolve: {
    alias: {
      // vue-datepicker — соседний пакет локального pnpm-воркспейса.
      // Собирать его dist не нужно: берём исходники (dist в репо не лежит).
      "vue-datepicker": fileURLToPath(
        new URL("../vue-datepicker/src/index.ts", import.meta.url),
      ),
    },
  },
  server: { port: 5173 },
});
