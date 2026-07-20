// Shared Tailwind config — identical to the reference design.
// Included on every page so the visual identity never drifts.
tailwind.config = {
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        "secondary-fixed-dim": "#d1bcff",
        "on-secondary-fixed": "#23005b",
        "secondary": "#d1bcff",
        "on-secondary-container": "#ddcdff",
        "error": "#ffb4ab",
        "surface-container-highest": "#353534",
        "primary-fixed": "#b7f700",
        "on-secondary": "#3c0090",
        "on-primary-fixed": "#141f00",
        "on-tertiary-container": "#006f77",
        "on-primary-container": "#506e00",
        "on-surface-variant": "#c2caad",
        "on-secondary-fixed-variant": "#5700c9",
        "on-primary-fixed-variant": "#374e00",
        "surface-variant": "#353534",
        "outline-variant": "#434933",
        "tertiary-fixed": "#7df4ff",
        "on-tertiary": "#00363a",
        "on-background": "#e5e2e1",
        "error-container": "#93000a",
        "tertiary-fixed-dim": "#00dbe9",
        "outline": "#8c9479",
        "on-error-container": "#ffdad6",
        "on-tertiary-fixed": "#002022",
        "secondary-fixed": "#e9ddff",
        "secondary-container": "#7000ff",
        "primary": "#ffffff",
        "surface-container-low": "#1c1b1b",
        "inverse-surface": "#e5e2e1",
        "on-primary": "#253600",
        "background": "#131313",
        "surface-dim": "#131313",
        "on-tertiary-fixed-variant": "#004f54",
        "tertiary-container": "#7df4ff",
        "primary-container": "#b7f700",
        "surface-container-lowest": "#0e0e0e",
        "on-error": "#690005",
        "surface-container": "#201f1f",
        "inverse-on-surface": "#313030",
        "surface-bright": "#393939",
        "surface": "#131313",
        "tertiary": "#ffffff",
        "inverse-primary": "#4b6700",
        "surface-tint": "#a0d800",
        "primary-fixed-dim": "#a0d800",
        "surface-container-high": "#2a2a2a",
        "on-surface": "#e5e2e1",
        "brut-yellow": "#FFFF00",
        "brut-cyan": "#00FFFF",
        "brut-magenta": "#FF00FF"
      },
      borderRadius: {
        DEFAULT: "0.25rem",
        lg: "0.5rem",
        xl: "0.75rem",
        full: "9999px"
      },
      spacing: {
        unit: "4px",
        "margin-mobile": "16px",
        gutter: "24px",
        "panel-offset": "12px",
        "margin-desktop": "40px"
      },
      fontFamily: {
        "meta-mono": ["Space Mono"],
        "label-bold": ["Space Mono"],
        "display-lg": ["Bricolage Grotesque"],
        "body-md": ["Fira Sans"],
        "headline-md": ["Bricolage Grotesque"],
        "headline-lg-mobile": ["Bricolage Grotesque"],
        "headline-lg": ["Bricolage Grotesque"]
      },
      fontSize: {
        "meta-mono": ["11px", { lineHeight: "1.4", letterSpacing: "0.05em", fontWeight: "400" }],
        "label-bold": ["10px", { lineHeight: "1.0", fontWeight: "700" }],
        "display-lg": ["clamp(40px,10vw,72px)", { lineHeight: "1.0", letterSpacing: "-0.04em", fontWeight: "800" }],
        "body-md": ["16px", { lineHeight: "1.6", fontWeight: "400" }],
        "headline-md": ["clamp(18px,3vw,24px)", { lineHeight: "1.2", fontWeight: "600" }],
        "headline-lg-mobile": ["26px", { lineHeight: "1.1", fontWeight: "700" }],
        "headline-lg": ["clamp(26px,4vw,40px)", { lineHeight: "1.1", fontWeight: "700" }]
      }
    }
  }
};
