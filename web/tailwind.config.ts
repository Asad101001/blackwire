import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        obsidian: "#070b14",
        panel: "#0d1424",
        wire: "#38bdf8",
      },
    },
  },
  plugins: [],
};

export default config;
