# EvoProof · Kế hoạch triển khai

**Baseline** `7e8a39d` · **Trạng thái** Có thể bắt đầu bước offline. Quyền repo thử, cài trên site mới và runner là rủi ro cần giải quyết cùng ngày đầu.

[Đặc tả sản phẩm](product.md) · [Review bản hiện tại](baseline-review.md) · [Phân công đội hiện có](../../mvp-task-contracts.md)

## Thứ tự làm việc

Dương tích hợp theo các lát hoạt động được trên `main`. dk0z làm Passport, Long Ha giữ oracle và đo lường, Mingpham kiểm cài và vận hành. Mỗi lát kết thúc bằng một artifact có thể chạy lại. Khi cần cập nhật UI/MCP/runner cùng lúc, giữ một mẫu I/O V2 và shared acceptance trong cùng thay đổi, kế thừa đường đọc V1 để reviewer vẫn mở lịch sử cũ.

```mermaid
flowchart LR
  G0["G0 · Baseline, quyền, cài đặt"] --> G1["G1 · Jira A/B/C"]
  G1 --> G2["G2 · PR H1 → H2"]
  G2 --> G3["G3 · Passport và MCP"]
  G3 --> G4["G4 · Pilot và hardening"]
  G4 --> G5["G5 · Phát hành trên site mới"]
  G0 --> P["Chuẩn bị repo, oracle và reviewer"]
  P --> G4
  G0 --> R["Smoke Forge Sharing, runner và tài khoản"]
  R --> G5
```

## Gói công việc

| Gói | Hạn mục tiêu (ICT) | Phụ trách → nghiệm thu | Thay đổi và bằng chứng bàn giao |
| --- | --- | --- | --- |
| G0-A · Baseline và CI | 14/12 | Dương/Mingpham → Long Ha | Dùng Node 24 và lockfile riêng. Thêm gate root backend, frontend build/browser, database test/typecheck, ops và Forge lint. Ghi tên package, lệnh, phiên bản và SHA. Thêm `app.rovo` theo manifest chính thức trước khi deploy bản release. |
| G0-B · Quyền và môi trường | 14–15/12 | Mingpham → dk0z | Chốt repo lab được phép chạy, publisher/reader GitHub credentials và Forge production Sharing. Bố trí tài khoản owner, admin site ngoài team, reviewer thường và denied. Xác nhận HTTPS Remote, quota và ngân sách trước khi kích hoạt compute. |
| G0-C · Oracle và pilot | 14–15/12 | Long Ha → Dương/dk0z | Viết PR H1 và H2 hoặc kiểm repo đã có. Chốt ledger oracle trên repo mẫu và holdout, nguồn Jira A/B/C, manifest, randomization và cách chấm. Tách ca trình diễn khỏi ca pilot. |
| G1 · Contract và probe từ Jira | 15–16/12 | Dương → Long Ha | Thêm parse ADF theo DSL, dữ liệu canonical, preview/approve, source/case digest. Nối mã runner `verify.js` với kịch bản, gom cùng baseline/thử tương lai. Test G1 qua Forge adapter/consumer → Remote verifier thật với fixture local. |
| G2 · Exact PR head và integrity | 16–17/12 | Dương → Long Ha/Mingpham | Thêm GitHub adapter đọc repo ID/base/head, validate bytes của source trước sandbox. Nối run/attempt/scope V2, hợp nhất xử lý kết quả và quyết định theo verdict. Dựng H1/H2 trên cùng PR thật, check H1 stale và H2 pass B. Thử kết quả thiếu, mismatch, timeout, head đổi sát lúc review, submit song song và restart. |
| G3-A · Passport | 16–18/12 | dk0z → Dương/Long Ha | Dùng mẫu V2 chốt ở G1. Dòng đầu có verdict, phản ví dụ và hành động. Hiện head và nguồn Jira, check hiện tại/backlog, retry H2 và deep link tới evidence. Bỏ logic tự đoán khả năng approve ở UI. Thêm browser test trên API thật và retain V1 history. |
| G3-B · MCP và PR | 17–18/12 | Dương/Mingpham → dk0z | UI và ba MCP tool dùng cùng service. Bổ sung binding và stale response. GitHub Check Run chỉ ghi trên SHA đã xác minh, idempotent, dữ liệu công khai được phép. Người dùng external MCP chạy với OAuth riêng. |
| G4 · Pilot, phép thử lỗi và vận hành | 18–20/12 | Long Ha/dk0z/Mingpham → Dương | So CI cùng probe, thu thời gian thao tác và quyết định, giữ log lỗi có run/attempt và báo p50/p95. Thử tài khoản Jira không quyền, hardening runner với candidate thật, timeout, tiến trình chết và recovery. Lưu raw artifacts đã bỏ dữ liệu nhạy cảm. |
| G5 · Release độc lập | Trước 03:00 21/12 | Mingpham/Dương → reviewer ngoài team | Gắn runner version/app version/repo SHA, xác nhận cài link production và chạy H1/H2 từ site mới. Đóng băng artifact, danh mục lỗi chủ động hướng xử lý, hướng dẫn tiếng Anh, hồ sơ Devpost. Hai ngày cuối dành cho xử lý sự cố và nộp. |

