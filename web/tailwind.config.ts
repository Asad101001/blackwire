import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        canvas: "#F7F8FA",
        surface: "#FFFFFF",
        ink: "#0F172A",
        line: "#E2E6EC",
        cable: "#0284C7",
      },
    },
  },
  plugins: [],
};

export default config;
