# 네무위키 웹

[기존 위키](https://www.nemuwiki.com/)와 [신규 화면](https://www.nemuwiki.com/next/)을 GitHub Pages에서 배포합니다. 두 화면은 동일한 계정, 문서, 이미지 저장소를 사용합니다.

| 위치 | 역할 |
| --- | --- |
| 루트 HTML, `js/wiki.js`, `js/page/`, `css/` | 기존 위키 화면 |
| `next/` | 신규 위키 화면과 문서 편집기 |
| `chat/`, `dialog/` | 위키 계정으로 사용하는 채팅과 대화록 |
| `wiki/` | 예전 문서 주소를 현재 페이지로 연결 |
| `js/firebase.js`, `js/wiki-backend.js` | 위키 화면의 계정과 데이터 API 연결 |
| `js/supabase-auth.js`, `auth-return.html` | Supabase 로그인, 이메일 인증, 비밀번호 재설정 |
| `js/firebase-browser-session.js` | 기존 Firebase 브라우저 로그인 인계 |
| `next/wiki-api.js`, `next/api-settings.js` | 문서 조회와 메인·백업 API 설정 |
| `wiki-media-sw.js` | 관리 이미지의 PC 우선 다운로드 |

## 배포

HTML·CSS·JavaScript를 직접 수정합니다. `main`에 푸시하면 [Pages 워크플로](.github/workflows/static.yml)가 이 저장소의 정적 파일을 배포합니다. Actions 배포 결과를 확인한 뒤 루트, `/next/`, 채팅, 기존 `/wiki/` 링크를 점검합니다.

브라우저는 [메인 API 상태 주소](https://api.nemuwiki.com/next/api/health)를 우선 호출하고, 접속 장애가 발생하면 Supabase로 전환합니다. 서버 설치와 배포, API 요청·응답 규격은 비공개 서버 저장소에서 관리합니다. [서버 구성](https://github.com/starry-asterisk/nemuwiki-server/blob/main/ARCHITECTURE.md) · [API 문서](https://github.com/starry-asterisk/nemuwiki-server/blob/main/API.md)

## 계정 이관

새 로그인, 회원 가입, 이메일 인증, 비밀번호 재설정은 Supabase Auth를 사용합니다. 인증 메일은 Resend를 통해 발송됩니다. 기존 브라우저에 있는 Firebase 로그인은 동일한 위키 UID의 Supabase 세션으로 이어집니다.

브라우저는 저장된 Supabase 세션부터 확인합니다. 기존 Firebase 세션은 인계 요청에 사용되며, 위키 데이터 API는 Supabase 세션을 사용합니다. 연결에 실패하면 기존 브라우저 세션을 보관한 채 자동으로 한 번 더 시도합니다. 일시적인 문제로 연결이 지연되면 화면의 다시 시도 버튼으로 인계를 이어갈 수 있습니다.
