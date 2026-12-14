import { DialogManager } from "@components/Dialog/DialogManager.tsx";
import type { TabBarStaticData } from "@components/Shell/navItems.ts";
import { useAppStore } from "@core/stores";
import ConfigPage from "@pages/Settings/index.tsx";
import { settingsSearchSchema } from "@pages/Settings/sectionProps.ts";
import WelcomePage from "@pages/Welcome/index.tsx";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  redirect,
  retainSearchParams,
} from "@tanstack/react-router";
import type { useTranslation } from "react-i18next";
import { z } from "zod/v4";
import { App } from "./App.tsx";

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption extends TabBarStaticData {}
}

interface AppContext {
  stores: {
    app: ReturnType<typeof useAppStore>;
  };
  i18n: ReturnType<typeof useTranslation>;
}

export const rootRoute = createRootRouteWithContext<AppContext>()({
  component: () => <App />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  loader: () => {
    return redirect({ to: "/settings", replace: true });
  },
});

const messagesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/messages",
  beforeLoad: () => {
    throw redirect({ to: "/settings", replace: true });
  },
});

export const messagesWithParamsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/messages/$type/$chatId",
  beforeLoad: () => {
    throw redirect({ to: "/settings", replace: true });
  },
});

const mapRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/map",
  beforeLoad: () => {
    throw redirect({ to: "/settings", replace: true });
  },
});

export const mapWithParamsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/map/$long/$lat/$zoom",
  beforeLoad: () => {
    throw redirect({ to: "/settings", replace: true });
  },
});

// Navigating between settings sections keeps `?node=`; Exit drops it.
export const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
  component: ConfigPage,
  validateSearch: (search) => settingsSearchSchema.parse(search),
  search: { middlewares: [retainSearchParams(["node"])] },
});

const settingsTabSearchSchema = settingsSearchSchema.extend({
  tab: z.string().optional(),
});

const settingsPage = <const P extends string>(path: P) =>
  createRoute({
    getParentRoute: () => settingsRoute,
    path,
    component: ConfigPage,
    staticData: { hideTabBar: true },
  });

const settingsTabbedPage = <const P extends string>(path: P) =>
  createRoute({
    getParentRoute: () => settingsRoute,
    path,
    component: ConfigPage,
    staticData: { hideTabBar: true },
    validateSearch: (search) => settingsTabSearchSchema.parse(search),
  });

export const userRoute = settingsPage("user");
export const loraRoute = settingsPage("lora");
export const channelsRoute = settingsPage("channels");
export const securityRoute = settingsPage("security");
export const deviceRoute = settingsTabbedPage("device");
export const moduleRoute = settingsTabbedPage("module");
export const administrationRoute = settingsPage("administration");
export const backupRestoreRoute = settingsPage("backup");
export const firmwareRoute = settingsPage("firmware");
export const cleanNodeDbRoute = settingsPage("clean-nodes");
export const debugRoute = settingsPage("debug");
export const appSettingsRoute = settingsPage("app");
export const messageFilterRoute = settingsPage("message-filter");
export const aboutRoute = settingsPage("about");
export const helpRoute = settingsPage("help");

const legacyRadioRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "radio",
  beforeLoad: () => {
    throw redirect({ to: "/settings/lora", replace: true });
  },
});

export const welcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/welcome",
  component: WelcomePage,
  staticData: { hideTabBar: true },
});

const nodesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/nodes",
  beforeLoad: () => {
    throw redirect({ to: "/settings", replace: true });
  },
});

const dialogWithParamsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/dialog/$dialogId",
  component: DialogManager,
});

const connectionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/connections",
  beforeLoad: () => {
    useAppStore.getState().openConnections();
    throw redirect({ to: "/settings", replace: true });
  },
});

export const routeTree = rootRoute.addChildren([
  indexRoute,
  messagesRoute,
  messagesWithParamsRoute,
  mapRoute,
  mapWithParamsRoute,
  settingsRoute.addChildren([
    userRoute,
    loraRoute,
    channelsRoute,
    securityRoute,
    deviceRoute,
    moduleRoute,
    administrationRoute,
    backupRestoreRoute,
    firmwareRoute,
    cleanNodeDbRoute,
    debugRoute,
    appSettingsRoute,
    messageFilterRoute,
    aboutRoute,
    helpRoute,
    legacyRadioRoute,
  ]),
  nodesRoute,
  welcomeRoute,
  dialogWithParamsRoute,
  connectionsRoute,
]);

const router = createRouter({
  basepath: import.meta.env.BASE_URL,
  routeTree,
  context: {
    stores: {
      app: {} as ReturnType<typeof useAppStore>,
    },
    i18n: {} as ReturnType<typeof import("react-i18next").useTranslation>,
  },
});
export { router };
