import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

let hash = "";
// Builds without tags (staging, previews, shallow clones) leave this empty,
// so the app shows only the commit rather than a made-up version.
let version = "";
try {
  hash = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
} catch (error) {
  console.error("Error getting git hash:", error);
  hash = "DEV";
}

try {
  version = execSync("git describe --tags --abbrev=0", {
    encoding: "utf8",
  }).trim();
} catch (error) {
  console.error("Error getting git version:", error);
}

const CONTENT_SECURITY_POLICY =
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net https://cdn-cookieyes.com; style-src 'self' 'unsafe-inline' data: https://rsms.me https://cdn.jsdelivr.net; img-src 'self' data: blob: https:; font-src 'self' data: https://rsms.me https://cdn.jsdelivr.net; worker-src 'self' blob:; object-src 'none'; base-uri 'self';";

/** Sets the page title and, when given a client ID, adds the CookieYes banner. */
function indexHtml(options: {
  title: string;
  cookieYesClientId?: string;
}): Plugin {
  return {
    name: "meshtastic:index-html",
    transformIndexHtml: (html) => ({
      html: html.replace(
        /<title>.*<\/title>/,
        `<title>${options.title}</title>`,
      ),
      tags: options.cookieYesClientId
        ? [
            // This is for GDPR/CCPA compliance
            {
              tag: "script",
              attrs: {
                async: true,
                src: `https://cdn-cookieyes.com/client_data/${options.cookieYesClientId}/script.js`,
              },
              injectTo: "head-prepend",
            },
          ]
        : [],
    }),
  };
}

const VIRTUAL_LOGOS_ID = "virtual:app-logos";
const RESOLVED_VIRTUAL_LOGOS_ID = `\0${VIRTUAL_LOGOS_ID}`;
const LOGO_EXT_RE = /\.(png|svg|jpe?g|webp|ico)$/i;

function formatLogoLabel(fileName: string): string {
  const stem = fileName.replace(/\.[^.]+$/, "");
  const cleaned = stem.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return fileName;
  return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function scanLogoFiles(logosDir: string): Array<{
  id: string;
  fileName: string;
  label: string;
}> {
  if (!fs.existsSync(logosDir)) return [];
  const entries = fs
    .readdirSync(logosDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LOGO_EXT_RE.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => {
      const aDefault = a.replace(/\.[^.]+$/, "").toLowerCase() === "default";
      const bDefault = b.replace(/\.[^.]+$/, "").toLowerCase() === "default";
      if (aDefault !== bDefault) return aDefault ? -1 : 1;
      return a.localeCompare(b, undefined, { sensitivity: "base" });
    });

  return entries.map((fileName) => ({
    id: fileName,
    fileName,
    label: formatLogoLabel(fileName),
  }));
}

/** Scans public/logos/ at build/dev time and exposes virtual:app-logos. */
function appLogosPlugin(): Plugin {
  let logosDir = path.resolve(process.cwd(), "./public/logos");

  return {
    name: "stan:app-logos",
    configResolved(config) {
      logosDir = path.resolve(config.publicDir, "logos");
    },
    resolveId(id) {
      if (id === VIRTUAL_LOGOS_ID) return RESOLVED_VIRTUAL_LOGOS_ID;
      return undefined;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_LOGOS_ID) return undefined;
      const logos = scanLogoFiles(logosDir);
      return `export const APP_LOGOS = ${JSON.stringify(logos)};\n`;
    },
    configureServer(server) {
      server.watcher.add(logosDir);
      const normalizedDir = path.normalize(logosDir + path.sep).toLowerCase();
      const reloadIfLogo = (filePath: string) => {
        const normalizedFile = path.normalize(filePath).toLowerCase();
        if (
          !normalizedFile.startsWith(normalizedDir) ||
          !LOGO_EXT_RE.test(filePath)
        ) {
          return;
        }
        const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_LOGOS_ID);
        if (mod) {
          server.moduleGraph.invalidateModule(mod);
        }
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("add", reloadIfLogo);
      server.watcher.on("unlink", reloadIfLogo);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd());

  const isProd = mode === "production";
  const isTest = env.VITE_IS_TEST;
  const useHTTPS = env.VITE_USE_HTTPS === "true";

  return {
    base:
      process.env.VITE_BASE_PATH ||
      (mode === "production" ? "/stan-desktop/" : "/"),
    plugins: [
      react(),
      tailwindcss(),
      ...(useHTTPS ? [basicSsl()] : []),
      indexHtml({
        title: isTest ? "STAN Desktop (TEST)" : "STAN Desktop",
        cookieYesClientId: isProd ? env.VITE_COOKIEYES_CLIENT_ID : undefined,
      }),
      appLogosPlugin(),
      VitePWA({
        selfDestroying: true,
      }),
    ],
    optimizeDeps: {
      include: ["react/jsx-runtime", "maplibre-gl"],
    },
    define: {
      "import.meta.env.VITE_COMMIT_HASH": JSON.stringify(hash),
      "import.meta.env.VITE_VERSION": JSON.stringify(version),
    },
    build: {
      emptyOutDir: true,
      assetsDir: "./",
    },
    // sqlocal ships an OPFS-backed Web Worker; rolldown only allows ES-format
    // workers when code-splitting is on (which Vite enables by default).
    worker: {
      format: "es",
    },
    resolve: {
      alias: {
        "@app": path.resolve(process.cwd(), "./src"),
        "@pages": path.resolve(process.cwd(), "./src/pages"),
        "@components": path.resolve(process.cwd(), "./src/components"),
        "@core": path.resolve(process.cwd(), "./src/core"),
        "@layouts": path.resolve(process.cwd(), "./src/layouts"),
      },
    },
    server: {
      port: 3000,
      headers: {
        "Content-Security-Policy": CONTENT_SECURITY_POLICY,
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "credentialless",
        "X-Content-Type-Options": "nosniff",
        "Strict-Transport-Security":
          "max-age=63072000; includeSubDomains; preload",
        "Referrer-Policy": "strict-origin-when-cross-origin",
      },
    },
  };
});
