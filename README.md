# Good Morning News

매일 아침 뉴스와 자동차 소식을 모아 보여주는 모바일 우선 개인 브리핑 PWA입니다. 쇼핑 관심사를 둘러보고, 필요한 기사는 원문으로 이동하거나 기기에 책갈피로 저장할 수 있습니다.

> 이 저장소는 운영 중인 프로젝트의 **공개용 소스 사본**입니다. 운영 사이트 주소, 계정별 설정, 비밀키, 데이터베이스, 로그, 모델과 실행 파일은 포함하지 않습니다. 공개용 설정을 별도로 바꾸었으므로 기존 개인 서비스에 그대로 연결되는 백업본은 아닙니다.

## 주요 기능

### 뉴스

- 바이오·제약, 주식, 국제정세, AI·반도체, 경제·금융, 부동산, 과학·우주, 사회·정책의 8개 분야를 제공합니다.
- 각 분야 **10건 수집을 목표**로 합니다. 기사 부족이나 출처·모델 장애가 있으면 일부만 표시할 수 있습니다.
- 기기에서 고른 관심 분야 3개를 먼저 보여주고, 카테고리를 가로로 넘겨 나머지도 볼 수 있습니다.
- 기사 제목, 출처, 발행 시각과 원문 링크를 표시합니다. 기사 본문을 재게시하거나 새 요약을 만들지 않습니다.

### 자동차

국내 소식을 중심으로 신차, 전기차·충전, 자동차 정책, 리콜·안전, 모터스포츠, 행사, 산업 소식을 모읍니다. 화면 표시 건수에 고정 상한은 없지만, 수집 시간·데이터 출처·모델 처리 예산에는 제한이 있어 모든 자동차 소식을 망라하지는 않습니다.

위치 권한을 허용하면 주차·주유·충전 정보 패널을 사용할 수 있습니다. 제공 지역, 요금·잔여 면수, 외부 서비스의 인증·할당량에 따라 정보가 없거나 기능이 제한될 수 있습니다. 지도와 유가 서비스는 별도 설정이 필요합니다.

### 쇼핑·책갈피·설정

- 쇼핑은 기기에 저장한 연령대, 성별과 3~5개 관심사를 기반으로 한 **탐색형 검색 링크**입니다. 실시간 상품 재고나 개인화 추천을 보장하지 않습니다.
- 뉴스와 자동차의 관심 항목은 기기별 책갈피로 관리합니다. 북마크는 URL 중심의 로컬 저장 방식이며 자동 기기 간 동기화는 제공하지 않습니다. 브라우저 데이터를 지우면 사라질 수 있으므로 필요한 경우 내보내기를 이용하세요.
- 쇼핑·뉴스·자동차는 탭 또는 스와이프로 전환합니다. 글자·여백·카테고리 크기는 기기별 화면 배율 설정에서 조절합니다.
- 홈 화면에 설치해 사용할 수 있으며, 사용자가 허용한 기기에는 Web Push를 보낼 수 있습니다.

## 구성

```text
공개 RSS → Windows 로컬 워커 → 로컬 모델로 분류·중복 검토
                              ↓
                       게시 API → Supabase
                                      ↓
                              Next.js PWA / Web Push
```

| 구성 | 역할 |
| --- | --- |
| `app/`, `components/`, `lib/` | Next.js 화면, API, 서비스 로직 |
| `public/` | PWA 서비스 워커, 아이콘, 글꼴 |
| `briefing-worker/` | RSS 수집, SQLite 체크포인트, 로컬 모델 분류 및 게시 |
| `supabase/migrations/` | 데이터베이스 스키마와 접근 정책 |
| `scripts/` | 아이콘 생성 및 화면 검수 보조 도구 |
| `PRODUCT.md`, `DESIGN.md` | 제품 범위와 디자인 방향 |

사용 기술: Next.js 16, React 19, TypeScript, Supabase, Web Push, Node.js, SQLite. 패키지 버전은 `package.json`과 `pnpm-lock.yaml`을 확인하세요.

## 설치부터 첫 브리핑까지

**소스 설치 → 모델과 실행기 준비 → PC에서 첫 수집 → Supabase 설정 → 웹 배포와 첫 게시 → 예약 실행** 순서입니다. 클라우드 계정 없이 수집만 시험하려면 3단계까지 진행하면 됩니다. 모델은 Windows PC에서 실행되며, Vercel에 올리지 않습니다.

