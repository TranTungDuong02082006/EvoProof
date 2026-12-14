# EvoProof · Review bản tích hợp

**Ngày kiểm** 14/12/2026 · **Local main** `7e8a39d592bcb76bd1e0f61da47d044c870a0f84` · **Baseline GitHub** `81f8b47`

[Kế hoạch triển khai](implementation-plan.md) · [Đặc tả sản phẩm](product.md)

## Merge và provenance

| Ref GitHub lúc kiểm | Commit | Tích hợp |
| --- | --- | --- |
| `origin/main`, `origin/fix-main` | `81f8b47` | Hai ref có cùng tip, đều là ancestor của main. |
| `origin/ai-backend` | `baf56b0` | Fast-forward, nhận Forge 2.1.0 từ `40c4819`, catalog billing và log verifier theo run ID. |
| `origin/frontend` | `ef8dbf3` | Merge `bab64a2`. Mã Passport, history và evolution đã nằm trong bản Forge của ai-backend. Merge thêm quy ước repo thuộc frontend. |
| `origin/deploy-server` | `021e262` | Merge `174ea21`, nhận 22 file ops, workflow và lịch sử kiểm thử. |
| `origin/database` | `b547619` | Merge `7e8a39d`. Cả 127 file do nhánh thêm được giữ nguyên Git blob và file mode dưới `database/`. |

Các tip trên đều được xác minh bằng kiểm tra ancestry. Main cục bộ thêm 26 commit so với GitHub. Cách đặt `database/` bảo toàn lockfile, paths tương đối và oracle đã pin của nhánh database. Bản Forge/runner giữ bộ catalog và lockfile tương ứng ở root. Kiểm `git diff --exit-code baf56b0 HEAD -- src backend frontend fixtures package.json package-lock.json manifest.yml` xác nhận nội dung runtime khớp commit backend đã có. Khi cập nhật database sau mốc này, thay đổi thực hiện dưới `database/` trên cây đã tích hợp để tránh tạo lại hai bộ file cùng đường dẫn.

Bản làm việc gốc vẫn ở `ai-backend` SHA `36d979d`. Trạng thái file (gồm untracked) và checksum của tracked diff được đối chiếu trước/sau. Bản thử nghiệm payment-evolution, Postgres adapter và nghiên cứu chưa commit trong bản đó có giá trị tham khảo riêng. Merge này chỉ đưa các commit của nhánh vào local main.

## Kiến trúc và luồng thật hiện tại

