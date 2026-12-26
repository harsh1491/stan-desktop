const { app, BrowserWindow, Menu, session, shell } = require("electron");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const distDir = path.join(__dirname, "web-dist");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

let pendingPickerResolve = null;

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const parsed = new URL(req.url || "/", "http://127.0.0.1");

      if (parsed.pathname === "/__stan_picker") {
        const chosenId = parsed.searchParams.get("id") || "";
        if (pendingPickerResolve) {
          const done = pendingPickerResolve;
          pendingPickerResolve = null;
          done(chosenId);
        }
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end("ok");
        return;
      }

      let relPath = decodeURIComponent(parsed.pathname);
      if (relPath === "/") relPath = "/index.html";

      let filePath = path.join(distDir, relPath);
      if (!filePath.startsWith(distDir)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, "index.html");
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "credentialless",
      });
      fs.createReadStream(filePath).pipe(res);
    });

    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function showDevicePicker(webContents, title, items) {
  const payload = JSON.stringify({ title, items });
  const script = `(() => {
    const data = ${payload};
    let overlay = document.getElementById("__stan-device-picker");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "__stan-device-picker";
      overlay.style.cssText = "position:fixed;inset:0;z-index:999999;background:rgba(0,0,0,0.68);display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;";
      document.body.appendChild(overlay);
    }
    const choose = (id) => {
      overlay.remove();
      fetch("/__stan_picker?id=" + encodeURIComponent(id));
    };
    overlay.innerHTML = "";
    const card = document.createElement("div");
    card.style.cssText = "background:#111827;color:#f9fafb;border:1px solid #374151;border-radius:10px;width:420px;max-width:92vw;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,0.6);";
    const heading = document.createElement("div");
    heading.textContent = data.title;
    heading.style.cssText = "font-size:16px;font-weight:600;margin-bottom:12px;";
    card.appendChild(heading);

    const list = document.createElement("div");
    list.style.cssText = "display:flex;flex-direction:column;gap:8px;max-height:260px;overflow-y:auto;margin-bottom:16px;";
    if (data.items.length === 0) {
      const empty = document.createElement("div");
      empty.textContent = "Scanning for devices...";
      empty.style.cssText = "color:#9ca3af;font-size:14px;padding:12px 0;";
      list.appendChild(empty);
    } else {
      for (const item of data.items) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.style.cssText = "text-align:left;background:#1f2937;color:#f9fafb;border:1px solid #374151;border-radius:6px;padding:10px 12px;cursor:pointer;display:flex;flex-direction:column;gap:2px;";
        btn.onmouseenter = () => { btn.style.borderColor = "#8826A4"; };
        btn.onmouseleave = () => { btn.style.borderColor = "#374151"; };
        const nameEl = document.createElement("span");
        nameEl.textContent = item.label;
        nameEl.style.cssText = "font-size:14px;font-weight:600;";
        const subEl = document.createElement("span");
        subEl.textContent = item.detail;
        subEl.style.cssText = "font-size:12px;color:#9ca3af;";
        btn.appendChild(nameEl);
        btn.appendChild(subEl);
        btn.onclick = () => choose(item.id);
        list.appendChild(btn);
      }
    }
    card.appendChild(list);

    const footer = document.createElement("div");
    footer.style.cssText = "display:flex;justify-content:flex-end;";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = "Cancel";
    cancelBtn.style.cssText = "background:transparent;color:#d1d5db;border:1px solid #4b5563;border-radius:6px;padding:6px 14px;cursor:pointer;font-size:13px;";
    cancelBtn.onclick = () => choose("");
    footer.appendChild(cancelBtn);
    card.appendChild(footer);
    overlay.appendChild(card);
  })();`;
  webContents.executeJavaScript(script).catch(() => {});
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);

  const allowedPerms = new Set([
    "serial",
    "bluetooth",
    "usb",
    "hid",
    "clipboard-sanitized-write",
  ]);
  session.defaultSession.setPermissionCheckHandler((_wc, permission) =>
    allowedPerms.has(permission),
  );
  session.defaultSession.setDevicePermissionHandler((details) =>
    allowedPerms.has(details.deviceType),
  );

  session.defaultSession.on(
    "select-serial-port",
    (event, portList, webContents, callback) => {
      event.preventDefault();
      if (!portList || portList.length === 0) {
        callback("");
        return;
      }
      pendingPickerResolve = (chosenId) => callback(chosenId);
      const items = portList.map((p) => ({
        id: p.portId,
        label: p.displayName ? `${p.displayName} (${p.portName})` : p.portName,
        detail:
          p.vendorId && p.productId
            ? `Port: ${p.portName} · VID: ${p.vendorId} PID: ${p.productId}`
            : `Serial Port: ${p.portName}`,
      }));
      showDevicePicker(webContents, "Select Serial Radio Port", items);
    },
  );

  const { server, port } = await startStaticServer();

  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 900,
    minHeight: 620,
    title: "STAN Desktop",
    icon: path.join(__dirname, "icon.png"),
    backgroundColor: "#120d18",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.on(
    "select-bluetooth-device",
    (event, deviceList, callback) => {
      event.preventDefault();
      pendingPickerResolve = (chosenId) => callback(chosenId);
      const items = deviceList.map((d) => ({
        id: d.deviceId,
        label: d.deviceName || "Unknown Bluetooth Device",
        detail: `ID: ${d.deviceId}`,
      }));
      showDevicePicker(
        mainWindow.webContents,
        "Select Bluetooth Radio",
        items,
      );
    },
  );

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/settings`);

  app.on("window-all-closed", () => {
    server.close();
    app.quit();
  });
});
