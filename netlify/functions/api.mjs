// Netlify Function wrapper: цөм логик src/api-core.mjs-д, хадгалалт Netlify Blobs
import { getStore } from "@netlify/blobs";
import { handleApi } from "../../src/api-core.mjs";

export const config = { path: "/api/*" };

const blobStorage = () => {
  const s = getStore({ name: "orlogo-zarlaga", consistency: "strong" });
  return {
    getJSON: (k) => s.get(k, { type: "json" }),
    setJSON: (k, v) => s.setJSON(k, v),
    delete: (k) => s.delete(k),
    listKeys: async (prefix) => (await s.list({ prefix })).blobs.map((b) => b.key),
  };
};
const getEnv = (k) => (typeof Netlify !== "undefined" ? Netlify.env.get(k) : undefined) ?? process.env[k];

export default (req) => handleApi(req, { storage: blobStorage(), getEnv });
