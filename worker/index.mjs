// Cloudflare Worker: /api/* → API цөм (Durable Object хадгалалт), бусад нь static assets (public/)
// KV нь "eventually consistent" тул уншаад-бичих үед хуучин өгөгдөл буцаж ирэх эрсдэлтэй.
// Тиймээс бүх өгөгдлийг нэг Durable Object (SQLite, үнэгүй багцад ажилладаг) дотор хадгална:
// хүчтэй тууштай (strongly consistent) бөгөөд хүсэлтүүд дараалан боловсруулагдана.
import { DurableObject } from "cloudflare:workers";
import { handleApi, UNDO_TTL_MS } from "../src/api-core.mjs";

const doStorage = (st) => ({
  getJSON: async (k) => {
    const v = await st.get(k);
    return v === undefined ? null : JSON.parse(v);
  },
  setJSON: (k, v) => st.put(k, JSON.stringify(v)),
  delete: (k) => st.delete(k),
  listKeys: async (prefix) => [...(await st.list({ prefix })).keys()],
});

export class OzStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.queue = Promise.resolve();
  }
  fetch(req) {
    // Нэг хүсэлтийг бүрэн дуусгаад дараагийнхыг эхлүүлнэ (давхар товшилт, зэрэг хүсэлтэд аюулгүй)
    const run = this.queue.then(() =>
      handleApi(req, { storage: doStorage(this.ctx.storage), getEnv: (k) => this.env[k] })
    );
    this.queue = run.catch(() => {});
    // Устгасан зүйл (undo) хугацаа дуусмагц автоматаар цэвэрлэгдэнэ
    if (req.method === "DELETE") run.then((r) => r.ok && this.ctx.storage.setAlarm(Date.now() + UNDO_TTL_MS + 60_000)).catch(() => {});
    return run;
  }
  async alarm() {
    const cutoff = Date.now() - UNDO_TTL_MS;
    const keys = [...(await this.ctx.storage.list({ prefix: "trash/" })).keys()];
    const old = keys.filter((k) => Number(k.split("/")[1]?.split("_")[0]) < cutoff);
    for (let i = 0; i < old.length; i += 128) await this.ctx.storage.delete(old.slice(i, i + 128));
    if (old.length < keys.length) await this.ctx.storage.setAlarm(Date.now() + 10 * 60_000);
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const stub = env.OZ_STORE.get(env.OZ_STORE.idFromName("main"));
      return stub.fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
};
