# EvoProof · Kế hoạch triển khai nhánh ai-backend

**Owner** — TranTungDuong02082006
**Căn cứ** — [Hợp đồng nhiệm vụ MVP](mvp-task-contracts.md) · [Production Proposal](proposal-production.md) · [Research Proposal](proposal-research.md)
**Mốc hoàn tất** — 03:00 ngày 21/12/2026, giờ Việt Nam
**Quyết định** — Có thể bắt đầu bằng hợp đồng và fixture cục bộ. Quyền cài Forge/MCP trên site độc lập và môi trường runner cần được kiểm chứng sớm.

## 1. Mục tiêu và phạm vi

Bàn giao BE-1 đến BE-4 để một coding agent bên ngoài có thể đọc contract đã duyệt, yêu cầu kiểm tra một revision TypeScript, đọc bằng chứng trong cùng run đang hiển thị trên Jira và nộp revision đã sửa để kiểm tra lại. Reviewer có thể đối chiếu bằng chứng, xem một Evolution Stress Test chạy thật và lưu quyết định cho đúng revision.

Nhánh này sở hữu Forge manifest, hợp đồng giao tiếp, logic Jira/MCP, điều phối run, Remote API và bộ kiểm tra. Nhánh frontend sở hữu UI. Nhánh database sở hữu lưu trữ và catalog fixture. Nhánh deploy-server sở hữu môi trường, triển khai và cấu hình cách ly worker. Verifier dùng kiểm tra có thể tái hiện. Coding agent đảm nhiệm việc triển khai và sửa code qua workflow thật.

## 2. Thứ tự triển khai và bằng chứng bàn giao

