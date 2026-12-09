# 네무위키 웹

[기존 위키](https://www.nemuwiki.com/)와 [신규 화면](https://www.nemuwiki.com/next/)을 GitHub Pages에서 배포합니다. 두 화면은 동일한 계정, 문서, 이미지 저장소를 사용합니다.

| 위치 | 역할 |
| --- | --- |
| 루트 HTML, `js/wiki.js`, `js/page/`, `css/` | 기존 위키 화면 |
| `next/` | 신규 위키 화면과 문서 편집기 |
| `chat/`, `dialog/` | 위키 계정으로 사용하는 채팅과 대화록 |
| `wiki/` | 예전 문서 주소를 현재 페이지로 연결 |
| `js/firebase.js`, `js/wiki-backend.js` | Firebase 로그인과 기존·신규 화면의 데이터 API 연결 |
| `next/wiki-api.js`, `next/api-settings.js` | 문서 조회와 메인·백업 API 설정 |
| `wiki-media-sw.js` | 관리 이미지의 PC 우선 다운로드 |

## 배포

HTML·CSS·JavaScript를 직접 수정합니다. `main`에 푸시하면 [Pages 워크플로](.github/workflows/static.yml)가 이 저장소의 정적 파일을 배포합니다. Actions 배포 결과를 확인한 뒤 루트, `/next/`, 채팅, 기존 `/wiki/` 링크를 점검합니다.

브라우저는 [메인 API 상태 주소](https://api.nemuwiki.com/next/api/health)를 우선 호출하고, 접속 장애가 발생하면 Supabase로 전환합니다. 로그인과 메일 인증은 Firebase가 처리합니다. 서버 설치와 배포, API 요청·응답 규격은 비공개 서버 저장소에서 관리합니다. [서버 구성](https://github.com/starry-asterisk/nemuwiki-server/blob/main/ARCHITECTURE.md) · [API 문서](https://github.com/starry-asterisk/nemuwiki-server/blob/main/API.md)
