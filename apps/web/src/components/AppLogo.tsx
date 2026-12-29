import { useAppLogoUrl } from "@core/branding/logoStore.ts";
import type { ImgHTMLAttributes } from "react";

export type AppLogoProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src">;

/** Renders the currently selected application logo from public/logos/. */
export const AppLogo = ({ alt = "STAN Desktop", ...props }: AppLogoProps) => {
  const src = useAppLogoUrl();
  return <img src={src} alt={alt} {...props} />;
};
