declare module "virtual:app-logos" {
  export interface AppLogoAsset {
    readonly id: string;
    readonly fileName: string;
    readonly label: string;
  }
  export const APP_LOGOS: readonly AppLogoAsset[];
}
