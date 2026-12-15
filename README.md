<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/140deb08-45a5-469f-90a8-54e089d335ba

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## 나이스에서 바로 가져오기 (크롬 확장 프로그램)

임용발령(전체) 엑셀 파일을 내려받아 올리는 대신, 로그인된 나이스 화면에서 기록을 바로 가져올 수 있습니다.

1. [`extension`](extension/) 폴더를 크롬에 설치합니다. ([설치 방법](extension/README.md))
2. 분석기에서 **「나이스에서 가져오기」**를 누릅니다.
   - 나이스에 로그인되어 있고 임용발령 조회 결과가 화면에 있으면 **즉시** 가져와 분석합니다.
   - 로그인이 안 되어 있으면 나이스 창이 열립니다. 인증서로 로그인한 뒤 임용발령 조회 화면을 열면 **자동으로** 가져옵니다.

확장 프로그램이 없으면 기존처럼 엑셀 파일로 불러올 수 있습니다.
