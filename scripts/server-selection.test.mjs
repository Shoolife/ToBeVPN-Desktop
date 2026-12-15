import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";

// serverSelection.ts (with serverDisplay) compiled by rolldown and loaded from memory.
const modulePath = fileURLToPath(new URL("../src/session/serverSelection.ts", import.meta.url));
const bundle = await rolldown({ input: modulePath, logLevel: "silent" });
const code = (await bundle.generate({ format: "esm" })).output[0].code;
await bundle.close();
const sel = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
);
const { assignServerIds, findSameServer, isSameServerSelection, resolveServerId, sortServersForDisplay, vlessRouteId } = sel;

const server = (name, extra = {}) => ({
  name,
  country: "",
  address: "1.2.3.4",
  port: 443,
  sni: "a.example",
  uuid: "11111111-2222-000e-4444-555555555555",
  protocol: "vless",
  ...extra,
});

test("the id is IP:port:SNI:vlessRoute:name", () => {
  const [s] = assignServerIds([server("Нидерланды  2")]);
  assert.equal(s.id, "1.2.3.4:443:a.example:14:Нидерланды 2");
  assert.equal(vlessRouteId({ uuid: "x", protocol: "vless" }), "");
  const [h] = assignServerIds([server("H", { protocol: "hysteria2" })]);
  assert.equal(h.id, "hy2:1.2.3.4:443:a.example::H");
});

test("servers on one endpoint get their own ids; full duplicates are numbered", () => {
  const list = assignServerIds([server("A"), server("B"), server("A"), server("A", { uuid: "1-2-0001-4-5" })]);
  assert.deepEqual(new Set(list.map((s) => s.id)).size, 4);
  assert.equal(list[2].id, "1.2.3.4:443:a.example:14:A~2");
});

test("a selection on a shared endpoint stays itself, in any order", () => {
  for (const order of [["A", "B"], ["B", "A"]]) {
    const list = assignServerIds(order.map((n) => server(n)));
    for (const picked of list) {
      assert.equal(findSameServer(picked, list), picked);
      assert.equal(findSameServer({ ...picked, id: undefined }, list).name, picked.name);
    }
    assert.equal(isSameServerSelection(list[0], list[1]), false);
  }
});

test("an old endpoint-only id is narrowed by the name", () => {
  const list = assignServerIds([server("A"), server("B")]);
  assert.equal(findSameServer({ ...server("B"), id: "1.2.3.4:443:a.example" }, list).name, "B");
});

test("a rotated host is followed by name; a renamed server by its endpoint only if alone there", () => {
  const list = assignServerIds([server("A", { address: "5.6.7.8" }), server("C", { address: "9.9.9.9" })]);
  assert.equal(findSameServer(server("A"), list).address, "5.6.7.8");
  const renamed = assignServerIds([server("A2"), server("X", { address: "8.8.8.8" })]);
  assert.equal(findSameServer(server("A"), renamed).name, "A2");
  const shared = assignServerIds([server("A2"), server("B2")]);
  assert.equal(findSameServer(server("A"), shared), null);
});

test("a router slot saved with an old endpoint id finds its server by name", () => {
  const list = assignServerIds([server("A"), server("B")]);
  assert.equal(resolveServerId("1.2.3.4:443:a.example", "B", list).name, "B");
  assert.equal(resolveServerId(list[0].id, "A", list), list[0]);
});

test("before the check the panel's order stays, but unavailable servers sink at once", () => {
  const list = [
    { id: "down", ping: -1 },
    { id: "slow", ping: 90 },
    { id: "unknown", ping: 0 },
    { id: "off", ping: 15, off: true },
    { id: "fast", ping: 20 },
  ];
  const available = (s) => !s.off;
  assert.deepEqual(sortServersForDisplay(list, false, available).map((s) => s.id), ["slow", "unknown", "fast", "down", "off"]);
  // After the check: by delay, the unmeasured and failed after.
  assert.deepEqual(sortServersForDisplay(list, true, available).map((s) => s.id), ["off", "fast", "slow", "down", "unknown"]);
});
