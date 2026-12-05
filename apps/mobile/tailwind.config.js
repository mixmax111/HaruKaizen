/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        primary: "#4F7A65",
        "primary-container": "#3E6351",
        "on-primary": "#FFFFFF",
        secondary: "#C98A63",
        "secondary-container": "#F5E7DD",
        tertiary: "#D98B9A",
        "tertiary-container": "#F8E7EB",
        danger: "#C75D5D",
        warning: "#C48341",
        background: "#F7F5F0",
        surface: "#F0EDE6",
        card: "#FFFFFF",
        "card-container": "#EAE6DC",
        cardBorder: "#E4E0D6",
        text: "#1F2924",
        "text-muted": "#5B6860",
        "text-dim": "#849188",
        outline: "#849188",
        "outline-variant": "#D8D3C7",
      },
    },
  },
  plugins: [],
};