| Thành phần | Cơ chế đã có | Giới hạn quan sát được |
| --- | --- | --- |
| Jira và Rovo MCP | Forge manifest khai Jira issue panel, resolver, ba action Rovo và consumer. Resolver dùng Jira `asUser`, lấy installation, kiểm quyền lead (`ADMINISTER_PROJECTS`) và reviewer (`EDIT_ISSUES`). Jira giữ nguồn và Forge KVS giữ dữ liệu review. [Manifest](../../manifest.yml) · [Forge entry](../../src/index.js#L27) | Jira history gọi lại nguồn cho mỗi run trong một trang. Actions gọi service chung, request MCP hiện chấp nhận base/candidate hash trong catalog, chưa bind PR live. |
| Contract và điều phối | Hash source và pack tạo version. Immutable record theo scope trước khi enqueue. Có request idempotency, retry và giới hạn thời gian 150 giây. Staleness đối chiếu Jira source và contract đang active. [Assurance](../../src/assurance.js#L62) | Section criteria lấy từ hằng số. Recorder review ghi đè decision theo run. Điều kiện obsolete chưa xét head GitHub hoặc lần review đồng thời. |
| Remote | Node HTTP, Forge Invocation Token và tenant binding, API submit/result, đĩa bền cục bộ và hàng đợi trong một process. [Server](../../backend/server.js#L27) · [Jobs](../../backend/jobs.js#L77) | Chỉ nhận catalog billing. File job là nguồn dữ liệu đang chạy. PostgreSQL, lease fencing và publication package có mã/test riêng, chưa được runtime gọi. |
| Verifier | Node test suite, probe retry độc lập, kiểm mutant, rule boundary, hai trial chuẩn bị trước cho second provider. Sandbox Linux dùng Docker/gVisor, pinned image, không network, chỉ đọc, giới hạn tài nguyên. Local verifier có đường native cho fixture tin cậy. [Verifier](../../backend/verify.js#L60) · [Sandbox](../../backend/sandbox.js#L9) | Sáu snapshot là hash nội dung của file fixture. Cấu hình test lỗi và protocol hiện chưa mang input scenario do Jira chọn. Cần kiểm cách ly với candidate source thật trước khi mở phạm vi. |
| Frontend | Custom UI React/TypeScript chạy qua Forge Bridge. Có mock DEV riêng, issue contract, chọn revision, polling, Passport, history và evolution. So sánh theo scope và kiểm một số trường identity. [Bridge](../../frontend/src/client.ts#L7) · [Passport](../../frontend/src/workspace.tsx#L175) | Tự suy approve từ các check trong run đang chọn. Thành phần so sánh tương lai là tab/report riêng. UX còn đòi reviewer tự nối lý do với lựa chọn của họ. |
| Database và dataset | TypeScript, Zod, canonical digests, immutable receipts, PostgreSQL RLS, claim/lease, fencing, migrations. Bộ billing pinned Git và oracle riêng, script nghiên cứu Python tách train/demo/held-out và loại trùng cross-split. [Evidence schema](../../database/packages/persistence/src/evidence.ts#L27) · [DB migrations](../../database/packages/persistence/migrations/postgres) · [Dataset protocol](../../database/research/protocol/freeze.md) | Dataset DB và fixture Forge là hai cây khác nhau. Bộ nghiên cứu gồm dữ liệu thử tổng hợp, quy trình và artifact, cần thêm pilot có người thật theo scope mới. |
| Vận hành | Caddy HTTPS, systemd, Docker/runsc preflight, scripts, env examples, workflow shell/ShellCheck và báo cáo xung đột. [Runbook](../ops/environments.md) · [CI](../../.github/workflows/ops.yml) | CI root chưa có gate cho backend/browser/database và Forge lint. Lịch sử test hosted không xác nhận runner hiện hoạt động hoặc ngân sách hiện tài trợ. |

## Phát hiện theo ưu tiên

| Mức | Nhận định đã xác minh | Tác động và gói xử lý |
| --- | --- | --- |
| P0 | Jira chưa quyết định phép thử. Trong audit trên merged main, cùng base/candidate, hai trial và verifier thật, lần lượt sửa backlog thành “đổi provider trước retry”, “giữ provider” và “lưu hóa đơn 90 ngày”. Cả ba version khác nhau. Tiêu chí, danh sách trường gửi runner và outcome của mỗi trial giống nhau. `createConsumer` gửi version, chưa gửi kịch bản. [Tạo contract](../../src/assurance.js#L62) · [Remote request](../../src/assurance.js#L238) | G1. Mỗi run phải cho thấy trường Jira nào đã dùng và dẫn đến input nào. Unsupported cần abstain. |
| P0 | Snapshot SHA là SHA-256 của JSON chứa 4 file fixture, không có lời gọi đọc PR/head trong luồng request hiện hành. `isStale` chỉ theo Jira và active contract. [Catalog](../../backend/catalog.js#L16) · [Staleness](../../src/assurance.js#L146) | G2. Resolve repo/PR/head phía server, chạy bytes gắn SHA, kiểm lại khi ghi quyết định và giữ lịch sử cũ. |
| P0 | `matchesReport` kiểm mảng check có phần tử, enum trạng thái và một số trường scope, chưa kiểm đủ tập required IDs, duplicate, rule binding hay pack/image digest. `review` xét tất cả check có mặt. Đây là khoảng trống validation quan sát từ mã nguồn, chưa phải sự cố production. Database có bất biến mạnh hơn để dùng lại. [Validator](../../src/assurance.js#L219) · [Decision](../../src/assurance.js#L196) · [Database evidence](../../database/packages/persistence/src/evidence.ts#L49) | G2. Fail closed khi check thiếu hoặc không khớp và dùng cùng một semantics giữa UI và server. |
| P0 | Bằng chứng chạy hosted từ ngày 11/12 là dev-site với admin và runner cũ. D1 trong biên bản bị chặn ở consent khi app còn hạn chế chủ sở hữu. Chưa có trace trong nhánh deploy-server cho denied ở cấp Jira app sau khi cài từ site mới. Lint hiện cảnh báo `app.rovo`. [Biên bản OPS-1](../ops/evidence/ops-1.md) · [Forge module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/) | G0/G5. Cài độc lập, phân biệt lỗi consent với permission của sản phẩm. Hoàn tất metadata trước hạn 05/01/2027. |
| P1 | UI hiện hỗ trợ từng báo cáo, chưa có một verdict thống nhất giữa assessment và future evidence. Audit Chrome của prototype payment cục bộ xác nhận lỗi UX cụ thể trong bản thử: `stable-key` bị backend từ chối vì future check fail, UI vẫn hiện “All required checks passed” và nút approve còn hiện. Root merged main chưa chứa prototype đó; mã hiện tại cũng tính `canApprove` từ check của assessment được chọn. [UI rule](../../frontend/src/assurance.ts#L9) · [Reviewer](../../frontend/src/reviewer.tsx#L22) | G3. Đặt verdict gắn cùng run lên đầu Passport, và dùng chính trạng thái server để disable thao tác. Thêm test UI/API khi current pass và future fail. |
| P1 | Một phần tuổi thọ release dựa trên đĩa cục bộ và thao tác ops. PostgreSQL đã có lifecycle test nhưng adapter tích hợp runtime vẫn còn ngoài baseline. Các bằng chứng CI từng nhánh chưa dùng chung cơ chế release. [Remote entrypoint](../../backend/server.js#L56) · [Ops environment](../ops/environments.md) | G0/G4. Gate theo workspace, thử restart/timeouts và chốt runway. Đưa PostgreSQL vào runtime khi cần nhiều worker hoặc khi đường đơn không đạt nghiệm thu. |

## Bằng chứng khả năng và cạnh tranh

- **Committed billing.** Demo local có snapshot `weak` xanh suite nhưng mutant vẫn sống và vi phạm boundary. `fixed` pass. `alternate` cho lỗi hành vi xác nhận được. Hai trial second-provider đều pass acceptance nhưng direct trial fail import boundary. Đây là bằng chứng độc lập tốt cho việc verifier chạy thật trên fixture.
- **Prototype payment trong bản làm việc gốc.** Audit Chrome đã thấy `stable-key` capture hai lần và receipt đổi khi switch, `saved-operation` capture một và giữ receipt, ghi được quyết định cho revision thứ hai. Audit A/B/C cùng bản cũng cho thấy routing switch vẫn được dùng khi thay Jira bằng yêu cầu invoice. Vì prototype còn chưa commit, những kết quả này chỉ định hướng G1/G3.
- **Số đo có đối chứng.** Báo cáo payment 08/12 của bản làm việc gốc ghi 2/3 quyết định đúng với current-only CI, 3/3 với CI có cùng future probe và 3/3 với EvoProof. CI current-only duyệt sai 1/2 candidate unsafe, hai điều kiện có probe là 0/2. Số mẫu này bảo vệ giả thuyết về giá trị của probe, chưa cho thấy EvoProof có độ chính xác cao hơn CI cùng phép kiểm. Pilot cần đo chi phí lấy tín hiệu từ Jira và thời gian reviewer sử dụng đúng bằng chứng.
- **Sản phẩm tham chiếu.** Atlassian Code Reviewer (trước đây Rovo Dev code review) và Qodo đã đưa acceptance criteria từ Jira vào review. CodeRabbit Verify sinh và chạy test từ PR, có chứng cứ thực thi. Xray liên kết requirement, test run và defect. Phần cần chứng minh của EvoProof là một yêu cầu backlog được lead duyệt có thể điều khiển phép thử xác định trên đúng commit, thay đổi quyết định ngay trong luồng Jira, và được kiểm lại sau push. Các sản phẩm này mới được đối chiếu theo tài liệu công khai, chưa qua benchmark đối đầu do team chạy. [Atlassian Code Reviewer](https://support.atlassian.com/rovo/docs/check-acceptance-criteria-in-a-code-review/) · [Qodo Jira integration](https://marketplace.atlassian.com/apps/1216983925/qodo-ai-code-review-integration-with-jira) · [CodeRabbit Verify](https://www.coderabbit.ai/verify) · [Xray traceability](https://docs.getxray.app/space/XRAYCLOUD/1027735560/Reporting%2Band%2BTracking%2BDefects)
- **Điểm 58/100.** Đây là chấm mô phỏng của review trước trên bản thử local, không phải kết quả chấm chính thức hoặc điểm tự động tăng sau merge. Giữ đánh giá định tính về chênh lệch kỹ thuật, UX và tác động. Đo lại bằng chứng sau khi G2, G3, G4 và G5 đạt. [Thể lệ Codegeist](https://codegeist2026.devpost.com/rules)

## Lượt xác minh bản merge

| Thư mục | Lệnh | Kết quả |
| --- | --- | --- |
| Root | `npm test` với Node 24.23.0 và 26.5.0 | 14/14 ở mỗi phiên bản, gồm HTTP round trip, stale/idempotency, token, bounds và log lỗi. |
| Root | `npm run verify:demo` | Exit 0. Chạy bộ billing thực thi với local process. |
| `frontend/` | `npm run build` với Node 26.5.0 | Exit 0. Có cảnh báo bundler bỏ directive `use client` trong thư viện UI. |
| `frontend/` | `EVO_BROWSER_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' npm run test:ui -- --config=.evoproof/playwright.audit.config.ts --reporter=line` với Node 24.23.0 | 17/17 qua Chrome với Vite 5187 và mock DEV. Config tạm chỉ đổi cổng, đường artifact và dùng server Vite có sẵn. Lượt chạy đầu trên Node 26 in pass từng ca nhưng treo teardown, lượt Node 24 thoát 0. Tự tái lập bằng `npm run test:ui` với Chrome/Playwright và cổng 5173 trống. |
| `database/` | `npm test`, `npm run typecheck` | 38/38 trên 12 file gồm PostgreSQL nhúng. Typecheck exit 0. |
| `database/` | `npm run fixture:verify -- alternate` | Exit 0 vào đúng case. Key `judge-retry`, amount 49, 2 entries, receipt khác và candidate suite fail như oracle. |
| `database/` | `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s research/tests` | 33/33 pass. |
| Root | `find ops/scripts -type f -name '*.sh' -exec bash -n '{}' \;` | Scripts qua syntax check. |
| Root | `FORGE_DISABLE_ANALYTICS=1 EVO_REMOTE_URL=https://evoproof-runner-753d.malaysiawest.cloudapp.azure.com forge lint -e production` với CLI 16.0.0 và Node 24 | Exit 0, 0 error, 1 warning thiếu `app.rovo`, 0 approval. Lượt thử trước với `https://runner.example.com` trả thêm approval major upgrade do egress. Lint dùng URL theo runbook để xác minh manifest, chưa kiểm tình trạng runner tại URL đó. |
| Root | `git diff --check` và kiểm Git object ID | Không có lỗi diff. 127/127 file database khớp blob/mode nguồn. |

Lượt local không dùng hạ tầng Azure hoặc deploy Forge. Các điều kiện cloud cần nghiệm thu độc lập gồm distro link, fresh install, đúng reviewer, Rovo OAuth, GitHub check, gVisor trên runner release và thời gian phục vụ trong kỳ chấm. Có thể xem thử UI mock tại `http://127.0.0.1:5187/?mock=1` khi Vite đang chạy.
