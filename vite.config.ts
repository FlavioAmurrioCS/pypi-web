import { defineConfig } from "vite-plus";
import preact from "@preact/preset-vite";

export default defineConfig({
  plugins: [preact()],
  lint: { options: { typeAware: true, typeCheck: true } },
});
