# EvoProof · Hợp đồng nhiệm vụ MVP

**Trạng thái** — Sẵn sàng bắt đầu với các điều kiện cần xác minh ở mốc đầu.
**Căn cứ** — [Research Proposal](proposal-research.md) · [Production Proposal](proposal-production.md)
**Mốc hoàn tất** — **03:00 ngày 21/12/2026, giờ Việt Nam**. Bản tích hợp, triển khai, kết quả đánh giá và hồ sơ nộp phải sẵn sàng vào mốc này. Hạn Devpost là **03:00 ngày 23/12/2026, giờ Việt Nam**. Hai ngày cuối dành cho nộp và xử lý sự cố. [Luật Codegeist 2026](https://codegeist2026.devpost.com/rules)

## 1. Cam kết bàn giao

Một reviewer trên site Jira mới có thể cài EvoProof qua installation link, mở work item, chọn revision TypeScript được hỗ trợ, chạy kiểm chứng thật và dùng **Engineering Assurance Passport** để ra quyết định. Một coding agent bên ngoài có thể lấy contract, yêu cầu chạy và đọc cùng kết quả qua Atlassian MCP. Sau khi có revision sửa, EvoProof chạy lại và giữ được lịch sử. Ít nhất một **Evolution Stress Test** thực thi cùng bộ kiểm tra cho hai phương án của một yêu cầu backlog. Giám khảo có thêm một tình huống ngoài video để tự chạy.

Phạm vi là fixture TypeScript do team kiểm soát. Jira là tích hợp bắt buộc. Repo riêng tư của khách hàng, ngôn ngữ thứ hai, Bitbucket merge checks, tự động sửa code và duyệt merge tự động nằm ngoài MVP.

| Thành viên | Vai trò | Nhánh | Chịu trách nhiệm chính |
| --- | --- | --- | --- |
| dk0z | Frontend | `dk0z` | Jira UI, UX của Passport, hướng dẫn sử dụng và video |
| Long Ha | Database | Username GitHub của Long Ha, chờ xác nhận chuỗi chính xác | Lưu trữ, dữ liệu mẫu, điều phối đánh giá |
| Mingpham | Deploy-server | `Mingpham` | Môi trường, deploy, cách ly runner, cài đặt và vận hành |
| TranTungDuong02082006 | AI-backend | `TranTungDuong02082006` | Forge backend, verifier, Atlassian MCP, chốt bản tích hợp và nội dung Devpost |

Mỗi người gửi PR từ nhánh của mình vào `main`. Tên hiển thị **Long Ha** dùng trong tài liệu, còn tên nhánh phải trùng username. Long Ha có thể chuẩn bị công việc ngay trong khi team xác nhận username.

## 2. Đầu vào và đầu ra thống nhất để làm song song

Các mục dưới đây là cam kết về **dữ liệu và hành vi quan sát được**. Mỗi người chọn cách triển khai trong phạm vi stack đề xuất. Đầu mốc khởi động, Dương đưa các ví dụ nhỏ theo hợp đồng này ra dùng chung. Frontend dùng response mẫu, database dùng yêu cầu ghi/đọc mẫu, backend dùng persistence giả lập, deploy dùng dịch vụ smoke trả job mẫu. Các nhánh có thể tự tạo bản mẫu tương thích ngay từ bảng dưới đây.

| Ranh giới | Đầu vào tối thiểu | Đầu ra và bất biến | Người chốt và kiểm tra |
| --- | --- | --- | --- |
| Jira UI ↔ Forge | Jira issue, action, contract version, base/candidate SHA hoặc run ID thích hợp. Danh tính đến từ ngữ cảnh Forge. | Trả contract và trạng thái stale, danh sách revision được hỗ trợ, trạng thái run, Passport, lịch sử và quyết định. Khi lỗi, trả mã và hành động người dùng có thể thực hiện. | Dương chốt hành vi, dk0z đối chiếu mẫu và trạng thái UI |
| MCP ↔ Forge | Issue key để lấy context, issue key + base/candidate SHA + contract version để chạy, issue key + run ID để đọc. | Ba tool theo production proposal. Yêu cầu chạy trả receipt và run ID. Jira và MCP trả bằng chứng về cùng run. Quyền đọc issue và quyền thao tác được kiểm theo caller. | Dương chốt tool, Mingpham thử OAuth và gọi thật |
| Forge ↔ Remote | Installation, issue, run/attempt ID, fixture, revision pair, snapshot contract, check-pack version và loại run. | Receipt, trạng thái và báo cáo hoặc lỗi có cấu trúc. Retry cùng yêu cầu giữ nguyên job tương ứng. Rerun chủ động có attempt mới. Bản ghi và kết quả phải đúng installation và attempt. | Dương chốt giao diện, Mingpham kiểm trên môi trường, Long Ha kiểm hành vi lưu job |
| Backend ↔ Persistence | Installation và issue scope, định danh contract/run/attempt, trạng thái mong đợi, payload đã kiểm tra. | Ghi/đọc phiên bản contract, lịch sử run, bằng chứng và quyết định. Ghi trùng an toàn. Một cập nhật muộn từ attempt cũ không thay đổi kết quả mới. | Long Ha chốt giao diện lưu trữ, Dương chạy kiểm thử tích hợp |
| Fixture ↔ Verifier/UI | Issue và tiêu chí nguồn, fixture ID, revision bất biến, rule, dữ liệu đầu vào và kết quả tham chiếu. | Bộ fixture có tài liệu chạy và mẫu evidence cho ca xanh, thiếu test, vi phạm boundary, timeout, revision sửa, hai trial backlog và ca ngoài video. Ca timeout có thể được điều khiển bởi test harness. | Long Ha chủ trì catalog và kết quả tham chiếu, Dương xác nhận kiểm tra được bằng verifier |

**Ngữ nghĩa dùng chung.** Trạng thái run gồm queued, running, completed, failed và timed out. Completed nghĩa là có báo cáo. Mỗi check có trạng thái riêng passed, failed hoặc not verified. Kết quả đã lỗi, đã bỏ qua hoặc thiếu bằng chứng hiển thị **Not verified**. Stale biểu thị một báo cáo có scope cũ. Quyết định luôn gắn với đúng run, revision và contract version. Finding cần có loại phát hiện, nguồn rule hoặc criterion, vị trí hoặc artifact và kết quả quan sát. Lỗi tối thiểu cần phân biệt denied, stale contract, unsupported revision, timeout và unavailable.

**Phạm vi chỉnh sửa.** dk0z sở hữu UI. Long Ha sở hữu schema, migrations, persistence và catalog dữ liệu mẫu. Mingpham sở hữu cấu hình môi trường, deploy, vận hành và CI release. Dương sở hữu Forge manifest, schema giao tiếp, logic API/MCP và check pack. Khi cần thay đổi hợp đồng chung, chủ sở hữu gửi một thay đổi kèm mẫu mới và có người tiêu thụ xác nhận. Các nhánh khác tiếp tục theo hợp đồng hiện tại cho đến khi thay đổi được chốt.

## 3. dk0z · Frontend

**Người nghiệm thu** — Dương kiểm tích hợp và Long Ha kiểm cách hiển thị dữ liệu đánh giá.

| Mã | Nhiệm vụ | Đầu vào | Đầu ra | Nghiệm thu |
| --- | --- | --- | --- | --- |
| FE-1 | Onboarding và Engineering Contract trong Jira | Jira issue context, danh sách fixture/revision, contract mẫu và ma trận quyền | UI tiếng Anh để chọn revision, xem nguồn criteria/rule, đề nghị hoặc xác nhận version theo quyền, và gửi run | Từ một issue có thể chọn đúng fixture/revision và tạo run. Người thiếu quyền nhận phản hồi phù hợp. Stale contract hướng reviewer đến bước xác nhận lại. |
| FE-2 | Passport, lịch sử và quyết định | Các mẫu trạng thái, findings, evidence và quyết định | Màn hình trạng thái run, evidence drill-down, lịch sử, so sánh lần chạy, retry/rerun và thao tác reviewer | Dùng được bằng bàn phím và status có nhãn chữ. Reviewer phân biệt thiếu test với defect, thấy đúng SHA và version, mở bằng chứng, thấy timeout là Not verified, thấy bản cũ là stale và ghi quyết định trên đúng run. Bao phủ ca loading, empty, lỗi và denied. |
| FE-3 | Trải nghiệm Evolution Stress Test và demo | Hai kết quả trial, criterion backlog và bản tích hợp để quay | Màn hình so sánh hai phương án, hướng dẫn thao tác tiếng Anh, video demo YouTube công khai dưới 5 phút | Hiện cùng criterion, kết quả kiểm tra, phạm vi thay đổi, trường hợp inconclusive. Video cho thấy app chạy thật qua Jira và MCP, có bằng chứng trước/sau cùng ca stress test. Phân biệt run đang thực thi và kết quả đã lưu. |

FE-1 đến FE-3 có thể kiểm trên mock theo mục 2. Sau tích hợp, chạy cùng walkthrough bằng UI trong Jira trên site độc lập với quyền reviewer thực tế.

## 4. Long Ha · Database

**Người nghiệm thu** — Dương kiểm dữ liệu ứng dụng, Mingpham kiểm phục hồi và vận hành.

| Mã | Nhiệm vụ | Đầu vào | Đầu ra | Nghiệm thu |
| --- | --- | --- | --- | --- |
| DB-1 | Kiến tạo persistence và lifecycle | Định danh và trạng thái chung, scope per-installation, các quy tắc giữ dữ liệu | Giao diện lưu trữ, schema và quy trình setup/migration. Forge lưu contract, kết quả chuẩn hóa và quyết định. Remote store lưu job và kết quả tạm. | Cài mới và thử migration trên dữ liệu có lịch sử. Kiểm ghi trùng, tranh chấp nhận job, cập nhật đến muộn, truy vấn chéo installation và lưu lịch sử sau rerun. Dữ liệu review còn truy xuất được sau restart. Bàn giao lệnh chạy và log. |
| DB-2 | Catalog fixture, seed và dữ liệu tham chiếu | Billing/idempotency, boundary rule, yêu cầu backlog và ca ngoài video | Manifest fixture/SHAs, Jira seed nội dung tiếng Anh, revision lịch sử và revision sửa, cặp trial, tài liệu quyền sử dụng và kỳ vọng từng ca | Mỗi tình huống có đầu vào và kỳ vọng độc lập với output do EvoProof sinh. Dữ liệu giám khảo khởi tạo lại được. Ca ngoài video có revision/đầu vào khác và kiểm tra thật. Dương có thể dùng catalog qua giao diện đã chốt. |
| DB-3 | Chuẩn bị và bàn giao dữ liệu đánh giá | Research proposal, budget, nguồn repo có quyền, đồng thuận người tham gia | Manifest held-out, nhãn chuẩn, phân bổ hai điều kiện, bảng kết quả ẩn danh, log sai lệch và báo cáo quy mô | Chốt bộ ca và cách chấm trước khi mở kết quả. Tách ca demo, ca tổng hợp và ca thật. Thống kê đầy đủ cả hai điều kiện, số lượt không hoàn thành, giới hạn và mức độ suy rộng. Dương chạy phần agent, dk0z phụ trách phiên reviewer, Long Ha tổng hợp hai phần. |

DB-1 có thể chạy với yêu cầu ghi/đọc mẫu và database cục bộ. DB-2 và chuẩn bị DB-3 bắt đầu cùng lúc với backend. Long Ha thống nhất với Dương khi check pack cần thêm dữ liệu fixture.

## 5. Mingpham · Deploy-server

**Người nghiệm thu** — Dương kiểm môi trường chạy thật. dk0z thử setup theo tài liệu với quyền người dùng mới.

| Mã | Nhiệm vụ | Đầu vào | Đầu ra | Nghiệm thu |
| --- | --- | --- | --- | --- |
| OPS-1 | Khởi tạo và thiết kế môi trường | Team chưa có môi trường. Cần Jira/Forge, quyền Rovo/MCP, tài khoản reviewer, runner và ngân sách do team xác nhận | Bản mô tả môi trường local, development và bản chia sẻ. Provision Jira/Forge dev site, bố trí site độc lập, đăng ký app/contributors, chọn nơi chạy runner và lưu job, lập ma trận quyền/cấu hình/secret và hướng dẫn khởi tạo | Một thành viên khác dựng được local theo hướng dẫn. Trên site độc lập, admin cài được bản smoke qua production link, bật tool và gọi thành công qua OAuth client ngoài. Có một phép thử từ tài khoản thiếu quyền, kèm trace đã che dữ liệu nhạy cảm. Dương sở hữu action và manifest smoke. |
| OPS-2 | Deploy runner và bảo đảm vận hành | Giao diện Remote đã chốt, image/check pack của backend, persistence và migration của Long Ha | Cấu hình deploy lặp lại được, runner cách ly, health và logs theo run ID, cách giới hạn tài nguyên, retry và phục hồi | Dịch vụ smoke triển khai được trước verifier. Bản thật chạy job đúng revision trong worker dùng một lần, không giữ secret và không có outbound network. Thử restart hoặc timeout, quan sát status chính xác, đối chiếu log với run. Có hướng dẫn deploy lại và khôi phục. |
| OPS-3 | Hồ sơ phát hành và duy trì môi trường | Bản tích hợp, fixture ngoài video, hướng dẫn UI/MCP, lịch judging | Installation link đã thử, runbook tiếng Anh, bản phát hành có commit/version xác định, checklist và đầu mối trực | Admin độc lập lặp được luồng từ link đến Passport bằng tài liệu. Không cần credential nội bộ của team. Ghi thời gian xác nhận, run chuẩn và stress test so với mục tiêu trong proposal. Xác nhận runner, budget, quyền và hướng dẫn hỗ trợ duy trì tới hết judging. |

Atlassian mô tả việc chia sẻ từ môi trường production. Admin phải bật external MCP tools, sau đó người dùng hoàn tất OAuth. Bản smoke cần xác minh sớm hai điều kiện này. [Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app) · [Kết nối MCP client ngoài](https://developer.atlassian.com/platform/forge/build-a-hello-world-rovo-mcp/#connect-to-a-third-party-ai-client-preview)

## 6. TranTungDuong02082006 · AI-backend

**Người nghiệm thu** — Long Ha đối chiếu kết quả bằng oracle độc lập. Mingpham thử deploy và gọi qua site thật, dk0z đối chiếu UI.

| Mã | Nhiệm vụ | Đầu vào | Đầu ra | Nghiệm thu |
| --- | --- | --- | --- | --- |
| BE-1 | Forge backend, contract và quản lý run | Jira issue context, hợp đồng ở mục 2, policy mẫu, persistence giả lập hoặc thật | Forge manifest, API/resolvers cho Jira UI, kiểm quyền, phê duyệt contract, dispatch/reconcile, chuẩn hóa evidence và lưu quyết định | Kiểm trên mock rồi trên service thật. Request trùng tạo một job, rerun chủ động có attempt mới, kết quả muộn bị loại khỏi attempt hiện hành. Sửa nguồn khiến contract cũ stale. Người thiếu quyền bị chặn và quyết định cũ không chuyển sang revision mới. |
| BE-2 | Verifier và Evolution Stress Test | Fixture và check pack độc lập với candidate, runner, SHAs, tiêu chí và cặp trial đã chốt | Remote API, checker cho regression/behavior, test weakness, boundary, báo cáo có provenance và phép thử backlog chạy thật | Có bằng chứng phân biệt defect trên candidate với mutant sống. Vi phạm import có rule và vị trí. Timeout/missing input hiện Not verified. Cặp trial chạy cùng acceptance và regression checks, báo cáo có revision và kết quả thật. Ca ngoài video cho kết quả theo đầu vào, đối chiếu được với oracle. |
| BE-3 | Atlassian MCP và vòng sửa | Forge app, quyền theo caller, ba thao tác ở mục 2, client có OAuth | Ba action qua rovo:mcp, mẫu I/O, lỗi có cấu trúc và trace liên kết với Passport | Client ngoài lấy contract, yêu cầu run và đọc đúng kết quả Jira. Coding agent dùng bằng chứng để sửa một revision được đăng ký, gửi lại và xem thay đổi kết quả. Kiểm denied, stale, run sai issue và giới hạn tool không được duyệt policy hoặc review. |
| BE-4 | Thực nghiệm agent và chốt bản tích hợp | Manifest nghiên cứu, baseline, budget, bản release và bằng chứng của bốn vai trò | Artifact chạy agent hai điều kiện, release sign-off, mô tả tiếng Anh và write-up MCP trên Devpost | Ghi version/budget/đầu vào, commit và kết quả từng session, kể cả phiên không hoàn thành. Devpost giải thích rõ Forge/Jira và đưa link cài, video, hướng dẫn, category và bonus. Chỉ dùng các tính năng và phép đo đã có bằng chứng. Người nộp là đại diện được team ủy quyền. |

Có thể bắt đầu BE-1 với fake persistence, BE-2 với fixture tối thiểu cục bộ và BE-3 với mẫu contract. Minh chứng phát hành phải sử dụng hạ tầng và dữ liệu thật tương ứng.

## 7. Nhịp tích hợp và quy mô research

| Mốc đề xuất | Kết quả cần có | Kéo theo quyết định |
| --- | --- | --- |
| Khởi động | Mỗi nhánh có đầu vào dùng thử. Bắt đầu provisioning, quyền truy cập và tuyển người đánh giá. | Mingpham báo sớm blockers về account/host. Sản phẩm, dữ liệu và UI tiếp tục với mẫu thống nhất. |
| Khoảng ba tuần trước mốc hoàn tất | Smoke installation và MCP trên site độc lập. Xác minh runner nhận job và chạy một kiểm tra thật. | Dương và Mingpham xử lý lỗi quyền, cấu hình hoặc nền tảng trước khi mở rộng phạm vi. |
| Khoảng hai tuần trước mốc hoàn tất | Bản tích hợp mỏng chạy từ Jira/MCP tới runner, rồi hiển thị một Passport. Có thể chạy thử quy trình nghiên cứu. | Chuẩn bị nghiên cứu giá trị trên bản có thể kiểm chứng và ổn định các giao diện. |
| Khoảng một tuần trước mốc hoàn tất | Tích hợp ca lỗi, rerun, stress test và ca ngoài video. Xác nhận số repo, ngân sách, reviewer và thời gian còn lại. | Long Ha và Dương chốt quy mô đánh giá trước khi xem kết quả held-out. |
| 03:00 ngày 21/12 | Tất cả cổng phát hành ở mục 8 đạt, video và hồ sơ sẵn sàng nộp. | Cố định bản phát hành và dành 48 giờ để nộp hoặc khắc phục sự cố. |

**Mặc định theo quy mô proposal.** 12 tác vụ held-out ở ít nhất hai repo TypeScript hợp lệ, 48 phiên agent với hai điều kiện và hai lần lặp mỗi tác vụ, cùng 6–8 reviewer. Giữ baseline tương đương, phép kiểm độc lập và cách ghi kết quả trong research proposal.

**Nếu thiếu điều kiện, chuyển sang pilot gọn có đối chứng.** Ngưỡng lập kế hoạch đề xuất là ít nhất 6 tác vụ held-out ghép cặp, mỗi tác vụ chạy cả hai điều kiện, và ít nhất 3 reviewer thử cả hai điều kiện trên các ca khác nhau nhưng tương đương. Bao phủ tối thiểu ca sạch, ca cần sửa và ca thiếu bằng chứng. Chốt trước số mẫu, lý do thu hẹp và cách chấm. Báo cáo số đếm, độ chính xác, độ tự tin, thời gian và giới hạn. Kết quả âm hoặc chưa kết luận vẫn là kết quả hợp lệ. Việc thu hẹp chỉ áp dụng cho quy mô nghiên cứu. Các tiêu chí nghiệm thu của Jira, MCP, re-verification và stress test vẫn áp dụng.

## 8. Cổng nghiệm thu trên bản đã tích hợp

PR đạt khi có lệnh chạy hoặc bước tái hiện, kết quả đã quan sát và reviewer xác nhận phạm vi. Mock được dùng để nghiệm thu riêng từng nhánh. Bản nộp cần vượt qua các cổng dưới đây trên commit phát hành và môi trường đã chia sẻ.

| Cổng | Điều kiện đạt | Người xác nhận |
| --- | --- | --- |
| G1 · Fresh install | Admin dùng site độc lập chưa cài app, mở installation link, làm theo tài liệu tiếng Anh, chạy Jira và bật MCP cho client ngoài. | Mingpham + người thử độc lập |
| G2 · Luồng chính và re-verification | Jira contract → client ngoài gọi MCP → runner chạy thật → mở cùng run trong Jira → agent sửa → gửi SHA mới → Passport hiển thị chênh lệch và reviewer ghi quyết định. | Dương + dk0z |
| G3 · Lỗi, quyền và dữ liệu | Timeout hiện Not verified. Kiểm denied và sai scope, trùng job, stale contract, kết quả đến muộn, và lịch sử giữ được sau restart. | Long Ha + Mingpham |
| G4 · Thử ngoài video và stress test | Người thử chạy ca thứ hai bằng tài liệu. Một yêu cầu backlog được kiểm thật trên hai trial, truy ngược được revisions, tiêu chí, log và kết quả kiểm tra. | Long Ha + dk0z |
| G5 · Research | Bàn giao nghiên cứu đủ quy mô hoặc pilot gọn đã chốt. Mỗi kết luận truy được về dữ liệu. Các điều kiện bảo toàn quyền và tính đúng của bằng chứng phải đạt độc lập với kết quả tác động. | Long Ha + Dương |
| G6 · Sẵn sàng nộp | Link cài production, guide và bài test tiếng Anh, YouTube public dưới 5 phút, mô tả và giải trình Forge/MCP, category Apps for Software Teams và bonus Best App with Atlassian MCP. Các mô tả và video khớp với bản đã kiểm. | Dương chốt, Mingpham thử link, dk0z kiểm video |

**Bàn giao chung** — Ghi một dòng cho mỗi cổng gồm commit/version, môi trường, ngày kiểm, người kiểm, kết quả và đường dẫn evidence. Cổng lỗi chặn trạng thái sẵn sàng nộp cho tới khi sửa và chạy lại hoặc team quyết định thay đổi phạm vi chính thức. Dương điều phối quyết định phát hành dựa trên sáu cổng. [Luật Codegeist 2026](https://codegeist2026.devpost.com/rules)
