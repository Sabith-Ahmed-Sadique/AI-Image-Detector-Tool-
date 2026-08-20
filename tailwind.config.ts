import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: "#0A0A0A",
        charcoal: "#141414",
        panel: "#1A1A1A",
        gold: {
          DEFAULT: "#C9A227",
          50: "#FBF7EA",
          100: "#F5EDCC",
          200: "#EBDA99",
          300: "#E0C766",
          400: "#D6B440",
          500: "#C9A227",
          600: "#A5841F",
          700: "#7C6317",
          800: "#54430F",
          900: "#2B2208",
        },
      },
      fontFamily: {
        // Bound to the CSS variables injected by next/font in layout.tsx
        serif: ["var(--font-playfair)", "Georgia", "serif"],
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
      },
      boxShadow: {
        gold: "0 0 0 1px rgba(201,162,39,0.35), 0 8px 40px -12px rgba(201,162,39,0.25)",
        panel: "0 10px 40px -20px rgba(0,0,0,0.9)",
      },
      backgroundImage: {
        "gold-radial":
          "radial-gradient(1200px 600px at 50% -10%, rgba(201,162,39,0.10), transparent 60%)",
        shimmer:
          "linear-gradient(110deg, transparent 20%, rgba(201,162,39,0.18) 45%, rgba(201,162,39,0.35) 50%, rgba(201,162,39,0.18) 55%, transparent 80%)",
      },
      keyframes: {
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        "fade-in": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "progress-grow": {
          "0%": { width: "0%" },
        },
        "spin-slow": {
          to: { transform: "rotate(360deg)" },
        },
      },
      animation: {
        shimmer: "shimmer 2.2s linear infinite",
        "fade-in": "fade-in 0.4s ease-out both",
        "progress-grow": "progress-grow 0.9s ease-out both",
        "spin-slow": "spin-slow 1.4s linear infinite",
      },
    },
  },
  plugins: [],
};

export default config;
