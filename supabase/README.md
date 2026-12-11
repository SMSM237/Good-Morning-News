# Supabase 설정

아래 절차는 **본인이 만든 새 Supabase 프로젝트** 기준입니다. 기존 운영 프로젝트나 다른 앱의 데이터베이스에 마이그레이션을 덧씌우지 마세요.

1. [Supabase 대시보드](https://supabase.com/dashboard)에 새 프로젝트를 만듭니다.
2. SQL Editor에서 [migrations](migrations/) 폴더의 SQL 파일을 **파일명 오름차순으로 하나씩** 검토하고 실행합니다. 중간에 실패하면 다음 파일로 건너뛰지 말고 실패 원인을 먼저 해결하세요. 특히 후반의 마이그레이션은 앞선 함수 정의가 존재해야 합니다.
3. [Connect 또는 API Keys 설정](https://supabase.com/docs/guides/getting-started/api-keys)에서 프로젝트 URL과 publishable key를 찾아 복사합니다. 각각 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`에 사용합니다. `service_role`이나 secret key를 사용하지 마세요.

## 게시 토큰 등록

신뢰할 수 있는 본인 PC의 터미널에서 새 무작위 토큰과 해시를 한 쌍 생성합니다. 이 명령은 외부에 전송하지 않습니다. **원문은 비밀값이므로 화면을 공유하거나 출력 결과를 커밋하지 마세요.**

```powershell
node -e "const c = require('node:crypto'); const t = c.randomBytes(32).toString('hex'); console.log('INGEST_TOKEN=' + t); console.log('SHA256=' + c.createHash('sha256').update(t).digest('hex'));"
```

- `INGEST_TOKEN=` 뒤의 원문은 **PC의 `.env.local`과 웹 호스팅 서버의 비밀 환경 변수**에 동일하게 설정합니다.
- `SHA256=` 뒤의 **64자리 해시**만 본인 Supabase의 SQL Editor에서 아래 자리표시자 대신 붙여 넣어 등록합니다. 토큰 원문은 SQL에 붙여 넣지 마세요.

```sql
insert into private.app_secrets (name, secret_hash)
values ('ingest_token', 'REPLACE_WITH_GENERATED_SHA256');
```

이 명령은 최초 등록용입니다. 토큰을 교체하려는 경우는 별도 작업이며, PC·웹 서버·해시를 함께 바꿔야 합니다.

## 데이터 접근 범위

Data API는 앱의 `public` 스키마에 사용합니다. 마이그레이션은 `digests`, `articles`, `latest_feeds`에 게시 콘텐츠 읽기 권한을 명시하고, 게시·푸시 처리 함수는 별도 토큰 검증을 합니다. `private` 스키마를 Data API에 노출하거나, 문제 해결을 위해 RLS를 끄거나 전체 쓰기 권한을 부여하지 마세요. [Supabase의 명시적 Data API 권한 변경 안내](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically)를 참고하세요.

[메인 README의 웹 배포 및 첫 게시](../README.md#5-웹-배포와-첫-게시)로 돌아가세요.
