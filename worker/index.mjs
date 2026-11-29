// Cloudflare Worker: /api/* → API цөм (KV хадгалалт), бусад нь static assets (public/)
import { handleApi } from "../src/api-core.mjs";

const kvStorage = (kv) => ({
  getJSON: (k) => kv.get(k, "json"),
  setJSON: (k, v) => kv.put(k, JSON.stringify(v)),
  delete: (k) => kv.delete(k),
  listKeys: async (prefix) => {
    const keys = [];
    let cursor;
    do {
      const r = await kv.list({ prefix, cursor });
      keys.push(...r.keys.map((x) => x.name));
      cursor = r.list_complete ? undefined : r.cursor;
    } while (cursor);
    return keys;
  },
});

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return handleApi(req, { storage: kvStorage(env.OZ_KV), getEnv: (k) => env[k] });
    }
    return env.ASSETS.fetch(req);
  },
};
