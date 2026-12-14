import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Enterprise Blue Green — Family Wealth OS approved theme
        surface: "#f5f7fb",
        ink: "#111827",
        muted: "#667085",
        line: "#e5e7eb",
        brand: {
          navy: "#13284c",
          royal: "#1e40af",
          blue: "#2563eb",
          green: "#10b981",
        },
        sidebar: {
          top: "#08162d",
          mid: "#0d1d39",
          bottom: "#071225",
          text: "#eaf0ff",
        },
        danger: "#ef4444",
        warning: "#f59e0b",
        success: "#10b981",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
      },
      fontSize: {
        // Display sizes for page titles and headline figures.
        "display-sm": ["1.75rem", { lineHeight: "2.125rem", letterSpacing: "-0.022em" }],
        display: ["2.125rem", { lineHeight: "2.5rem", letterSpacing: "-0.026em" }],
        "display-lg": ["2.75rem", { lineHeight: "3rem", letterSpacing: "-0.03em" }],
      },
      borderRadius: {
        xl2: "1.375rem",
        xl3: "1.75rem",
      },
      boxShadow: {
        // Layered, low-contrast depth: a hairline plus a wide, faint ambient shadow.
        card: "0 0 0 1px rgba(17, 24, 39, 0.04), 0 1px 2px rgba(17, 24, 39, 0.04), 0 6px 20px -6px rgba(17, 24, 39, 0.06)",
        soft: "0 0 0 1px rgba(17, 24, 39, 0.05), 0 2px 4px rgba(17, 24, 39, 0.04), 0 16px 40px -12px rgba(17, 24, 39, 0.14)",
        float: "0 0 0 1px rgba(17, 24, 39, 0.05), 0 24px 64px -16px rgba(19, 40, 76, 0.22)",
        button: "0 1px 2px rgba(17, 24, 39, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.14)",
        sidebar: "0 0 40px rgba(3, 8, 20, 0.45)",
      },
      transitionTimingFunction: {
        // Smooth deceleration used for every hover and entrance.
        smooth: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
      keyframes: {
        "fade-up": {
          from: { opacity: "0", transform: "translateY(6px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        "sheet-up": {
          from: { transform: "translateY(100%)" },
          to: { transform: "translateY(0)" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.45s cubic-bezier(0.22, 1, 0.36, 1) both",
        "fade-in": "fade-in 0.3s ease-out both",
        "sheet-up": "sheet-up 0.42s cubic-bezier(0.22, 1, 0.36, 1) both",
      },
      maxWidth: {
        content: "1440px",
      },
    },
  },
  plugins: [],
};

export default config;
