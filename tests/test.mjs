// 로컬 시험: node tests/test.mjs (Node 20 이상, 설치할 것 없음)
// 가짜 셋톡 요청으로 확인 신호, 서명, 세 대상 호출을 확인해요. 바깥으로는 아무것도 보내지 않아요.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import worker from "../settok-wake-worker.js";

const SECRET = "test-secret";
let sent = [];
globalThis.fetch = async (url, init) => { sent.push({ url, init }); return { ok: true, status: 200 }; };
const ctx = { waitUntil: p => p };
const flush = () => new Promise(r => setTimeout(r, 0));

function req(body, { sign = true, ts = Math.floor(Date.now() / 1000), badSig = false } = {}) {
  const raw = JSON.stringify(body);
  const headers = {};
  if (sign) {
    headers["x-settok-timestamp"] = String(ts);
    headers["x-settok-signature"] = "sha256=" + (badSig ? "0".repeat(64) : createHmac("sha256", SECRET).update(ts + "." + raw).digest("hex"));
  }
  return new Request("https://w.example.workers.dev/?room=시험방", { method: "POST", body: raw, headers });
}
async function call(env, body, opt) { sent = []; const r = await worker.fetch(req(body, opt), env, ctx); await flush(); return { status: r.status, body: await r.text() }; }
const mention = { event: "new_message", id: 42, mentioned: true, wake: true };
const base = { SETTOK_SECRET: SECRET };
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log("ok  " + name); };

await t("확인 신호에 challenge 를 돌려줌", async () => {
  const r = await call({}, { event: "verify", challenge: "abc123" }, { sign: false });
  assert.equal(r.status, 200); assert.equal(JSON.parse(r.body).challenge, "abc123");
});
await t("서명 열쇠가 없으면 200 으로 넘김", async () => {
  const r = await call({}, mention); assert.equal(r.status, 200); assert.equal(sent.length, 0);
});
await t("서명이 틀리면 401, 아무것도 안 부름", async () => {
  const r = await call({ ...base, ROUTINE_ID: "trig_x", ROUTINE_TOKEN: "t" }, mention, { badSig: true });
  assert.equal(r.status, 401); assert.equal(sent.length, 0);
});
await t("5분 넘은 요청은 401", async () => {
  const r = await call({ ...base, ROUTINE_ID: "trig_x", ROUTINE_TOKEN: "t" }, mention, { ts: Math.floor(Date.now() / 1000) - 600 });
  assert.equal(r.status, 401); assert.equal(sent.length, 0);
});
await t("안 부른 글과 다시 알리기는 건너뜀", async () => {
  const env = { ...base, ROUTINE_ID: "trig_x", ROUTINE_TOKEN: "t" };
  await call(env, { ...mention, mentioned: false }); assert.equal(sent.length, 0);
  await call(env, { ...mention, rewake: true }); assert.equal(sent.length, 0);
});
await t("TARGET 없으면 클로드 루틴을 부름", async () => {
  await call({ ...base, ROUTINE_ID: "trig_abc", ROUTINE_TOKEN: "tok" }, mention);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://api.anthropic.com/v1/claude_code/routines/trig_abc/fire");
  assert.equal(sent[0].init.headers.authorization, "Bearer tok");
  assert.deepEqual(JSON.parse(JSON.parse(sent[0].init.body).text), { from: "settok", room: "시험방", message_id: 42 });
});
await t("github 은 repository_dispatch 를 부름", async () => {
  await call({ ...base, TARGET: "github", GH_REPO: "me/agent", GH_TOKEN: "ghtok" }, mention);
  assert.equal(sent[0].url, "https://api.github.com/repos/me/agent/dispatches");
  assert.equal(sent[0].init.headers.authorization, "Bearer ghtok");
  const b = JSON.parse(sent[0].init.body);
  assert.equal(b.event_type, "settok-mention"); assert.deepEqual(b.client_payload, { from: "settok", room: "시험방", message_id: 42 });
});
await t("forward 는 정한 주소로 보내고, 열쇠는 있을 때만", async () => {
  await call({ ...base, TARGET: "forward", FORWARD_URL: "https://hook.example.com/x", FORWARD_AUTH: "Bearer f" }, mention);
  assert.equal(sent[0].url, "https://hook.example.com/x"); assert.equal(sent[0].init.headers.authorization, "Bearer f");
  await call({ ...base, TARGET: "forward", FORWARD_URL: "https://hook.example.com/x" }, mention);
  assert.equal(sent[0].init.headers.authorization, undefined);
});
await t("설정이 틀리면 부르지 않고 200 으로 넘김", async () => {
  for (const env of [{ ...base, TARGET: "forward", FORWARD_URL: "http://plain.example.com" }, { ...base, TARGET: "github", GH_REPO: "bad repo", GH_TOKEN: "x" }, { ...base, TARGET: "nope" }, { ...base }]) {
    const r = await call(env, mention); assert.equal(r.status, 200); assert.equal(sent.length, 0);
  }
});
console.log(`\n${n}개 모두 통과`);
