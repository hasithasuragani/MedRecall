import colors from "tailwindcss/colors";

// Warm paper ramp. `slate` and `sky`/`teal` are remapped so every existing page
// inherits the MedRecall palette without per-file color rewrites.
const paper = {
  50: "#f7f4ee",
  100: "#efe9df",
  200: "#e4ddd1",
  300: "#d3c9bb",
  400: "#a89f92",
  500: "#7b7266",
  600: "#5e554a",
  700: "#4a4239",
  800: "#2f2923",
  900: "#1f1b16",
  950: "#14110e",
};

// Forest green accent ramp (named `teal` so existing classes inherit it).
const teal = {
  50: "#f1f5ec",
  100: "#e0ead3",
  200: "#c3d6ae",
  300: "#9dbd80",
  400: "#76a155",
  500: "#4f8236",
  600: "#3d6b2b",
  700: "#2f5524",
  800: "#26451f",
  900: "#1f3a1b",
  950: "#11210e",
};

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        slate: paper,
        gray: paper,
        sky: teal,
        teal,
        rose: colors.red,
        orange: colors.amber,
        paper: "#f7f4ee",
        surface: "#fdfbf7",
        raised: "#efe9df",
        ink: { DEFAULT: "#1f1b16", 2: "#5e554a", 3: "#7b7266" },
        line: "rgba(31, 27, 22, 0.09)",
        accent: { DEFAULT: "#2f5524", mark: "#4f8236", soft: "#e8efdf" },
        sage: { 50: "#f4f3e3", 100: "#e7ecd4", 200: "#d6e0c0", 300: "#bccc9f" },
        forest: { DEFAULT: "#16241a", 2: "#1d3022" },
        night: { DEFAULT: "#1a1714", 2: "#241f1b" },
      },
      fontFamily: {
        sans: ['"Instrument Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["Newsreader", "ui-serif", "Georgia", "serif"],
      },
      borderRadius: { control: "10px", card: "14px", panel: "18px" },
      boxShadow: {
        soft: "0 1px 2px rgba(31, 27, 22, 0.05)",
        float: "0 12px 32px -8px rgba(31, 27, 22, 0.14), 0 2px 6px rgba(31, 27, 22, 0.05)",
      },
      transitionTimingFunction: { calm: "cubic-bezier(0.22, 1, 0.36, 1)" },
      maxWidth: { page: "1240px" },
    },
  },
  plugins: [],
};
