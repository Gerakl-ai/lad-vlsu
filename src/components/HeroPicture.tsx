import { assetUrl } from "../lib/assetUrl";

export type HeroVariant = "obsidian" | "porcelain";

export function heroVariantFromLight(light: boolean): HeroVariant {
  return light ? "porcelain" : "obsidian";
}

export function heroVariantFromSrc(src: string): HeroVariant {
  return src.includes("porcelain") ? "porcelain" : "obsidian";
}

interface HeroPictureProps {
  variant: HeroVariant;
  className: string;
  alt: string;
  ariaHidden?: boolean;
  fetchPriority?: "high" | "low";
  loading?: "eager" | "lazy";
}

export function HeroPicture({
  variant,
  className,
  alt,
  ariaHidden,
  fetchPriority,
  loading = "eager"
}: HeroPictureProps) {
  const base = `images/hero-${variant}-campus`;
  return (
    <picture className="hero-picture">
      <source type="image/avif" srcSet={assetUrl(`${base}.avif`)} />
      <source type="image/webp" srcSet={assetUrl(`${base}.webp`)} />
      <img
        className={className}
        src={assetUrl(`${base}.jpg`)}
        alt={alt}
        aria-hidden={ariaHidden}
        width={1200}
        height={562}
        decoding="async"
        loading={loading}
        {...(fetchPriority ? { fetchPriority } : {})}
      />
    </picture>
  );
}
