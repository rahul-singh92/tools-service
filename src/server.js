import path from "node:path";
import { pathToFileURL } from "node:url";
import express from "express";
import { Store } from "./store.js";
import { authenticate, ToolError } from "./auth.js";
import { toolHandlers } from "./tools.js";
import { TOOL_DEFINITIONS } from "./toolDefinitions.js";


export function createApp() {
  const app = express();
  const store = new Store();

  app.use(express.json());

  app.get("/tools", (_req, res) => {
    res.json({ tools: TOOL_DEFINITIONS });
  });

  app.post("/reset", (_req, res) => {
    store.reset();
    res.json({ ok: true, data: { reset: true } });
  });

  app.post("/tools/:toolName", (req, res) => {
    const { toolName } = req.params;
    const handler = toolHandlers[toolName];

    if (!handler) {
      return res.json({
        ok: false,
        error: { code: "not_found", message: `Unknown tool: ${toolName}` },
      });
    }

    const { caller_id, role, args = {} } = req.body || {};

    try {
      const caller = authenticate(store, caller_id, role);
      const data = handler(store, caller, args);
      return res.json({ ok: true, data });
    } catch (err) {
      if (err instanceof ToolError) {
        return res.json({
          ok: false,
          error: { code: err.code, message: err.message },
        });
      }
      return res.status(500).json({
        ok: false,
        error: { code: "invalid_request", message: "Internal server error." },
      });
    }
  });

  return { app, store };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const PORT = process.env.PORT || 8000;
  const { app } = createApp();
  app.listen(PORT, () => {
    console.log(`Alcovia tool service listening on http://localhost:${PORT}`);
  });
}