### 1. 소스와 개발 도구 설치

[Git](https://git-scm.com/downloads), [Node.js 24 LTS](https://nodejs.org/en/download), [pnpm](https://pnpm.io/installation)을 준비하세요. 아래는 **Windows 64비트(x64)** 방식을 기준으로 합니다. 수집기와 예약 실행 절차는 현재 Windows용입니다.

```powershell
git clone https://github.com/SMSM237/Good-Morning-News.git
cd Good-Morning-News
node --version
pnpm --version
pnpm install --frozen-lockfile
```

프로젝트가 지정한 pnpm 버전은 `package.json`에서 확인할 수 있습니다. pnpm이 없다면 `npm.cmd install --global pnpm@11.16.0`으로 설치할 수 있습니다. PowerShell에서 `pnpm.ps1` 실행이 제한되는 환경이라면 `pnpm.cmd`를 사용하세요.

### 2. 로컬 AI 모델과 실행기 준비

다운로드할 파일은 **두 개**입니다. 모델은 OpenAI의 [gpt-oss-20b](https://huggingface.co/openai/gpt-oss-20b)를 llama.cpp 팀이 GGUF 형식으로 배포한 것입니다. 이 모델은 기사 **분류와 유사 기사 판단**에만 쓰며, 요약을 생성하지 않습니다. OpenAI API 키, ChatGPT 구독, Ollama는 필요하지 않습니다.

| 무엇을 내려받나요? | 정확한 파일 |
| --- | --- |
| [gpt-oss-20b MXFP4 GGUF (Hugging Face, 고정 리비전)](https://huggingface.co/ggml-org/gpt-oss-20b-GGUF/blob/ef9b12f2ff56c69cf32153a02784e7a3c88bf524/gpt-oss-20b-MXFP4.gguf) | `gpt-oss-20b-MXFP4.gguf` (12,109,566,624바이트, 약 12.1 GB) |
| [llama.cpp b11669 (GitHub Releases)](https://github.com/ggml-org/llama.cpp/releases/tag/b11669) | [`llama-b11669-bin-win-vulkan-x64.zip`](https://github.com/ggml-org/llama.cpp/releases/download/b11669/llama-b11669-bin-win-vulkan-x64.zip) |

Windows x64 PC, Vulkan을 지원하는 그래픽 드라이버, 충분한 메모리와 디스크 여유가 필요합니다. 12.1 GB는 모델 **파일 크기**이며 실행에 필요한 메모리 전체가 아닙니다. 메모리와 처리 속도는 PC마다 다르므로 3단계로 먼저 확인하세요. 이 검증 목록은 위 파일 조합 전용입니다. 다른 양자화 파일이나 실행기 버전으로 바꾸거나 파일 이름만 바꿔 사용하지 마세요.

1. 저장소 루트에서 `New-Item -ItemType Directory -Force -Path .\briefing-worker\runtime`을 실행하세요. 내려받은 GGUF와 ZIP을 모두 해당 폴더로 옮깁니다.
2. **새 클론에서 처음 설치할 때**, 아래 명령으로 ZIP 체크섬을 확인하고 압축을 풉니다. ZIP 안에 있는 EXE·DLL은 함께 둡니다.

   ```powershell
   $archive = '.\briefing-worker\runtime\llama-b11669-bin-win-vulkan-x64.zip'
   $destination = '.\briefing-worker\runtime\llama-b11669'
   if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne '2c07574e7bde71321cb785282b20cc821e951132149eeceeea32ddebdbf0598e') {
     throw 'llama.cpp ZIP의 SHA-256이 다릅니다. 공식 파일을 다시 다운로드하세요.'
   }
   if (Test-Path -LiteralPath $destination) { throw '실행기 폴더가 이미 있습니다. 기존 파일을 덮어쓰지 않습니다.' }
   Expand-Archive -LiteralPath $archive -DestinationPath $destination
   Copy-Item -LiteralPath '.\briefing-worker\runtime-manifest.b11669.json' -Destination '.\briefing-worker\runtime\manifest.json'
   node --input-type=module -e "import { verifyRuntimeManifest } from './briefing-worker/local-runtime.mjs'; await verifyRuntimeManifest(); console.log('Runtime checksum OK');"
   ```

3. `Runtime checksum OK`가 나와야 다음 단계로 진행합니다. 모델을 읽어 해시를 계산하므로 시간이 걸릴 수 있습니다. 최종 배치는 아래와 같습니다. `runtime/`과 수집 데이터는 Git에 포함되지 않습니다.

   ```text
   briefing-worker/
     runtime-manifest.b11669.json
     runtime/
       manifest.json
       gpt-oss-20b-MXFP4.gguf
       llama-b11669/
         llama-server.exe
         ... 릴리스 ZIP의 DLL 등
   ```

   모델만 따로 확인하려면 `Get-FileHash -LiteralPath '.\briefing-worker\runtime\gpt-oss-20b-MXFP4.gguf' -Algorithm SHA256`을 실행하세요. SHA-256은 `27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901`입니다.

### 3. 게시 없이 첫 수집 실행

```powershell
node briefing-worker/cli.mjs collect --manual --minutes 10 --no-publish
node briefing-worker/cli.mjs status
```

이 명령은 공개 RSS를 읽고, 로컬 모델 서버를 `127.0.0.1`에서 잠시 실행한 뒤 종료합니다. 데이터베이스 계정이나 배포 주소가 없어도 되며 **웹 게시와 푸시는 하지 않습니다.** 결과는 `briefing-worker/data/` 아래의 `YYYY-MM-DD.snapshot.json`과 `YYYY-MM-DD.collect.status.json`에서 확인할 수 있습니다. 날짜는 한국시간 기준입니다.

수집 결과의 `counts.news`, `counts.automotive`와 `errors`를 보세요. 워커는 모델이 시작되지 않아도 명확한 제목을 규칙으로 분류할 수 있으므로, 건수가 나온 것만으로 모델이 동작했다고 판단하지 마세요. 모델을 직접 점검하려면 `node briefing-worker/evaluate-judge.mjs`를 실행하세요. 고정된 제목 표본을 모델에 보내고 로컬에 결과를 남기는 명령이며, 배포 또는 푸시를 하지 않습니다. 표본의 분류 오답과 모델 시작 실패는 구분해 확인하세요.

### 4. 본인 Supabase 준비

1. 새 **Supabase 프로젝트**를 만들고, [Supabase 설치 안내](supabase/README.md)에 따라 마이그레이션 11개를 파일명 순으로 적용하세요.
2. 저장소 루트에서 `.env.example`을 `.env.local`로 복사합니다. 이미 파일이 있다면 덮어쓰지 말고 필요한 항목을 추가하세요.
3. 프로젝트 URL과 **publishable key**를 넣습니다. 안내에 따라 게시 토큰을 하나 생성하고 **원문**을 로컬 `.env.local`의 `INGEST_TOKEN`에, **SHA-256 해시만** Supabase에 등록합니다.
4. `pnpm dev`를 실행해 표시된 로컬 주소를 엽니다. 아직 게시한 기사가 없다면 빈 목록이 정상입니다.

### 5. 웹 배포와 첫 게시

1. 휴대폰에서도 보려면 본인 계정으로 이 저장소를 포크한 뒤 [Vercel에 Next.js 앱으로 가져오기](https://vercel.com/docs/frameworks/full-stack/nextjs)를 하거나, 같은 Next.js 앱을 다른 HTTPS 서버에 배포합니다. 정적 파일 호스팅만으로는 게시·푸시 API가 작동하지 않습니다. 호스팅 요금과 사용 한도는 본인 계정에서 확인하세요.
2. [Vercel 환경 변수](https://vercel.com/docs/environment-variables)에 아래 표의 **웹 서버** 값을 넣고 배포합니다. 푸시를 사용하려면 배포 전에 `pnpm exec web-push generate-vapid-keys`로 VAPID 키 쌍을 한 번 생성해 세 변수를 함께 설정하세요. 키 원문은 개인 터미널에서만 다루고, 키를 교체하면 기존 구독에 재등록이 필요할 수 있습니다. 공개 키를 바꾸면 앱도 다시 빌드·배포하세요.
3. PC의 `.env.local`에 배포한 HTTPS 주소와 정확한 호스트명을 설정합니다. 예를 들어 주소가 `https://briefing.example.com`이면 `DIGEST_ALLOWED_HOST`는 `briefing.example.com`입니다. 예제 주소가 아닌 본인 서비스 주소를 쓰세요. 게시 명령에는 `http://localhost`를 사용할 수 없습니다.
4. 같은 날의 로컬 수집 결과가 준비되어 있다면 다음 명령으로 **본인 서버에 실제 게시**합니다. 날짜가 바뀌었다면 3단계를 한 번 실행해 그날 결과를 만드세요.

   ```powershell
   node briefing-worker/cli.mjs publish
   ```

5. 반환된 게시 건수와 `briefing-worker/data/YYYY-MM-DD.receipt.json`의 `components`를 확인합니다. 영수증은 서버에서 날짜·건수·내용 해시를 다시 확인한 결과입니다. `partial`이면 뉴스와 자동차 중 어느 목록이 검증됐는지 확인하세요. 마지막으로 웹에서 날짜와 기사 원문 링크를 확인합니다. **이 게시 명령은 알림을 보내지 않습니다.**

| 환경 변수 | 설정 위치 | 내용 |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | 웹 서버, 로컬 웹 개발 시 PC | 본인 Supabase 프로젝트 URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 웹 서버, 로컬 웹 개발 시 PC | 본인 Supabase publishable key. `service_role`이나 secret key 사용 금지 |
| `INGEST_TOKEN` | PC 워커 + 웹 서버 | 같은 게시 토큰 원문. Supabase에는 해시만 등록 |
| `DIGEST_API_URL` / `DIGEST_ALLOWED_HOST` | PC 워커 | 본인 브리핑 HTTPS 주소 / 허용할 정확한 호스트명 |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | 웹 서버, 푸시 사용 시 | VAPID 공개 키 |
| `VAPID_PRIVATE_KEY` | 웹 서버, 푸시 사용 시 | 같은 쌍의 VAPID 개인 키 |
| `VAPID_SUBJECT` | 웹 서버, 푸시 사용 시 | 발송자 연락처 `mailto:` 주소 또는 본인 HTTPS 주소 |
| `NAVER_MAP_CLIENT_ID` / `OPINET_API_KEY` | 웹 서버, 선택 | 네이버 지도 표시 / 오피넷 유가 조회 |

`NEXT_PUBLIC_` 값은 브라우저에서 볼 수 있습니다. 비밀값에는 이 접두사를 붙이지 말고, 호스팅 서비스의 비밀값 설정과 Git에서 제외된 `.env.local`만 사용하세요.

### 6. Windows 예약 실행 및 폰 알림 (선택)

수동 수집과 게시가 확인된 뒤에만 진행하세요. Windows 예약 작업은 PATH의 프로그램이 아니라 아래 **두 경로**를 직접 사용합니다. 각 프로그램의 공식 Windows x64 ZIP을 준비해 폴더 구조를 맞춥니다.

| 다운로드 | ZIP을 푼 뒤 확인할 경로 |
| --- | --- |
| [Node.js 24 다운로드 목록](https://nodejs.org/dist/latest-v24.x/)에서 `node-v24.*-win-x64.zip` | `runtime/node/node.exe` |
| [PowerShell 7 Windows x64 ZIP](https://learn.microsoft.com/en-us/powershell/scripting/install/installing-powershell-on-windows#installing-the-zip-package) | `runtime/powershell/pwsh.exe` |

PowerShell은 `pwsh.exe`만 복사하지 말고 함께 제공된 DLL과 나머지 파일을 같은 폴더에 보관하세요. 이 `runtime/`은 2단계의 `briefing-worker/runtime/`과 다른 폴더입니다. PC의 시간대가 `Korea Standard Time`인지 확인하고, 저장소 루트에서 다음 명령을 실행합니다.

```powershell
Get-TimeZone
& '.\runtime\node\node.exe' --version
& '.\runtime\powershell\pwsh.exe' -NoProfile -File '.\briefing-worker\register-tasks.ps1' -Enable
Get-ScheduledTask -TaskName 'DailyBriefing-Prepare','DailyBriefing-Notify','DailyBriefing-Recover' |
  Select-Object TaskName, State
```

`-Enable`은 작업을 실제로 켭니다. 등록만 하고 비활성 상태로 두려면 옵션을 빼세요. 같은 이름의 다른 예약 작업이 있다는 오류가 나면 덮어쓰지 말고 기존 작업 소유를 확인하세요.

- **05:50** 수집·분류·게시 준비, **07:00** 알림, **07:15부터 정오 전까지** 15분 간격으로 보완합니다(한국시간). 작업별 시간과 하루 모델 처리 예산이 제한되므로 80건이 항상 채워지지는 않습니다.
- 예약 시각에 PC가 켜져 있고 사용자 로그인이 유지되며 인터넷에 연결되어 있어야 합니다. 등록 후 Windows 작업 스케줄러의 최근 실행 결과와 `briefing-worker/data/launcher-logs/`를 확인하세요.
- 알림을 사용할 기기에서는 배포 사이트를 홈 화면에 추가하고 앱에서 알림을 허용하세요. iPhone/iPad는 지원되는 Safari에서 홈 화면에 추가한 뒤 설치된 앱 안에서 권한을 켭니다. 정상 접수 기록과 실제 기기 화면 표시는 별개입니다.
- 알림 없이 05:50 수집·게시만 자동화하려면 `-Enable` 없이 등록한 뒤 `Enable-ScheduledTask -TaskName 'DailyBriefing-Prepare'`만 실행하세요. `Notify`와 `Recover`는 끈 상태로 둡니다. 보완 작업도 알림을 재시도하기 때문에 알림 작업만 끄면 충분하지 않습니다. 이 구성에는 07:15 이후 자동 보완이 없으며, 게시 자체는 VAPID 없이 사용할 수 있습니다.

## 문제 해결 및 테스트

| 증상 | 확인할 것 |
| --- | --- |
| `RUNTIME_CHECKSUM_MISMATCH` 또는 런타임 파일 없음 | GGUF 리비전, ZIP 종류, 파일 배치, 함께 풀린 DLL을 다시 확인합니다. 검증을 끄거나 해시를 임의로 수정하지 마세요. |
| `MODEL_START_UNAVAILABLE` 또는 모델 점검 실패 | Vulkan 드라이버와 사용 가능한 메모리, `llama-server.exe` 경로를 확인합니다. 워커가 좁은 규칙으로 일부 결과를 보존할 수 있습니다. |
| `UNSAFE_PUBLICATION_ENDPOINT`, `MISSING_INGEST_TOKEN` | PC의 HTTPS 주소·허용 호스트가 일치하는지, `.env.local`의 토큰 이름과 값이 맞는지 확인합니다. |
| `READBACK_HTTP_401`, `READBACK_HTTP_502` 또는 게시 확인 불일치 | 토큰 원문의 SHA-256이 Supabase 값과 같은지, 마이그레이션이 순서대로 모두 적용됐는지, 게시 날짜·내용이 일치하는지 확인합니다. |
| 웹만 열리고 목록이 비어 있음 | 아직 첫 게시 전인지, Supabase 프로젝트 URL·publishable key·읽기 권한이 맞는지 확인합니다. |

```powershell
pnpm test
pnpm build
node --test briefing-worker/*.test.mjs briefing-worker/worker.node.mjs
```

전체 워커 테스트 중 Windows 실행기 테스트는 6단계의 `runtime/powershell/pwsh.exe`가 필요하지만, 예약 작업 등록이나 실제 기기 푸시는 하지 않습니다. 수집·게시·복구 방식의 세부 사항은 [워커 안내](briefing-worker/README.md)를 참고하세요.

## 개인정보와 보안

- 운영 주소를 아는 사람이 로그인 없이 열 수 있는 구성이라면, `noindex`와 `robots.txt`는 검색 노출을 줄이는 설정일 뿐 **접근 제어가 아닙니다**. 민감한 정보는 게시하지 마세요.
- Supabase의 RLS와 명시적 권한 설정을 검토하고, 게시 토큰·푸시 구독 정보가 공개 읽기 대상이 되지 않도록 하세요.
- 위치 정보는 주변 정보 조회에 사용될 수 있습니다. 기기 권한과 외부 서비스로 전송되는 정보 및 각 서비스 정책을 확인하세요.
- 원문 링크는 각 언론사 사이트로 연결됩니다. 수집·표시·재배포 시 해당 출처의 이용 조건과 저작권을 확인해야 합니다.

## 라이선스

이 프로젝트의 코드는 [MIT 라이선스](LICENSE)로 공개합니다. 사용·수정·재배포 시 라이선스와 저작권 고지를 유지하세요.

- 동봉된 Wanted Sans는 [SIL Open Font License 1.1](public/fonts/OFL.txt)을 따릅니다.
- 별도로 내려받는 [gpt-oss-20b 모델](https://huggingface.co/openai/gpt-oss-20b)과 [llama.cpp 실행기](https://github.com/ggml-org/llama.cpp/tree/b11669)는 각각 배포처의 라이선스와 고지를 따릅니다. 이 저장소의 MIT 라이선스는 모델 파일, 글꼴, 외부 기사 또는 타사 서비스에 적용되지 않습니다.
