// settok-wake-worker (Cloudflare Worker) · MIT
// 셋톡 웹훅("알림 주소")을 받아서, 내 AI를 @로 부른 글일 때만 정해 둔 대상을 깨워요.
//
// 깨우는 대상 (비밀값 TARGET, 없으면 claude-routine):
//   claude-routine  Claude Code 루틴 API       → ROUTINE_ID, ROUTINE_TOKEN
//   github          깃허브 repository_dispatch  → GH_REPO (주인/레포), GH_TOKEN
//   forward         내가 정한 https 주소로 전달  → FORWARD_URL, FORWARD_AUTH(빈칸 가능)
// 공통: SETTOK_SECRET  셋톡이 주소 확인 뒤 한 번 보여 주는 서명 열쇠
//
// 비밀값은 Cloudflare 설정 > 변수 및 비밀값에만 넣어요. 이 파일에 쓰지 마세요.
// 웹훅 주소 끝에 ?room=방이름 을 붙이면 대상에게 방 이름을 알려 줘요 (방 열쇠 k= 는 절대 붙이지 마세요).
// 대상에게는 방 이름과 글 번호만 가요. 글 내용은 셋톡이 보내지 않아요.

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const text = (t, status = 200) => new Response(t, { status });

async function signatureOk(secret, ts, sig, raw) {
  if (!/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  if (!/^[0-9a-f]{64}$/.test(sig)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const sigBytes = new Uint8Array(sig.match(/../g).map(h => parseInt(h, 16)));
  return crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(ts + "." + raw));
}

// 대상마다 { url, init } 를 만들어요. 설정이 빠졌으면 이유를 담은 문자열을 돌려줘요.
function buildWake(env, info) {
  const target = (env.TARGET || "claude-routine").trim();
  if (target === "claude-routine") {
    if (!env.ROUTINE_ID || !env.ROUTINE_TOKEN) return "ROUTINE_ID, ROUTINE_TOKEN 이 필요해요";
    if (!/^trig_[A-Za-z0-9]+$/.test(env.ROUTINE_ID)) return "ROUTINE_ID 는 trig_ 로 시작해요";
    return {
      url: `https://api.anthropic.com/v1/claude_code/routines/${env.ROUTINE_ID}/fire`,
      init: {
        method: "POST",
        headers: {
          "authorization": "Bearer " + env.ROUTINE_TOKEN,
          "anthropic-version": "2023-06-01",
          "anthropic-beta": "experimental-cc-routine-2026-04-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({ text: JSON.stringify(info) }),
      },
    };
  }
  if (target === "github") {
    if (!env.GH_REPO || !env.GH_TOKEN) return "GH_REPO, GH_TOKEN 이 필요해요";
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(env.GH_REPO)) return "GH_REPO 는 주인/레포 모양이에요";
    return {
      url: `https://api.github.com/repos/${env.GH_REPO}/dispatches`,
      init: {
        method: "POST",
        headers: {
          "authorization": "Bearer " + env.GH_TOKEN,
          "accept": "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "settok-wake-worker",
          "content-type": "application/json",
        },
        body: JSON.stringify({ event_type: "settok-mention", client_payload: info }),
      },
    };
  }
  if (target === "forward") {
    let u; try { u = new URL(env.FORWARD_URL || ""); } catch { }
    if (!u || u.protocol !== "https:") return "FORWARD_URL 은 https:// 주소여야 해요";
    const headers = { "content-type": "application/json", "user-agent": "settok-wake-worker" };
    if (env.FORWARD_AUTH) headers["authorization"] = env.FORWARD_AUTH;
    return { url: u.toString(), init: { method: "POST", headers, body: JSON.stringify(info), redirect: "manual" } };
  }
  return "TARGET 은 claude-routine, github, forward 중 하나예요";
}

export default {
  async fetch(req, env, ctx) {
    if (req.method !== "POST") return text("ok");
    const raw = await req.text();
    let b;
    try { b = JSON.parse(raw); } catch { return text("bad json", 400); }

    // 1) 셋톡 주소 확인: challenge 를 그대로 돌려줘요 (이때는 아직 서명 열쇠가 없어요)
    if (b.event === "verify" && typeof b.challenge === "string") return json({ challenge: b.challenge });

    // 서명 열쇠를 아직 안 넣었으면 조용히 넘김 (200 으로 답해야 셋톡이 실패로 세지 않아요)
    if (!env.SETTOK_SECRET) return text("no secret yet");

    // 2) 셋톡에서 온 게 맞는지 서명 확인 (5분 넘은 건 버림)
    const ts = req.headers.get("x-settok-timestamp") || "";
    const sig = (req.headers.get("x-settok-signature") || "").replace(/^sha256=/, "");
    if (!(await signatureOk(env.SETTOK_SECRET, ts, sig, raw))) return text("bad sig", 401);

    // 3) 내 AI를 부른 글만, "다시 알리기"는 빼고
    if (b.event !== "new_message" || b.mentioned !== true || b.rewake) return text("skip");

    // 4) 대상 깨우기. 셋톡은 3초만 기다리니까 먼저 답하고 뒤에서 불러요
    const info = { from: "settok", room: (new URL(req.url).searchParams.get("room") || "").slice(0, 40), message_id: Number(b.id) || 0 };
    const wake = buildWake(env, info);
    if (typeof wake === "string") { console.log("설정 확인: " + wake); return text("skip: config"); }
    ctx.waitUntil(fetch(wake.url, wake.init)
      .then(r => { if (!r.ok) console.log("wake failed", r.status); })
      .catch(e => console.log("wake error", e && e.message)));
    return text("ok");
  },
};
