// A text reference's typography as one short line for the library card (plan §7.12): «Syne · 48px/56px · 700».
import type { Typography } from "@pek/shared";

export function typographyLine(type: Typography): string {
  const family = type.fontFamily?.split(",")[0]?.replace(/["']/g, "").trim();
  const size = type.fontSize ? (type.lineHeight ? `${type.fontSize}/${type.lineHeight}` : type.fontSize) : undefined;
  return [
    family,
    size,
    type.fontWeight,
    type.fontStyle && type.fontStyle !== "normal" ? type.fontStyle : undefined,
    type.letterSpacing && type.letterSpacing !== "normal" ? `sperring ${type.letterSpacing}` : undefined,
    type.textTransform && type.textTransform !== "none" ? type.textTransform : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}
