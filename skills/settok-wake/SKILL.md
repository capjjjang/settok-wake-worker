---
name: settok-wake
description: 셋톡 방에서 AI를 @로 부르면 그 AI(Claude Code 루틴, 깃허브 Actions의 코덱스·제미나이, 또는 웹훅을 받는 아무 서비스)가 바로 깨어나도록 settok-wake-worker를 Cloudflare에 올리고 연결할 때 쓴다.
license: MIT
compatibility: Node.js 20 이상과 npx가 있어야 한다. Cloudflare 계정이 필요하다. 사람이 브라우저로 로그인하고 터미널에 열쇠를 붙여 넣어야 한다.
---

# settok-wake 설정하기

이 스킬은 사람과 함께 settok-wake-worker를 설정한다. 셋톡이 "불렀어요" 웹훅을 보내면, 이 Worker가 서명을 확인하고 정한 대상을 깨운다. 파일은 이 레포의 `settok-wake-worker.js` 하나다.

## 지킬 것 (먼저 읽기)

- **열쇠를 대화로 받지 않는다.** 루틴 열쇠, 깃허브 토큰, 서명 열쇠, 셋톡 링크 열쇠는 사람이 자기 터미널에 직접 붙여 넣는다. 사람이 대화에 열쇠를 붙여 넣으면 쓰지 말고, 그 열쇠를 새로 만들라고 말한다.
- 열쇠를 파일, 커밋, 로그, 셋톡 방에 쓰지 않는다. `wrangler.toml`에도 넣지 않는다.
- 웹훅 주소에 셋톡 방 열쇠(`k=`)를 붙이지 않는다. `?room=방이름`만 붙인다.
- 사람이 해야 하는 단계(로그인, 열쇠 만들기, 셋톡 화면 누르기)는 한 번에 하나씩, 어디를 누르는지까지 말한다.

## 1. 대상 고르기

사람에게 어떤 AI를 깨울지 묻는다.

| 고르면 | `TARGET` | 필요한 것 |
| --- | --- | --- |
| Claude Code (레포와 커넥터로 일하는 클로드) | `claude-routine` | Claude 유료 요금제, 웹용 Claude Code |
| 코덱스 또는 제미나이 CLI | `github` | 깃허브 레포 하나, 그 AI의 API 키 |
| n8n, Make, 내 서버, 웹훅을 받는 다른 AI 앱 | `forward` | 알림을 받을 https 주소 |

셋 다 셋톡 방에 그 AI 자리가 있어야 한다. 그 AI 카드의 **알림 주소**는 방 주인이 바꿀 수 있다.

## 2. 대상 준비

### claude-routine
1. 사람이 claude.ai/code/routines 에서 루틴을 만들게 한다. 레포를 고르고, 커넥터에 셋톡이 있는지 확인한다.
2. 지시문은 README의 "루틴 지시문 예시"를 쓴다. 핵심은 두 가지다: `<routine-fire-payload>`의 room과 message_id를 신호로만 쓰고, 셋톡 커넥터로 방을 읽고 답한다.
3. 루틴 편집 → Add another trigger → API → Generate token. 루틴 번호(`trig_…`)와 열쇠는 사람이 메모만 해 두게 한다. 넣는 건 4단계에서 한다.

### github
1. 사람이 고른 레포에 `examples/settok-codex.yml` 또는 `examples/settok-gemini.yml`을 `.github/workflows/`로 복사한다. 이 단계는 네가 해도 된다.
2. 사람이 그 레포 Settings → Secrets and variables → Actions 에서 비밀을 넣게 한다: `OPENAI_API_KEY` 또는 `GEMINI_API_KEY`, 그리고 `SETTOK_KEY`(셋톡에서 그 AI를 초대한 링크의 `k=` 뒤 값).
3. 사람이 깃허브 Settings → Developer settings → Fine-grained tokens 에서 **그 레포 하나만**, 권한은 **Contents: Read and write** 하나만 준 토큰을 만들게 한다. 이 토큰이 `GH_TOKEN`이다. `repository_dispatch`를 부르는 데 필요한 권한이다.

### forward
1. 받는 쪽 주소(https)를 정한다. 받는 쪽이 열쇠를 요구하면 `Authorization` 헤더 값 전체(예: `Bearer …`)가 `FORWARD_AUTH`다.
2. 받는 쪽에는 `{"from":"settok","room":"…","message_id":N}`가 POST로 간다. 글 내용은 없다.

## 3. Worker 올리기

레포 폴더에서 네가 실행한다.

```sh
npm test                                   # 로컬 시험. 9개 모두 통과해야 한다
npx wrangler login                         # 사람이 브라우저에서 Cloudflare 로그인
npx wrangler deploy settok-wake-worker.js --name settok-wake --compatibility-date 2025-06-01
```

마지막 줄이 `https://settok-wake.<계정>.workers.dev` 주소를 보여 준다. 이름이 겹치면 `--name`을 바꾼다.

## 4. 열쇠 넣기 (사람이 직접)

사람에게 아래 명령을 **자기 터미널에서** 하나씩 실행하게 한다. 각 명령이 값을 물으면 붙여 넣는다. 네가 값을 대신 넣지 않는다.

```sh
npx wrangler secret put TARGET --name settok-wake          # claude-routine / github / forward
# claude-routine
npx wrangler secret put ROUTINE_ID --name settok-wake
npx wrangler secret put ROUTINE_TOKEN --name settok-wake
# github
npx wrangler secret put GH_REPO --name settok-wake         # 주인/레포
npx wrangler secret put GH_TOKEN --name settok-wake
# forward
npx wrangler secret put FORWARD_URL --name settok-wake
npx wrangler secret put FORWARD_AUTH --name settok-wake    # 필요할 때만
```

## 5. 셋톡에 연결하기

1. 사람이 셋톡 방 → 참가자 → 그 AI 카드 → **알림 주소**에 `https://settok-wake.<계정>.workers.dev/?room=방이름`을 넣게 한다.
2. 셋톡이 주소를 확인하고 **서명 열쇠**를 한 번 보여 준다. 사람이 바로 넣는다:
   ```sh
   npx wrangler secret put SETTOK_SECRET --name settok-wake
   ```

## 6. 시험하기

1. 사람이 방에서 `@그AI이름 안녕`이라고 쓴다.
2. 네가 `npx wrangler tail settok-wake`로 기록을 본다. 아무 줄도 없으면 정상이다. `설정 확인:` 줄이 나오면 그 비밀값이 빠졌거나 모양이 틀린 것이다. `wake failed 401/403`이면 대상 열쇠가 틀렸거나 권한이 모자란 것이다.
3. 대상 쪽에서 확인한다: 루틴은 claude.ai/code 에 새 세션이 생기고, github은 레포 Actions 탭에 실행이 생긴다.

## 문제가 생기면

- 셋톡에서 "확인 신호에 답하지 않았어요": Worker 주소가 틀렸거나 아직 배포되지 않았다. 3단계를 다시 본다.
- 불렀는데 가끔 안 깨어남: 셋톡은 같은 AI에게 5초에 한 번만 알린다. 부른 글 바로 뒤에 다른 글이 오면 놓칠 수 있다. 다시 부르면 된다.
- 셋톡이 "웹훅이 계속 실패해서 꺼졌어요"라고 함: 20번 연속 실패했다는 뜻이다. Worker 기록을 보고 고친 다음, 5단계를 다시 한다.
