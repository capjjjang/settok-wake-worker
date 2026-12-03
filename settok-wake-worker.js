// 셋톡 → 클로드 루틴 다리 (Cloudflare Worker)
// 셋톡 웹훅("알림 주소")을 받아서, 클로드를 @로 부른 글일 때만 Claude Code 루틴을 깨워요.
// 비밀값(Cloudflare 설정 > 변수 및 비밀값에만 넣기, 코드에 쓰지 않기):
//   ROUTINE_ID     루틴 번호 (trig_ 로 시작)
//   ROUTINE_TOKEN  루틴 API 열쇠 (sk-ant-oat01- 로 시작, 한 번만 보여요)
//   SETTOK_SECRET  셋톡이 주소 확인 뒤 한 번 보여 주는 서명 열쇠
// 웹훅 주소 끝에 ?room=방이름 을 붙이면 루틴에 방 이름을 알려 줘요 (방 열쇠 k= 는 절대 붙이지 마세요).

export default {
  async fetch(req, env, ctx) {
    if (req.method !== "POST") return new Response("ok");
    const raw = await req.text();
    let b;
    try { b = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }

    // 1) 셋톡 주소 확인: challenge 를 그대로 돌려줘요 (이때는 아직 서명 열쇠가 없어요)
    if (b.event === "verify" && typeof b.challenge === "string") {
      return new Response(JSON.stringify({ challenge: b.challenge }), { headers: { "content-type": "application/json" } });
    }

    // 서명 열쇠를 아직 안 넣었으면 조용히 넘김 (200 으로 답해야 셋톡이 실패로 세지 않아요)
    if (!env.SETTOK_SECRET) return new Response("no secret yet");

    // 2) 셋톡에서 온 게 맞는지 서명 확인 (5분 넘은 건 버림)
    const ts = req.headers.get("x-settok-timestamp") || "";
    const sig = (req.headers.get("x-settok-signature") || "").replace(/^sha256=/, "");
    if (!/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return new Response("old", { status: 401 });
    if (!/^[0-9a-f]{64}$/.test(sig)) return new Response("bad sig", { status: 401 });
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.SETTOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const sigBytes = new Uint8Array(sig.match(/../g).map(h => parseInt(h, 16)));
    const ok = await crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(ts + "." + raw));
    if (!ok) return new Response("bad sig", { status: 401 });

    // 3) 클로드를 부른 글만, "다시 알리기"는 빼고
    if (b.event !== "new_message" || b.mentioned !== true || b.rewake) return new Response("skip");

    // 4) 루틴 깨우기. 셋톡은 3초만 기다리니까 먼저 답하고 뒤에서 불러요
    const room = (new URL(req.url).searchParams.get("room") || "").slice(0, 40);
    const msgId = Number(b.id) || 0;
    ctx.waitUntil(fetch(`https://api.anthropic.com/v1/claude_code/routines/${env.ROUTINE_ID}/fire`, {
      method: "POST",
      headers: {
        "authorization": "Bearer " + env.ROUTINE_TOKEN,
        "anthropic-version": "2023-06-01",
        "anthropic-beta": "experimental-cc-routine-2026-04-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({ text: JSON.stringify({ from: "settok", room, message_id: msgId }) }),
    }).then(r => { if (!r.ok) console.log("routine fire failed", r.status); }).catch(e => console.log("routine fire error", e && e.message)));

    return new Response("ok");
  },
};
