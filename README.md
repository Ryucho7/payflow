# PayFlow

**친구에게 보낸 5천 포인트는 어디에 기록될까요?**

[체험판](https://ryucho7.github.io/payflow/) · [12단계 학습 가이드](https://ryucho7.github.io/payflow/guide.html) · [포트폴리오](https://ryucho7.github.io/#more)

공개판은 같은 탭에서만 원장을 유지합니다. 로컬은 PostgreSQL 트랜잭션으로 동시 쓰기를 처리합니다. 실제 금융 계좌·현금·카드·다른 사용자에게 연결하지 않습니다.

## 실행과 검증

Java 21, Docker Desktop의 Linux 컨테이너, Node.js 24, Python 3.12를 사용했습니다. 저장소 루트에서 PowerShell로 실행합니다.

```powershell
# 처음 시작할 때 한 번만 설정합니다. 실행 중에는 같은 셸과 값을 유지하세요.
$env:LAB_SECRET = [guid]::NewGuid().ToString("N")
.\gradlew.bat test bootJar
docker compose up -d --build
docker compose logs --tail 12 app
# 서버 기동을 확인한 뒤 합성 요청을 검증합니다.
python tests/check.py
Set-Location ui
npm.cmd ci --ignore-scripts
npm.cmd run dev
```

http://localhost:5212 에서 로컬 연결 모드를 확인하세요. 전용 API 주소는 127.0.0.1:18412 입니다. 공개판은 이 주소를 호출하지 않습니다. 별도 탭에서 같은 체험을 시작하면 독립된 공간이 생깁니다. 로컬 API는 실습 전용이며 공용망에 열지 마세요.

종료하려면 Vite를 Ctrl+C로 멈추고 저장소 루트로 돌아와 같은 셸에서 **docker compose stop**을 실행하세요. DB는 임시 저장소라 컨테이너를 중지하면 거래와 문서 색인 등 실습 기록이 사라질 수 있습니다.

## 원장 검증

30,000 P 충전 → 4,500 P 결제 → 1,000 P 부분 환불 → 5,000 P 송금이면 잔액은 21,500 P입니다. 입금과 출금 합은 0입니다. 날짜는 한국시간이며 타인에게 실제로 포인트를 보낼 수 없습니다.

- QR은 브라우저가 자체 생성한 합성 카페 코드를 해석해 금액을 확인합니다. 실제 결제용 서명이나 PG 연동은 없습니다.
- 실무 금융 보안, 본인 인증, 계좌 검증, 금융정보 암호화는 구현 범위 밖입니다. 빈도 규칙은 실습용입니다.
- 응답이 불확실할 때는 최근 내역을 조회하고 기존 요청 번호를 대조합니다. 임의로 새 요청을 자동 발행하지 않습니다.

## 소스 읽는 순서

먼저 [실습 가이드](docs/실습_가이드.html)를 브라우저에서 열고 [화면](ui/main.tsx), [요청과 응답](ui/shared.tsx), [서버](src/main/java/io/github/ryucho7/payflow), [통합 검증](tests/check.py) 순으로 살펴보세요. 각 단계의 파일명은 설명 시점의 커밋과 줄 번호에 연결됩니다. GitHub Actions는 Java 테스트와 프런트엔드 빌드가 성공하면 GitHub Pages에 정적 파일만 배포합니다.