| Chặng | Công việc và đầu vào | Đầu ra phải bàn giao | Điều kiện đóng chặng |
| --- | --- | --- | --- |
| **A · Khởi động** | Đọc hợp đồng chung và thống nhất semantics với ba nhánh. Chuẩn bị một fixture TypeScript nhỏ, contract mẫu, fake persistence và Remote giả lập. | Mẫu request/response phiên bản đầu cho Jira, MCP, Remote và persistence. Mẫu Passport có run đang chạy, kết quả cần sửa, timeout và stale. Ghi rõ người duyệt từng giao diện. | dk0z hiển thị được mẫu Passport. Long Ha đối chiếu được các thao tác đọc/ghi mẫu. Mingpham có đầu ra health và receipt mẫu để thử deploy. |
| **B · Thử Forge/MCP và chạy một check thật** | Làm song song hai phép thử. B1 tạo manifest và một action đọc issue qua Rovo MCP. B2 chạy một behavioral check trên fixture với kết quả tái hiện được. | Forge smoke app và trace gọi tool. Một báo cáo thực thi có revision, criterion, tool version và bằng chứng. | B1 cài qua production link trên site độc lập và gọi từ Claude Code qua OAuth, có ca bị từ chối. B2 cho kết quả thay đổi khi đổi candidate. Nếu site chưa sẵn sàng, tiếp tục local và giữ B1 ở trạng thái chờ xác minh. [Hướng dẫn Atlassian](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/#connect-to-a-third-party-ai-client-preview) |
| **C · Luồng mỏng BE-1, BE-2 và BE-3** | Nối contract Jira, request assessment, dispatch, runner tính một check, lưu evidence và đọc lại qua hai bề mặt. Bắt đầu với fake persistence rồi đổi sang adapter của Long Ha. | Một run từ Jira hoặc MCP tới runner và trả cùng run ID, revision, policy và evidence. Có lệnh/bước chạy lại rõ ràng. | dk0z hiển thị cùng kết quả mà client MCP đọc được. Mingpham đối chiếu trace ở Forge và Remote. Kết quả vẫn đọc được qua persistence thật sau restart. |
| **D · Hoàn thiện BE-1, BE-2 và BE-3** | Bổ sung approval, stale, retry/rerun, test weakness, import boundary, Evolution Stress Test theo mục 4 và tình huống ngoài video. | Các check độc lập, lịch sử và quyết định reviewer, ba MCP tools thật, ca lỗi và dữ liệu nghiệm thu. | Revision do agent sửa cho bằng chứng thay đổi. Long Ha đối chiếu với kỳ vọng đã ghi trước. dk0z thử nhánh lỗi và stale. Mingpham xác nhận fixture thật chạy trong worker được cách ly. |
| **E · BE-4 và phát hành** | Với bản tích hợp ổn định, chạy thí nghiệm agent theo protocol đã khóa. Đối chiếu checklist phát hành với evidence của bốn vai trò. | Dataset kết quả agent và phiên bản tool, tập lệnh tái hiện, giới hạn nghiên cứu, nội dung Forge/MCP tiếng Anh, commit phát hành và biên bản G1–G6. | Có đầy đủ kết quả từng phiên, kể cả phiên không hoàn thành. Một người thử độc lập đi hết luồng qua installation link và guide. Mô tả Devpost khớp kết quả quan sát. |

**Mốc phối hợp đề xuất.** Chốt A ngay khi bắt đầu. Đặt B khoảng ba tuần trước mốc hoàn tất, C hai tuần trước và D khoảng một tuần trước. Chuẩn bị rubric, fixtures, client và phiên thử nghiên cứu ngay trong A–C để giảm tải cho tuần cuối. Giữ 48 giờ cuối trước hạn Devpost làm thời gian nộp và xử lý sự cố.

## 3. Quyết định giao tiếp cần chốt đầu tiên

| Ranh giới | Quyết định cần chốt | Người đối chiếu |
| --- | --- | --- |
| Jira ↔ Forge | Các thao tác đọc issue/contract, xác nhận contract, tạo/đọc run, xem history và ghi decision. Mẫu dữ liệu phải có permission denied, stale, not verified và vị trí evidence. | dk0z |
| Forge ↔ Remote | Giao diện submit, status, result và health theo production proposal. Chốt giới hạn payload/log, retry/deadline và mã lỗi. Xác thực FIT và dùng installation đã xác thực để tìm job. | Mingpham và Long Ha |
| Backend ↔ persistence | Cùng request identity trả lại job đã tạo. Dùng định danh attempt để chống cập nhật muộn. Giữ contract bất biến theo phiên bản và lịch sử decision theo run. Thống nhất cách giữ tính nhất quán khi đua ghi hoặc restart. | Long Ha |
| MCP ↔ Forge | Các tool get_engineering_context, request_assessment và get_assessment dùng cùng chính sách quyền và use case với Jira. Trả kết quả giới hạn dung lượng và link về Passport. Chốt tên và input/output theo production proposal. | Mingpham thử client ngoài, dk0z đối chiếu Passport |

Các ràng buộc phải có test trước khi nối adapter thật:

- Danh tính đến từ ngữ cảnh đáng tin cậy của Forge. Xác thực tại lúc gọi chức năng, cho cả thao tác đọc follow-up. Remote chỉ nhận job hợp lệ với app và installation phù hợp. Log đã che token và dữ liệu nhạy cảm. [Forge Remote essentials](https://developer.atlassian.com/platform/forge/remote/essentials/)
- Tách scope kiểm chứng khỏi định danh chống gửi trùng. Scope gồm installation, issue, fixture, base SHA, candidate SHA, phiên bản contract/check pack và loại run. Retry truyền lại cùng yêu cầu trả cùng run/attempt. Một rerun được người dùng yêu cầu rõ ràng tạo attempt mới và giữ lịch sử. Nếu gửi lại khóa cũ với input khác, trả lỗi có thể xử lý.
- Khi nguồn Jira đổi, version cũ vẫn giải thích được kết quả lịch sử. Kiểm stale khi gửi run mới. Quyết định review gắn đúng run và người thực hiện. MCP không có thao tác sửa policy, duyệt review hay đăng ký tùy ý revision.
- Ghi trạng thái terminal có điều kiện theo attempt. Sự kiện trùng và worker hồi đáp muộn không ghi đè kết quả đã chốt. Đối soát có giới hạn thời gian và thể hiện rõ khi không lấy được báo cáo. [Forge Async Events](https://developer.atlassian.com/platform/forge/runtime-reference/async-events-api/)

## 4. BE-2 · Ma trận kiểm chứng thật

| Trường hợp | Đầu vào kiểm thử | Kỳ vọng có thể tái hiện |
| --- | --- | --- |
| Hành vi và regression | Revision hợp lệ, cùng profile baseline/candidate và criterion idempotency đã xác nhận | Evidence nêu check, revision và kết quả thật. Chỉ báo defect khi tái hiện trên candidate gốc. |
| Điểm yếu của test | Candidate có suite xanh, mutant liên quan vẫn qua suite, phép thử độc lập quan sát khác biệt hành vi | Báo test weakness, kèm vị trí mutation, check đã chạy và bằng chứng hành vi thay đổi. Mutant tương đương hoặc chưa xác minh được xử lý như thiếu bằng chứng. |
| Architecture boundary | Cặp revision trước/sau có một cạnh import vi phạm rule đã duyệt | Chỉ đúng module/import, vị trí và nguồn rule. Import không phân giải được khiến check liên quan chưa được xác minh. |
| Evolution Stress Test | Một criterion backlog, hai phương án có input và suite chấp nhận chung | Báo từng trial với SHA, phạm vi thay đổi đã đo, kết quả acceptance/regression và giới hạn. Có thể hiển thị inconclusive. Ghi rõ trial patch có sẵn nếu dùng. |
| Khả năng tổng quát và lỗi | Ca ngoài video, runner timeout, harness thiếu hoặc revision ngoài catalog | Ca ngoài video chạy thật cho kết quả khác theo đầu vào. Timeout/thiếu harness không xanh. Revision ngoài catalog bị từ chối trước khi chạy. |

Bộ kiểm tra tin cậy nằm ngoài quyền chỉnh sửa của candidate. Chỉ chạy snapshot đã duyệt trong worker đạt nghiệm thu của deploy-server. Dùng fake runner cho lỗi có thể tái hiện cục bộ và kiểm thêm timeout trên runner thật. Báo cáo phân biệt trạng thái job với trạng thái từng check và giữ đủ command/check ID, revision, version, kết quả quan sát, timings và evidence đã giới hạn.

## 5. BE-4 · Thực nghiệm và điều kiện merge

- **Chuẩn bị trước khi môi trường hoàn tất.** Thống nhất với Long Ha cách đóng băng bộ ca, nguồn repo có quyền, tiêu chí chấm ẩn, budget, phiên bản model/client, điều kiện đối chứng và biểu mẫu thu thập. Tách fixtures demo khỏi held-out. Chuẩn bị workspace nghiên cứu kiểm soát để xử lý candidate của agent qua luồng đã được cấp quyền. Giữ giới hạn catalog trên môi trường giám khảo.
- **Chạy và bàn giao.** Đo baseline và Live MCP trên cùng task/contract với budget tương đương, workspace tách biệt và runner ghi run ID. Dùng checks ẩn để chấm commit. Mặc định theo proposal 12 tác vụ, hai lượt mỗi điều kiện, tổng 48 phiên. Nếu không đủ đầu vào, Long Ha và Dương chốt pilot trước khi mở kết quả held-out, tối thiểu sáu tác vụ ghép cặp qua hai điều kiện. Lưu số lượt thất bại, thời điểm timeout, time/cost, nguồn evidence và giới hạn kết luận. Long Ha tổng hợp với kết quả reviewer.
- **PR của ai-backend.** Có schema và ví dụ, cách khởi chạy local, các phép kiểm liên quan và bằng chứng với quyền thật. Bắt buộc kiểm trạng thái, quyền, dữ liệu giữa hai installation, retry trùng, race/late result, stale policy, re-verification và ca timeout. Reviewer kiểm rõ branch scope trước khi kết hợp.
- **Bản phát hành.** Trên cùng commit release, chứng minh được G1–G6 của hợp đồng nhiệm vụ. Chốt nội dung tiếng Anh, làm sạch dữ liệu trong artifact, lưu kết quả và hướng dẫn tái hiện. Nếu MCP ngoài chưa chạy, đánh dấu G1/G2 chưa đạt và báo ngay blocker cho team. Bản fixture/mock vẫn dùng để phát triển, còn quyết định thay đổi phạm vi phải được team chốt.

**Việc đầu tiên của nhánh.** Bàn giao mẫu contract/run/evidence và mở hai phép thử B1/B2 với Mingpham và Long Ha. Sau khi một kết quả có thể đi từ runner về cùng Passport, mới mở rộng số check và kịch bản.
