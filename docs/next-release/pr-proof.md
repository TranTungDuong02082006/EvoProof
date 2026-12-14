# EvoProof · Bằng chứng trên PR thật

**Ngày chạy** 14/12/2026 · **Repo thử** Billing Lab của team · **Phạm vi** Kiểm nguồn GitHub thật và chạy Remote HTTP, queue, disk store và verifier cục bộ. Adapter Jira dùng dữ liệu ADF thử. Đây là phép thử chức năng có đối chứng, chưa phải pilot người dùng hoặc bản phát hành độc lập. [PR nháp Billing Lab #1](https://github.com/TranTungDuong02082006/EvoProof-Billing-Lab/pull/1)

## Phiên bản bằng chứng

Các lượt trong bảng bên dưới chạy trên pack `payment-evolution-v1`. Pack `payment-evolution-v2` giữ các lượt v1 trong lịch sử và yêu cầu lead xác nhận lại contract trước khi tạo lượt mới. Lượt v1 không thể được dùng để ghi quyết định mới. Khi nâng bản, deploy Forge và Remote dùng cùng pack version, sau đó mở contract trong Jira, xem preview, duyệt lại và kiểm head hiện tại.

Probe v2 ghi phase, capture mất acknowledgement và snapshot của hai receipt thực trả. Runner tính kết quả từ ledger và receipt. Forge tính lại từ cùng dữ liệu, sau đó đối chiếu verdict và digest trước khi cho review. Ca thu sai số tiền với một capture ghi nhận `request_changes`. Report thiếu hoặc mâu thuẫn với quan sát trả `mismatched_evidence` và không mở approve.

Khi kiểm lại bằng pack v2, snapshot H1 lưu từ GitHub vẫn cho pass khi giữ provider và fail với 2 capture khi đổi provider. Head H2 hiện tại trên cùng PR pass với 1 capture và ghi được review receipt, run `7fd1e02b-870c-6812-503d-1059a74897a6`. Lượt này dùng Jira adapter và verifier local. Kiểm thử hồi quy chặn 11 biến thể report lỗi, và xác nhận yêu cầu 2.500 bị thu 2.501 dẫn tới `request_changes`. Artifact tái kiểm nằm ở `.evoproof/payment-v2-pr-reaudit.json` trong worktree.

## Kết quả

| Ca đã khóa trước | Head GitHub | Hiện tại | Backlog đã duyệt | Kết quả |
| --- | --- | --- | --- | --- |
| A · giữ provider | `93cb746141c46c2e8d3561f26da0b574c6ff742c` | Pass | 1 capture, cùng receipt, giao dịch mới dùng primary | **Ready for review, 3/3** |
| B · đổi provider | Cùng head và cùng source digest như A | Pass | 2 capture, receipt khác, giao dịch mới dùng secondary | **Request changes, 3/3** |
| C · lưu hóa đơn 90 ngày | Cùng PR, chạy trước khi thay head | N/A | `unsupported_scenario` | Lead không thể approve phiên bản C |
| B · đổi provider sau sửa | `5f7810430a850590ad12afd3c6a1c286f0423255` | Pass | 1 capture, cùng receipt, giao dịch mới dùng secondary | **Ready for review, 3/3** |

Khi GitHub head của chính PR #1 chuyển từ H1 sang H2, assessment H1 trả `stale` và yêu cầu approve H1 bị chặn. Evidence digest của H1 được giữ trong history. H2 dùng lại scenario digest của B và ghi được review receipt gắn SHA, actor và evidence digest. Hai commit đều qua test retry-same-provider chạy bằng lệnh test của lab.

Ba lượt lặp trên mỗi ca hợp lệ cho verdict và ledger khớp nhau khi so trường ngữ nghĩa. Tổng 9 lượt có p50 **1,260 ms**, khoảng **960–9,606 ms** theo phép đo từ request qua tải GitHub và runner tới khi đọc verdict. Độ trễ này đo trên môi trường cục bộ và gồm một lần retry mạng. Nó chưa kiểm chứng SLO của runner phát hành. Sau khi siết validation, chạy thêm H2 bằng code cuối cho cùng trace và verdict, run `d0a98415-b9c0-c364-0c4b-7dba83cd17fe`, 2,802 ms.

| Giá trị đối chiếu | A trên H1 | B trên H1 | B trên H2 |
| --- | --- | --- | --- |
| Run ID của lượt đầu | `899a997a-7a85-7dff-c706-e32785e120c5` | `49dd6f05-7c4e-e99f-1f91-02c83b3f1a25` | `77266a4f-e6c5-02e4-0308-e9d7ba040ddd` |
| Scenario digest, 12 ký tự đầu | `4a44b6ab9425` | `96727da1a6ab` | `96727da1a6ab` |
| Source snapshot digest, 12 ký tự đầu | `f5f9aa2592c08` | `f5f9aa2592c08` | `8c512a9157f8` |

## Đối chứng CI trên cùng source

Tải bytes của từng commit Git trong lab, đối chiếu SHA-256 với artifact của PR, rồi chạy test current và future probe trực tiếp độc lập với luồng Forge/Queue. So từng ledger với ledger trong Passport. Ba ca dưới đây là ba cặp scenario/head khác nhau trong một repo, không nhân mẫu số bằng số lần lặp.

| Điều kiện | Đúng | Duyệt sai ca unsafe | Dữ liệu cấp cho điều kiện |
| --- | --- | --- | --- |
| CI hiện tại | 2/3 | 1/1 | Head và test retry với provider hiện tại |
| CI có cùng probe | 3/3 | 0/1 | Cùng head và future scenario được nhập tường minh |
| EvoProof | 3/3 | 0/1 | Cùng head và future scenario đã duyệt từ Jira ADF |

Ca này chứng minh cơ chế lấy điều kiện Jira, nối đúng head và giữ freshness. Hiệu quả ra quyết định với người dùng còn cần pilot ghép cặp. Tài liệu và số liệu hiện tại không hỗ trợ tuyên bố vượt CI có cùng phép thử hoặc vượt SOTA.

## Tái lập

- `npm test` chạy test qua HTTP loopback với Jira ADF và GitHub API test adapter, vòng head A→B, permission, stale, lỗi GitHub, symlink, thiếu/trùng check và status mâu thuẫn với evidence. `npm --prefix frontend run test:ui` kiểm UI bằng mock DEV, gồm khả năng nhìn verdict, mở PR và từ chối approve khi backlog fail.
- `node scripts/prove-pull.mjs <PR URL> <repository ID> <H1 SHA> <output.json>` chạy lại trên một draft PR lab mới với hai fixture được phép trong [test/fixtures/payment-pr](../../test/fixtures/payment-pr). Khi script in `H1_READY`, cập nhật PR đó từ `h1.mjs` sang `h2.mjs`. Script qua phiên GitHub CLI chỉ để đọc lab, kiểm SHA/source trước khi thực thi đúng hai snapshot đã biết.
- Script ghi đầy đủ run ID, attempt ID, contract, hash, scope, verdict, ledger và thời gian. Artifact của lượt này ở `.evoproof/live-pr-proof.json` và `.evoproof/live-pr-ci-control.json` trong worktree main. Các kết quả có link đến PR riêng của team, cần quyền lab để mở.

## Tình trạng các cổng

| Cổng | Đã xác minh | Còn cần nghiệm thu |
| --- | --- | --- |
| G0 | CI workflow được khai báo cho root, database và UI. Forge lint production với URL trong runbook báo 0 lỗi/cảnh báo. | Chạy workflow trên remote khi phát hành, chốt production runner và quy mô reviewer pilot. |
| G1 | H1 A/B/C, source semantic digest, contract approval, report có witness. | Cùng ca kiểm qua Jira ADF của site độc lập. |
| G2 | PR #1 thật, hai commit, bytes kiểm Git tree/blob, stale H1, receipt H2. | Runner Docker/gVisor release, chạy fault tests và timing ở môi trường vận hành. |
| G3 | UI verdict và review guard, resolver và MCP action dùng cùng service, link tới PR head. | External OAuth/MCP parity trên site và GitHub Check Run ghi qua GitHub App. Hiện dùng phương án liên kết PR trong Passport. |
| G4 | Đã có đối chứng ba ca cùng probe. Bộ chọn ca và mốc đánh giá ở mục dưới. | Reviewer độc lập, dữ liệu giữ kín ngoài lab và SLO runner phát hành. |
| G5 | Forge CLI thấy một cài đặt production trên dev-site của team. `GET /healthz` trên runner hiện có timeout sau 5 giây. | Site mới với production Sharing, runner khả dụng, người vận hành và ngân sách đã xác nhận. Lượt này không khởi động Azure. |

## Đo bước kế tiếp với reviewer

Chốt 8 ca trước khi nhóm phát triển xem nhãn. Người thiết kế oracle khác người viết checker. Giữ riêng ca lab và các biến thể cùng dòng sửa. Ít nhất 4 reviewer ngoài nhóm triển khai làm 4 lượt mỗi người với thứ tự và giao diện hoán đổi. Mỗi reviewer thấy một ca một lần. Hai giao diện nhận cùng Jira, PR, điều kiện và kết quả probe. Ghi `assignment_id, task_id, condition, started_at, decided_at, decision, oracle, navigation_count, assistance, timeout`. Đặt thời gian tối đa mỗi lượt trước khi chạy. Báo mẫu số quyết định đúng, tỷ lệ false approve theo số ca unsafe, thời gian của ca đúng, tỷ lệ timeout và giới hạn. Mục tiêu median thời gian quyết định đúng giảm ≥25%, độ chính xác không thấp hơn đối chứng, không có false approval trong các ca unsafe/stale thuộc pilot.

Triển khai hosted cần allowlist repo theo Forge installation ở `EVO_GITHUB_REPOSITORIES` và quyền GitHub Contents/Pull Requests đọc cho lab riêng tư. Token chỉ vào Remote. Runner kiểm exact Git tree và blob, chỉ mount source tạm và check pack, không đưa token vào sandbox. Có thể dùng chính repo riêng cho team, và site chấm chỉ chạy được khi được cấu hình quyền riêng. [Cấu hình Remote](../../ops/env/remote.env.example) · [Kế hoạch phát hành](implementation-plan.md)