Ngày ở trên là mốc giao việc theo phụ thuộc, chưa phải xác nhận lịch của từng thành viên. Hạn chính thức **03:00 ngày 23/12 ICT**. G5 cần giữ app và runner dùng được đến cuối kỳ chấm. [Codegeist 2026 Rules](https://codegeist2026.devpost.com/rules)

## Trình tự thay đổi mã

1. **Contract có thể thực thi.** Bắt đầu ở `src/assurance.js` và `src/index.js`. Dùng một bộ ví dụ `keep`, `switch`, unsupported và đổi source. Trả preview loại scenario, canonical inputs, link nguồn và lỗi parse. Kiểm nguồn ở thời điểm approve và request, lưu snapshot và xử lý race theo compare-and-set hoặc transaction khả dụng.
2. **Hành vi trên source thật.** Tách adapter lấy GitHub PR metadata và materialize source khỏi sandbox. Ở `backend/jobs.js`, phân biệt nguồn `catalog` và `github_pr`, kiểm body/scope canonical và idempotency. Runner `backend/verify.js` chạy cùng probe ở H1/H2. Dùng nhãn `baseline` và `future` trong evidence để biết chính xác check nào ảnh hưởng verdict. Lấy failure witness từ ledger, giữ seed/inputs để tái lập.
3. **Verdict và quyết định.** Áp dụng bất biến từ `database/packages/persistence/src/evidence.ts` và `scope.ts` vào đường kết quả runtime với một verifier schema. Ưu tiên đưa thành phần schema dùng được vào luồng build Forge, có test parity. Trên `review`, kiểm quyền role, kiểm lại head/contract và ghi receipt mới cho mỗi quyết định có chủ đích, retry trả về receipt cũ. Scope mismatch bị từ chối trước lưu terminal. Gắn head, contract version và lý do trong mọi log đã redaction.
4. **Passport và MCP.** `frontend/src/client.ts`, `assurance.ts`, `workspace.tsx`, `reviewer.tsx` tiêu thụ verdict server. UI có code lỗi stale, unavailable, denied và status job riêng. `manifest.yml` giữ ba tool, thêm đầu vào cho binding PR theo cơ chế tương thích, hiển thị hai nguồn revision riêng. Contract và conclusion vẫn query được theo run ID.
5. **Đường chạy release.** `ops/` giữ nguyên isolation và fail-fast, thêm readiness kiểm pack/image/store, sample replay và SLO. CI Linux chạy root/DB/browser, Forge bundle dùng Node 24. Giữ deploy và secrets theo runbook hiện tại, có xác thực giữa Forge–Remote và rate limit cho job/source API. Không đưa `database/` thành dependency runtime nếu chưa có thay đổi adapter đã được test.

## Cổng quyết định và đối chứng

| Cổng | Minh chứng bắt buộc | Nếu chưa đạt |
| --- | --- | --- |
| G0 | Commit baseline, kết quả local/CI, repo cho phép, owner cài app, người vận hành, oracle và protocol giữ kín. | Tiếp tục G1 bằng local adapter. Escalate sớm cho owner nếu không có production Sharing hoặc quyền repo. Để trạng thái G5 là blocked. |
| G1 | Giữ nguyên head/check pack/oracle. Jira A/B thay đổi `scenario_digest`, input và verdict theo oracle. C báo unsupported và không cho approve. | Thu hẹp DSL và làm rõ editor preview. Bỏ mọi fallback tự suy diễn sang billing profile khi parse thiếu. |
| G2 | H1 CI xanh nhưng B có failed witness. H2 pass B trên cùng PR. H1 stale sau push. SHA, bytes, attempt và check pack đối chiếu được. | Giữ fetch exact head và phép thử thật. Có thể refresh bằng thao tác người dùng nếu webhook chậm. Dừng release nếu chỉ còn catalog hoặc runner báo pass sai. |
| G3 | Renderer, review guard và MCP khớp trên cùng evidence digest. Có PR touchpoint rõ. | Nếu chưa cấp GitHub Checks, demo bằng liên kết PR và head xác minh từ Passport, team đính kèm link chứng cứ công khai trên PR mẫu. Nếu môi trường judge chặn external MCP, UI vẫn hoàn chỉnh. Chỉ khai MCP bonus sau khi có xác nhận ngoại site. |
| G4 | Pilot ghép cặp có số liệu thô ẩn danh, results của CI cùng probe, intentional failure và negative ACL. SLO xác nhận trên runner release. | Báo số liệu quan sát được cùng giới hạn. Nếu có false approval, mất toàn vẹn hoặc lộ dữ liệu, chặn G5. Pilot hụt mẫu thì giảm phạm vi tuyên bố tác động. |
| G5 | Site cài độc lập, vai reviewer tham gia, tài khoản thiếu quyền bị chặn trong app, source Jira thay đổi và PR chạy H1→H2. Có đường dùng ngoài demo đã quay. | Không đóng gói demo mock thành bản chính thức. Chốt nguyên nhân, quay về bản gần nhất đã được kiểm nếu vẫn đáp ứng cổng P0. |

## Bằng chứng phải lưu

- `release-manifest` ghi merge SHA, Forge version/environment, runner image digest, check pack/source fixture, repository ID và 2 head commit. Ghi URL cài vào release packet theo quyền đã phê duyệt.
- `acceptance-matrix` ghi A/B/C và H1/H2, run IDs, normalized inputs, expected/observed, verdict, thời gian, GitHub Check/link và ảnh chụp Jira. Lưu cả test denied, stale, timeout và restart.
- `pilot-report` có manifest khóa trước, mapping ca/nhóm ẩn danh, tác vụ cấu hình và thao tác reviewer, dữ liệu ghép cặp, định nghĩa số đếm và giới hạn, không bỏ ca timeout. Chốt ba mục tiêu theo PRD trước xem dữ liệu.
- `runbook` có quyền theo vai trò, cách cài, thử PR và cứu run lỗi, cấu hình budget/alert/quota sau khi team chốt hosting, tái triển khai và hỗ trợ đến hết kỳ chấm.

## Hoàn thiện sau cuộc thi

1. Dùng feedback độc lập để chọn domain thứ hai và một check pack do người khác viết. Giữ cùng provenance, parser/extension có version, tiến hành thử ít nhất 12 task giữ kín ở nhiều repo rồi dùng paired comparisons đã định.
2. Tích hợp PostgreSQL nếu cần nhiều worker hoặc khôi phục sau restart không thể đáp ứng bằng đường đơn. Dùng `submit/claim/heartbeat/complete`, tenant RLS và publication fence hiện có dưới adapter thống nhất. Thử crash, rollout migration/backfill v1, restore và tải đồng thời trước đổi default production.
3. Cho phép agent đề xuất phát triển và tạo patch khi người dùng cấu hình credential và quyền. Lead quyết định scenario và scope trước thực thi. Đo lợi ích của từng phần bằng ablation của context/scenario/probe/UX, cùng budget và baseline phù hợp với phạm vi tuyên bố.
